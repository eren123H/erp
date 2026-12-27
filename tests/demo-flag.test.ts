import type { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import NotFound from "@/app/(app)/not-found";
import { GET } from "@/app/api/cron/reset/route";
import { approveOrder, createSampleOrder } from "@/lib/actions/sales";
import { getRole } from "@/lib/session";
import { resetDemo } from "../scripts/migrate.mjs";
import { markDemo, newVariant, openStock, testDb } from "./helpers";
import { newChannel, newCustomer } from "./sales-helpers";

// Gerçek bir satıcının veritabanı: demo işareti kapalı, içinde kendi kayıtları var.
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "admin" }) }) }));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const db = testDb();
const app = globalThis as unknown as { pool?: Pool };
const isDemo = () => db.value<boolean>("select is_demo()");
const count = (table: string) => db.value<number>(`select count(*)::int from ${table}`);
let variant: number;

beforeAll(async () => {
  process.env.DATABASE_URL = db.pool.options.connectionString;
  process.env.CRON_SECRET = "deneme-anahtari";
});
afterAll(() => {
  delete process.env.CRON_SECRET;
  return app.pool?.end();
});
afterEach(() => vi.unstubAllEnvs());

test("yeni kurulan veritabanı demo değildir", async () => {
  expect(await isDemo()).toBe(false);
});

describe("gerçek kayıt varken", () => {
  test("bulunamayan kayıt için verinin gece silindiği söylenmez", async () => {
    const page = renderToStaticMarkup(await NotFound());
    expect(page).toContain("Kayıt bulunamadı");
    expect(page).not.toMatch(/demo|gece/i);
  });

  beforeAll(async () => {
    await newChannel(db);
    variant = await newVariant(db);
    await openStock(db, variant, 5);
  });

  test("sıfırlama reddedilir, hiçbir kayıt silinmez", async () => {
    await expect(db.rows("select reset_demo()")).rejects.toThrow("Bu veritabanı demo değil, sıfırlanamaz.");
    expect(await count("stock_movements")).toBe(1);
    expect(await count("products")).toBe(1);
  });

  test("npm run db:demo gerçek veriyi silemez", async () => {
    await expect(resetDemo(db.pool.options.connectionString)).rejects.toThrow("içinde kayıt var");
    expect(await count("stock_movements")).toBe(1);
  });

  test("gece çağrısı hiçbir şey yapmadan döner", async () => {
    const result = await GET(new Request("http://localhost/api/cron/reset", { headers: { authorization: "Bearer deneme-anahtari" } }));
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ ok: true, skipped: "demo değil" });
    expect(await count("stock_movements")).toBe(1);
  });

  test("oturum ayarı açılsa bile hareketler ve fişler boşaltılamaz", async () => {
    for (const table of ["stock_movements", "journal_lines", "journal_entries"]) {
      await expect(db.rows(`begin; select set_config('erp.demo_reset', 'on', true); truncate ${table} cascade; commit`))
        .rejects.toThrow("silinemez");
    }
    expect(await count("stock_movements")).toBe(1);
  });

  test("işaret sonradan açılamaz", async () => {
    await expect(markDemo(db)).rejects.toThrow("içinde kayıt var");
    await expect(db.rows("begin; delete from app_settings; insert into app_settings (is_demo) values (true); commit"))
      .rejects.toThrow("içinde kayıt var");
    expect(await isDemo()).toBe(false);
  });

  test("ayar satırı silinirse demo sayılmaz", async () => {
    const client = await db.pool.connect();
    try {
      await client.query("begin");
      await client.query("delete from app_settings");
      expect((await client.query("select is_demo() as demo")).rows).toEqual([{ demo: false }]);
      await expect(client.query("select reset_demo()")).rejects.toThrow("demo değil");
    } finally {
      await client.query("rollback");
      client.release();
    }
  });

  test("demo sınırı uygulanmaz", async () => {
    const product = await db.value("select product_id from product_variants where id = $1", [variant]);
    await db.rows("insert into product_variants (product_id, color, size) select $1, 'Renk', n::text from generate_series(1, 600) n", [product]);
    expect(await count("product_variants")).toBe(601);
    const customer = await newCustomer(db);
    await db.rows("insert into waitlist_entries (variant_id, customer_id, quantity) select $1, $2, 1 from generate_series(1, 210)", [variant, customer]);
    await db.rows("insert into channels (name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate) select 'Kanal no ' || n, true, 1, 1, 1, 20 from generate_series(1, 40) n");
    expect(await count("channels")).toBe(41);
  });

  test("örnek sipariş açılamaz", async () => {
    await expect(db.rows("select create_sample_order()")).rejects.toThrow("Örnek sipariş yalnızca demoda açılır.");
    expect(await count("sales_orders")).toBe(0);
  });

  test("rol çerezi hiçbir kapıyı açmaz", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("LOCAL_ROLE_LOGIN", "1");
    expect(await getRole()).toBeNull();
    for (const action of [approveOrder, createSampleOrder]) {
      expect(await (action as typeof approveOrder)(null, new FormData())).toEqual({ ok: false, message: "Önce giriş ekranından bir rol seçin." });
    }
  });

  test("bu bilgisayarda denerken rol seçilebilir, yalnızca açıkça istenirse", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await getRole()).toBeNull();
    vi.stubEnv("LOCAL_ROLE_LOGIN", "1");
    expect(await getRole()).toBe("admin");
  });
});

