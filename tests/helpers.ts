import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, inject } from "vitest";

export type Db = {
  pool: pg.Pool;
  /** Tüm satırlar */
  rows: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
  /** İlk satırın ilk sütunu */
  value: <T = unknown>(sql: string, params?: unknown[]) => Promise<T>;
};

/** Dosya başına temiz bir veritabanı açar. */
export function testDb(): Db {
  const name = `t_${randomUUID().replaceAll("-", "")}`;
  const db = {} as Db;
  beforeAll(async () => {
    const serverUrl = inject("serverUrl");
    const admin = new pg.Client({ connectionString: `${serverUrl}postgres` });
    await admin.connect();
    // Aynı anda iki dosya kopyalamasın diye kilit alınır.
    await admin.query("select pg_advisory_lock(1)");
    await admin.query(`create database ${name} template template_erp`);
    await admin.end();
    // Testin doğrudan yazdıkları terminal komutu sayılır; kişisi belli olmayan yazma reddedilir (015).
    db.pool = new pg.Pool({ connectionString: `${serverUrl}${name}`, max: 10, options: "-c erp.terminal=on" });
  });
  afterAll(() => db.pool?.end());
  db.rows = async <T>(sql: string, params?: unknown[]) =>
    (await db.pool.query(sql, params)).rows as T[];
  db.value = async <T>(sql: string, params?: unknown[]) => {
    const row = (await db.pool.query(sql, params)).rows[0];
    return (row ? Object.values(row)[0] : undefined) as T;
  };
  return db;
}

/** Veritabanını demo olarak işaretler. İçinde kayıt varsa reddedilir, bu yüzden testin başında çağrılır. */
export const markDemo = (db: Db) => db.rows("update app_settings set is_demo = true");

let counter = 0;

/** Testlik ürün ve tek varyant. Varsayılan: 2.200 TL, KDV %10. */
export async function newVariant(
  db: Db,
  options: { price?: number; vat?: number; reorder?: number } = {},
): Promise<number> {
  counter += 1;
  const productId = await db.value<number>(
    `insert into products (name, category, price, vat_rate)
     values ($1, 'Ayakkabı', $2, $3) returning id`,
    [`Deneme ürünü ${counter}`, options.price ?? 2200, options.vat ?? 10],
  );
  return db.value<number>(
    `insert into product_variants (product_id, color, size, reorder_level)
     values ($1, 'Siyah', '42', $2) returning id`,
    [productId, options.reorder ?? 2],
  );
}

export async function openStock(db: Db, variantId: number, quantity: number, unitCost = 1100) {
  await db.rows("select record_opening($1, $2, $3, 'admin')", [variantId, quantity, unitCost]);
}

export async function stock(db: Db, variantId: number) {
  const [row] = await db.rows<{
    on_hand: number;
    reserved: number;
    available: number;
    stock_value: string;
    average_cost: string | null;
  }>("select * from variant_stock where variant_id = $1", [variantId]);
  return row;
}

/** Bir fişi "120 +2200.00" biçiminde satırlara çevirir. */
export async function entryLines(db: Db, where: string, params: unknown[] = []) {
  const rows = await db.rows<{ account_code: string; amount: string }>(
    `select l.account_code, (l.debit - l.credit)::text as amount
       from journal_lines l join journal_entries e on e.id = l.journal_entry_id
      where ${where} order by e.id, l.id`,
    params,
  );
  return rows.map((row) => `${row.account_code} ${row.amount}`);
}
