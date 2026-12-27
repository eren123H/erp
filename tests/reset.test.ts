import type { Pool } from "pg";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { GET } from "@/app/api/cron/reset/route";
import { query } from "@/lib/db";
import { markDemo, testDb } from "./helpers";

const db = testDb();
const app = globalThis as unknown as { pool?: Pool };
beforeAll(async () => {
  process.env.DATABASE_URL = db.pool.options.connectionString;
  process.env.CRON_SECRET = "deneme-anahtari";
  await markDemo(db);
  await db.rows("select reset_demo()");
});
afterAll(() => {
  delete process.env.CRON_SECRET;
  return app.pool?.end();
});

const reset = (authorization?: string) =>
  GET(new Request("http://localhost/api/cron/reset", { headers: authorization ? { authorization } : {} }));

test("anahtarsız ya da yanlış anahtarlı istek hiçbir şeyi silmez", async () => {
  await db.rows("insert into customers (name, city) values ('Ziyaretçi', 'İzmir')");
  for (const wrong of [undefined, "Bearer yanlis", "Bearer deneme-anahtarx", "deneme-anahtari", "Bearer undefined"]) {
    expect((await reset(wrong)).status).toBe(401);
  }
  expect(await db.value("select count(*)::int from customers where name = 'Ziyaretçi'")).toBe(1);
});

test("CRON_SECRET tanımlı değilse uç nokta kapalıdır", async () => {
  delete process.env.CRON_SECRET;
  expect((await reset("Bearer undefined")).status).toBe(401);
  expect((await reset("Bearer ")).status).toBe(401);
  process.env.CRON_SECRET = "deneme-anahtari";
});

test("uzun süre boşta kalan bağlantı yeniden kullanılmaz", async () => {
  // Vercel uyurken sayaçlar durur, Neon da uyuyunca bağlantıyı kapatır. Uyanınca eski bağlantıya güvenilmez.
  const pid = async () => (await query<{ pid: number }>("select pg_backend_pid() as pid"))[0].pid;
  const first = await pid();
  expect(await pid()).toBe(first);
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now + 60_000);
  try {
    expect(await pid()).not.toBe(first);
  } finally {
    clock.mockRestore();
  }
});

test("veritabanına o an ulaşılamazsa sıfırlama yeniden dener", async () => {
  await db.rows("insert into customers (name, city) values ('Uyuyan', 'İzmir')");
  const unreachable = vi.spyOn(app.pool!, "query")
    .mockImplementationOnce(() => Promise.reject(new Error("Connection terminated due to connection timeout")));
  try {
    const result = await reset("Bearer deneme-anahtari");
    expect(result.status).toBe(200);
    expect((await result.json()).attempt).toBe(2);
  } finally {
    unreachable.mockRestore();
  }
  expect(await db.value("select count(*)::int from customers where name = 'Uyuyan'")).toBe(0);
});

test("işlem yapan biriyle kilitlenince yeniden dener ve sıfırlar", async () => {
  const visitor = await db.pool.connect();
  try {
    // Ziyaretçi ürünü tutuyor, sıfırlama siparişleri tutup ürünü bekliyor. Ziyaretçi sipariş
    // okumak isteyince ikisi de birbirini bekler; PostgreSQL bir saniye sonra sıfırlamayı iptal eder.
    await visitor.query("set deadlock_timeout = '30s'");
    await visitor.query("begin");
    await visitor.query("select 1 from product_variants where id = 1 for no key update");
    const response = reset("Bearer deneme-anahtari");
    await expect.poll(() => db.value(
      "select count(*)::int from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
    )).toBe(1);
    await visitor.query("select count(*) from sales_orders");
    await visitor.query("commit");
    const result = await response;
    expect(result.status).toBe(200);
    expect((await result.json()).attempt).toBeGreaterThan(1);
  } finally {
    visitor.release(true);
  }
  expect(await db.value("select count(*)::int from customers where name = 'Ziyaretçi'")).toBe(0);
});
