import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, type PoolClient, type QueryResultRow } from "pg";

// Geliştirmede her kayıtta yeni bağlantı havuzu açılmasın diye globalThis'te tutulur.
const globalForDb = globalThis as unknown as { pool?: Pool; poolUsedAt?: number };

const idleLimit = 10_000;

function getPool(): Pool {
  const now = Date.now();
  // Vercel siteyi uyutunca havuzun kendi sayacı da durur, Neon ise o sırada bağlantıyı
  // kapatmış olabilir. Uyanan site eski havuzu bırakır, yenisini açar.
  if (globalForDb.pool && now - (globalForDb.poolUsedAt ?? now) > idleLimit) {
    globalForDb.pool.end().catch(() => {});
    globalForDb.pool = undefined;
  }
  globalForDb.poolUsedAt = now;
  if (!globalForDb.pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL tanımlı değil. README'deki kurulum adımlarına bak.");
    }
    globalForDb.pool = new Pool({ connectionString, max: 5, idleTimeoutMillis: idleLimit, connectionTimeoutMillis: 10_000 });
    // Boştaki bağlantı koparsa (Neon uyuyunca olur) süreç çökmesin.
    globalForDb.pool.on("error", (error) => console.error("Boştaki bağlantı koptu:", error.message));
  }
  return globalForDb.pool;
}

// Süren işlemin bağlantısı. AsyncLocalStorage isteğe özel bir cep gibidir: aynı anda çalışan iki istek
// birbirinin bağlantısını görmez, aradaki fonksiyonların bağlantıyı elden ele geçirmesi de gerekmez.
const transaction = new AsyncLocalStorage<{ client: PoolClient; isOver: boolean }>();

/**
 * work'ün bütün sorgularını tek veritabanı işleminde, bu kişinin adına çalıştırır: ya hepsi ya hiçbiri.
 * Kişi yalnızca bu işlem boyunca geçerlidir (set_config'in son true'su); bağlantı havuza dönünce
 * sıradaki kişinin işi öncekinin adına yazılmaz. role: işe izin veren rol, kendi şifresini değiştirende boş.
 */
export async function actAs<T>(person: { userId: number | null; role: string | null }, work: () => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  const current = { client, isOver: false };
  let broken: Error | undefined;
  const onError = (error: Error) => void (broken = error); // bağlantı arada koparsa süreç çökmesin
  client.on("error", onError);
  try {
    await client.query("begin");
    await client.query("select set_config('erp.user_id', $1, true), set_config('erp.role', $2, true)", [
      String(person.userId ?? ""), person.role ?? "",
    ]);
    const result = await transaction.run(current, work);
    current.isOver = true;
    // İçeride yakalanıp yutulmuş bir SQL hatası varsa PostgreSQL commit'e hata vermez, sessizce geri alır.
    if ((await client.query("commit")).command !== "COMMIT") throw new Error("İşlem geri alındı: içeride yakalanmış bir SQL hatası var.");
    return result;
  } catch (error) {
    current.isOver = true;
    await client.query("rollback").catch((failed: Error) => void (broken = failed));
    throw error;
  } finally {
    client.off("error", onError);
    client.release(broken); // kopuk bağlantı havuza dönmez, kapatılır
  }
}

/**
 * Sorgu çalıştırır. numeric sütunlar metin olarak gelir: para JavaScript
 * number'ına çevrilmez, çünkü ondalık sayılar kuruş kaçırır.
 */
export async function query<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  const current = transaction.getStore();
  // await'i unutulan sorgu iş bittikten sonra çalışırsa, bağlantıyı devralan kişinin adına yazardı.
  if (current?.isOver) throw new Error("İşlem bitti, bu sorgu beklenmemiş (await unutulmuş olabilir).");
  return (await (current?.client ?? getPool()).query<T>(sql, params)).rows;
}

export async function queryOne<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  return (await query<T>(sql, params))[0];
}

/** Veritabanı fonksiyonunu çağırır. Her çağrı tek işlemdir: ya hepsi ya hiçbiri. */
export async function call<T = null>(name: string, args: unknown[]): Promise<T> {
  const placeholders = args.map((_, index) => `$${index + 1}`).join(", ");
  const row = await queryOne<{ result: T }>(`select ${name}(${placeholders}) as result`, args);
  return row!.result;
}

/**
 * Kullanıcıya gösterilecek hata metni. İş kuralı hataları (raise exception,
 * P0001) olduğu gibi gösterilir; teknik hatalar sunucu günlüğüne yazılır.
 */
export function userMessage(error: unknown): string {
  const { code, message, constraint } = error as { code?: string; message?: string; constraint?: string };
  if (code === "P0001" && message) return message;
  if (constraint === "product_variants_barcode_key") return "Bu barkod başka bir üründe kayıtlı.";
  if (constraint === "product_variants_sku_key") return "Bu stok kodu başka bir üründe kayıtlı.";
  if (constraint === "products_name_key" || constraint === "products_same_name") return "Bu adda bir ürün zaten var.";
  if (constraint === "product_variants_product_id_color_size_key" || constraint === "product_variants_same_variant") {
    return "Bu renk ve beden bu üründe zaten var.";
  }
  if (constraint === "users_username_key") return "Bu kullanıcı adı alınmış.";
  if (code === "23505") return "Bu kayıt zaten var.";
  if (code === "23502" || code === "23503") return "Seçilen kayıt bulunamadı. Sayfayı yenileyip tekrar deneyin.";
  if (code === "23514" || code === "22003") return "Girilen değerlerden biri geçerli değil.";
  console.error(error);
  return "İşlem kaydedilemedi, hiçbir şey değişmedi. Tekrar deneyin.";
}
