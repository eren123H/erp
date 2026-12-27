import "server-only";
import { Pool, type QueryResultRow } from "pg";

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

/**
 * Sorgu çalıştırır. numeric sütunlar metin olarak gelir: para JavaScript
 * number'ına çevrilmez, çünkü ondalık sayılar kuruş kaçırır.
 */
export async function query<T extends QueryResultRow>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await getPool().query<T>(sql, params)).rows;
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
  if (code === "23505") return "Bu kayıt zaten var.";
  if (code === "23502" || code === "23503") return "Seçilen kayıt bulunamadı. Sayfayı yenileyip tekrar deneyin.";
  if (code === "23514" || code === "22003") return "Girilen değerlerden biri geçerli değil.";
  console.error(error);
  return "İşlem kaydedilemedi, hiçbir şey değişmedi. Tekrar deneyin.";
}