describe("demo veritabanında", () => {
  const demo = testDb();
  beforeAll(async () => {
    await resetDemo(demo.pool.options.connectionString);
  });

  test("boş veritabanı db:demo ile demo olur", async () => {
    expect(await demo.value("select is_demo()")).toBe(true);
    expect(await demo.value<number>("select count(*)::int from sales_orders")).toBeGreaterThan(0);
  });

  test("işaretli veritabanı yeniden sıfırlanabilir", async () => {
    await demo.rows("insert into suppliers (name) values ('Ziyaretçi tedarikçisi')");
    await resetDemo(demo.pool.options.connectionString);
    expect(await demo.value("select count(*)::int from suppliers where name = 'Ziyaretçi tedarikçisi'")).toBe(0);
  });

  test("kanal ve tedarikçi sayısı sınırlıdır", async () => {
    await expect(demo.rows(
      "insert into channels (name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate) select 'Kanal no ' || n, true, 1, 1, 1, 20 from generate_series(1, 8) n",
    )).rejects.toThrow(/en fazla 10 kanal/);
    await expect(demo.rows("insert into suppliers (name) select 'Tedarikçi no ' || n from generate_series(1, 48) n"))
      .rejects.toThrow(/en fazla 50 tedarikçi/);
  });

  test("hazır kanallar değiştirilemez, ziyaretçi kendi eklediğini değiştirir", async () => {
    await expect(demo.rows("update channels set is_marketplace = false, withholding_rate = 0 where id = 2")).rejects.toThrow(/Hazır kanallar demoda değiştirilemez/);
    const own = await newChannel(demo);
    await demo.rows("update channels set commission_rate = 40 where id = $1", [own]);
    expect(await demo.value("select commission_rate from channels where id = $1", [own])).toBe("40.00");
  });

  test("örnek sipariş ziyaretçinin eklediği kanala düşmez", async () => {
    await demo.rows(
      "insert into channels (name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate) select 'Uçuk kanal ' || n, true, 100, 100, 999999, 20 from generate_series(1, 5) n",
    );
    for (let n = 0; n < 25; n++) await demo.rows("select create_sample_order()");
    expect(await demo.rows("select distinct channel_id from sales_orders where actor = 'system' and channel_id > 3")).toEqual([]);
    await resetDemo(demo.pool.options.connectionString);
  });

  test("işaret kapatılınca geri açılamaz", async () => {
    const client = await demo.pool.connect();
    try {
      await client.query("begin");
      await client.query("update app_settings set is_demo = false");
      await expect(client.query("update app_settings set is_demo = true")).rejects.toThrow("içinde kayıt var");
    } finally {
      await client.query("rollback");
      client.release();
    }
  });
});
