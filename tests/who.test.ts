import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import pg, { type Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import type { ActionResult, FormAction } from "@/lib/actions/run";
import { changePassword } from "@/lib/actions/session";
import { actAs, call, query } from "@/lib/db";
import { hashPassword } from "@/lib/password.mjs";
import { resetDemo } from "../scripts/migrate.mjs";
import { entryLines, markDemo, newVariant, openStock, testDb } from "./helpers";
import { newChannel } from "./sales-helpers";
import { jar, newUser, signInAs } from "./session-helpers";

// Kural 8: her işin kimin yaptığı, uygulama unutsa bile veritabanında belli olur.
vi.mock("next/headers", () => ({ cookies: async () => jar }));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const db = testDb();
const app = globalThis as unknown as { pool?: Pool };
const form = (fields: Record<string, string | number | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) for (const one of [value].flat()) data.append(key, String(one));
  return data;
};
type Log = { field: string; old_value: string | null; new_value: string | null; user_id: number | null; role: string | null };
const log = (table: string, id: number, database = db) => database.rows<Log>(
  "select field, old_value, new_value, user_id, role from change_log where table_name = $1 and record_id = $2 order by id", [table, id]);

let actions: Record<string, FormAction>;
/** İşlemi bu kişi olarak yapar, başarısızsa testi durdurur. */
async function as(user: number, action: string, fields: Parameters<typeof form>[0] = {}): Promise<ActionResult> {
  await signInAs(db, user);
  const result = await actions[action](null, form(fields));
  expect(result, action).toMatchObject({ ok: true });
  return result;
}
const idOf = (result: ActionResult) => Number(result.href!.split("/").pop());

beforeAll(async () => {
  process.env.DATABASE_URL = db.pool.options.connectionString;
  actions = Object.assign({}, ...(await Promise.all([
    import("@/lib/actions/stock"), import("@/lib/actions/purchasing"), import("@/lib/actions/sales"), import("@/lib/actions/accounting"),
    import("@/lib/actions/settings"), import("@/lib/actions/import"), import("@/lib/actions/users"),
  ])));
});
afterAll(() => app.pool?.end());
beforeEach(() => jar.values.clear());

describe("kişisi belli olmayan işlem reddedilir", () => {
  const unknown = /İşlemi yapan kişi belli değil/;

  test("iş kayıtlarının hepsi bu kurala bağlıdır", async () => {
    const free = await db.rows<{ name: string }>(
      `select c.relname as name from pg_class c
        where c.relkind = 'r' and c.relnamespace = 'public'::regnamespace
          and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'known_person')
        order by 1`);
    // Hesap planı elle değişmez; geri kalanlar girişin kendi kayıtları ve defterin kendisidir.
    expect(free.map((row) => row.name)).toEqual(
      ["accounts", "app_settings", "change_log", "schema_migrations", "sign_in_attempts", "user_devices", "user_sessions"]);
  });

  test("uygulama kişiyi söylemeyi unutursa hiçbir tabloya yazamaz", async () => {
    const id = await newVariant(db);
    await expect(query("insert into suppliers (name) values ('Kimsesiz')")).rejects.toThrow(unknown);
    await expect(query("update products set price = 1")).rejects.toThrow(unknown);
    await expect(query("update product_variants set reorder_level = 9")).rejects.toThrow(unknown);
    await expect(query("insert into users (username, name, roles, password_hash) values ('kimsesiz', 'Kimsesiz', '{admin}', 'scrypt$x')")).rejects.toThrow(unknown);
    await expect(query("truncate payout_lines")).rejects.toThrow(unknown);
    await expect(call("record_opening", [id, 5, 100, "admin"])).rejects.toThrow(unknown);
    await expect(actAs({ userId: null, role: "admin" }, () => call("record_opening", [id, 5, 100, "admin"]))).rejects.toThrow(unknown);
    expect(await db.value("select count(*)::int from stock_movements where variant_id = $1", [id])).toBe(0);
  });

  test("terminal komutu ayrıca belli olur", async () => {
    const id = await newUser(db, ["sales"]);
    expect(await log("users", id)).toEqual([{ field: "created", old_value: null, new_value: null, user_id: null, role: null }]);
  });
});

describe("işin sahibi", () => {
  test("sipariş boyunca her adım yapanın adıyla ve izin veren rolüyle kalır", async () => {
    const [seller, keeper, clerk] = [await newUser(db, ["sales"]), await newUser(db, ["warehouse"]), await newUser(db, ["admin", "accounting"])];
    const channel = await newChannel(db);
    const variant = await newVariant(db);
    await as(clerk, "recordOpening", { variant_id: variant, quantity: 10, unit_cost: "1.100" });
    const order = idOf(await as(seller, "createOrder", { channel_id: channel, variant_id: variant, quantity: 1 }));
    await as(clerk, "approveOrder", { id: order });
    await as(keeper, "shipOrder", { id: order });
    await as(seller, "completeOrder", { id: order });
    await as(clerk, "createPayout", { channel_id: channel, paid: "1.688", expected: "1688.00" });
    const line = await db.value<number>("select id from sales_order_lines where sales_order_id = $1", [order]);
    await as(keeper, "registerReturn", { id: order, reason: "size", [`good-${line}`]: 1 });

    expect(await db.rows("select user_id, actor from sales_orders where id = $1", [order])).toEqual([{ user_id: seller, actor: "sales" }]);
    expect(await log("sales_orders", order)).toEqual([
      { field: "status", old_value: "new", new_value: "approved", user_id: clerk, role: "admin" },
      { field: "status", old_value: "approved", new_value: "shipped", user_id: keeper, role: "warehouse" },
      { field: "status", old_value: "shipped", new_value: "completed", user_id: seller, role: "sales" },
      { field: "status", old_value: "completed", new_value: "returned", user_id: keeper, role: "warehouse" },
    ]);
    expect(await db.rows("select type, user_id, actor from stock_movements where variant_id = $1 order by id", [variant])).toEqual([
      { type: "opening", user_id: clerk, actor: "admin" }, { type: "shipment", user_id: keeper, actor: "warehouse" },
      { type: "return", user_id: keeper, actor: "warehouse" },
    ]);
    // Hakedişi yönetici de olan kişi girdi, kayda izin veren rolü yazıldı.
    expect(await db.rows("select user_id, actor from payouts where channel_id = $1", [channel])).toEqual([{ user_id: clerk, actor: "accounting" }]);
    expect(await db.rows("select user_id, actor from returns where sales_order_id = $1", [order])).toEqual([{ user_id: keeper, actor: "warehouse" }]);
    expect(await db.value("select count(*)::int from journal_entries where user_id is null")).toBe(0);
  });

  test("tek kişi bütün rollerle örnek siparişi baştan sona götürür: 490, 1.688, −160", async () => {
    const owner = await newUser(db, ["admin", "accounting"]);
    const channel = await newChannel(db);
    const variant = await newVariant(db);
    await as(owner, "recordOpening", { variant_id: variant, quantity: 5, unit_cost: "1.100" });
    const order = idOf(await as(owner, "createOrder", { channel_id: channel, variant_id: variant, quantity: 1 }));
    await as(owner, "approveOrder", { id: order });
    await as(owner, "shipOrder", { id: order });
    await as(owner, "completeOrder", { id: order });
    expect(await db.value("select profit from sales_order_profit where sales_order_id = $1", [order])).toBe("490.00");
    expect(await db.value("select payable from sales_order_bank where sales_order_id = $1", [order])).toBe("1688.00");
    await as(owner, "createPayout", { channel_id: channel, paid: "1.688", expected: "1688.00" });
    expect(await entryLines(db, "e.payout_id = (select max(id) from payouts)")).toContain("102 1688.00");
    const line = await db.value<number>("select id from sales_order_lines where sales_order_id = $1", [order]);
    await as(owner, "registerReturn", { id: order, reason: "size", [`good-${line}`]: 1 });
    expect(await db.value("select profit from sales_order_profit where sales_order_id = $1", [order])).toBe("-160.00");
  });

  test("iptal eden belli olur", async () => {
    const [seller, other] = [await newUser(db, ["sales"]), await newUser(db, ["sales"])];
    const order = idOf(await as(seller, "createOrder", { channel_id: await newChannel(db), variant_id: await newVariant(db), quantity: 1 }));
    await as(other, "cancelOrder", { id: order });
    expect(await log("sales_orders", order)).toMatchObject([{ new_value: "cancelled", user_id: other, role: "sales" }]);
  });

  test("satın alma, mal kabul, sayım, hasar ve ters kayıt", async () => {
    const [boss, keeper] = [await newUser(db, ["admin"]), await newUser(db, ["warehouse"])];
    const variant = await newVariant(db);
    await as(boss, "createSupplier", { name: "Kim yaptı tedarik" });
    const supplier = await db.value<number>("select id from suppliers where name = 'Kim yaptı tedarik'");
    const purchase = idOf(await as(boss, "createPurchaseOrder", { supplier_id: supplier, variant_id: variant, quantity: 4, unit_cost: "100" }));
    const line = await db.value<number>("select id from purchase_order_lines where purchase_order_id = $1", [purchase]);
    await as(keeper, "receiveGoods", { id: purchase, [`received-${line}`]: 4 });
    await as(keeper, "recordCount", { variant_id: variant, counted: 5 });
    await as(boss, "recordDamage", { variant_id: variant, quantity: 1 });
    await as(keeper, "reverseMovement", { id: await db.value<number>("select max(id) from stock_movements where variant_id = $1", [variant]) });
    expect(await db.rows("select user_id from purchase_orders where id = $1", [purchase])).toEqual([{ user_id: boss }]);
    expect(await db.rows("select user_id from goods_receipts where purchase_order_id = $1", [purchase])).toEqual([{ user_id: keeper }]);
    expect((await db.rows("select user_id from stock_movements where variant_id = $1 order by id", [variant])).map((row) => row.user_id))
      .toEqual([keeper, keeper, boss, keeper]);
    // Ürün sayfası hareketleri bu görünümden okur.
    expect(await db.value("select user_id from movement_history where variant_id = $1 order by id limit 1", [variant])).toBe(keeper);
  });

  test("yazan başka birinin kimliğini veremez", async () => {
    const [seller, other] = [await newUser(db, ["admin"]), await newUser(db, ["admin"])];
    const variant = await newVariant(db);
    await actAs({ userId: seller, role: "admin" }, () => query(
      "insert into purchase_orders (supplier_id, actor, user_id) select id, 'admin', $1 from suppliers limit 1", [other]));
    expect(await db.value("select user_id from purchase_orders order by id desc limit 1")).toBe(seller);
    expect(variant).toBeGreaterThan(0);
  });

  test("kaydın sahibi sonradan da değişmez, deftere başkasının adıyla satır eklenmez", async () => {
    const [seller, other] = [await newUser(db, ["admin"]), await newUser(db, ["admin"])];
    const order = idOf(await as(seller, "createOrder", { channel_id: await newChannel(db), variant_id: await newVariant(db), quantity: 1 }));
    await actAs({ userId: other, role: "admin" }, () => query("update sales_orders set user_id = $2, actor = 'warehouse' where id = $1", [order, other]));
    expect(await db.rows("select user_id, actor from sales_orders where id = $1", [order])).toEqual([{ user_id: seller, actor: "admin" }]);

    const forge = "insert into change_log (table_name, record_id, field, user_id) values ('uydurma', 1, 'price', $1)";
    await expect(query(forge, [other])).rejects.toThrow(/İşlemi yapan kişi belli değil/);
    await actAs({ userId: seller, role: "admin" }, () => query(forge, [other]));
    expect(await log("uydurma", 1)).toMatchObject([{ user_id: seller }]);
  });

  test("beklenmeyen sorgu sıradaki kişinin işine karışmaz", async () => {
    const [first, second] = [await newUser(db, ["admin"]), await newUser(db, ["admin"])];
    let late!: Promise<unknown>;
    let wake!: () => void;
    const asleep = new Promise<void>((resolve) => (wake = resolve));
    await actAs({ userId: first, role: "admin" }, async () => {
      late = asleep.then(() => query("insert into suppliers (name) values ('Geç kalan')")); // await unutulmuş
    });
    // Havuz aynı bağlantıyı ikinci kişiye verir.
    await Promise.all([
      actAs({ userId: second, role: "admin" }, async () => {
        wake();
        await expect(late).rejects.toThrow(/İşlem bitti/);
      }),
    ]);
    expect(await db.value("select count(*)::int from suppliers where name = 'Geç kalan'")).toBe(0);
  });

  test("içeride yutulan veritabanı hatası kaydedildi diye geçmez", async () => {
    const boss = await newUser(db, ["admin"]);
    await expect(actAs({ userId: boss, role: "admin" }, async () => {
      await query("insert into suppliers (name) values ('Sessizce giden')");
      await query("select 1 / 0").catch(() => {});
      return "kaydedildi";
    })).rejects.toThrow(/geri alındı/);
    expect(await db.value("select count(*)::int from suppliers where name = 'Sessizce giden'")).toBe(0);
    expect(await query("select 1 as ok")).toEqual([{ ok: 1 }]);
  });

  test("aynı bağlantılardan geçen iki kişinin işi karışmaz", async () => {
    const people = [await newUser(db, ["admin"]), await newUser(db, ["admin"])];
    await Promise.all(Array.from({ length: 60 }, (_, n) => actAs({ userId: people[n % 2], role: "admin" }, async () => {
      const [{ id }] = await query<{ id: number }>("insert into products (name, category, price, vat_rate) values ($1, 'Deneme', 1, 10) returning id", [`Karışmaz ${n}`]);
      await new Promise((resolve) => setTimeout(resolve, n % 5));
      await query("update products set price = 2 where id = $1", [id]);
    })));
    const rows = await db.rows<{ n: number; user_id: number }>(
      `select substring(p.name from '[0-9]+')::int as n, l.user_id from change_log l join products p on p.id = l.record_id
        where l.table_name = 'products' and p.name like 'Karışmaz%'`);
    expect(rows).toHaveLength(120);
    expect(rows.filter((row) => row.user_id !== people[row.n % 2])).toEqual([]);
    // İş bitince bağlantıda kimse kalmaz.
    for (const row of await Promise.all(Array.from({ length: 5 }, () => query("select coalesce(current_setting('erp.user_id', true), '') as who")))) {
      expect(row).toEqual([{ who: "" }]);
    }
  });

  test("yarıda kalan işten ne kayıt ne iz kalır", async () => {
    const boss = await newUser(db, ["admin"]);
    const before = await db.value("select count(*)::int from change_log");
    await expect(actAs({ userId: boss, role: "admin" }, async () => {
      await query("insert into suppliers (name) values ('Yarım kalan')");
      await query("insert into products (name, category, price, vat_rate) values ('Yarım ürün', 'Deneme', 1, 10)");
      throw new Error("yarıda kaldı");
    })).rejects.toThrow("yarıda kaldı");
    expect(await db.value("select count(*)::int from suppliers where name = 'Yarım kalan'")).toBe(0);
    expect(await db.value("select count(*)::int from change_log")).toBe(before);
    // Bağlantı işin ortasında koparsa hata döner, sıradaki istek çalışır.
    await expect(actAs({ userId: boss, role: "admin" }, () => query("select pg_terminate_backend(pg_backend_pid())"))).rejects.toThrow();
    expect(await query("select 1 as ok")).toEqual([{ ok: 1 }]);
  });
});

describe("değişiklik defteri", () => {
  test("fiyat, oran ve ad değişince eskisi, yenisi, kişi ve zaman yazılır; değişmeyen yazılmaz", async () => {
    const boss = await newUser(db, ["admin"]);
    const product = idOf(await as(boss, "createProduct", { name: "Defterli forma", category: "Forma", price: "2.200", vat_rate: "10", colors: "Mavi", sizes: "M", reorder_level: 1 }));
    await as(boss, "updateProduct", { id: product, name: "Defterli forma", category: "Forma", price: "1.980,50", vat_rate: "10" });
    await as(boss, "updateProduct", { id: product, name: "Defterli forma", category: "Forma", price: "1.980,50", vat_rate: "10" });
    const by = { user_id: boss, role: "admin" };
    expect(await log("products", product)).toEqual([
      { field: "created", old_value: null, new_value: null, ...by },
      { field: "price", old_value: "2200.00", new_value: "1980.50", ...by },
    ]);
    expect(await db.value("select changed_at > now() - interval '1 minute' from change_log order by id desc limit 1")).toBe(true);

    const channel = { name: "Defterli kanal", kind: "marketplace", commission_rate: "18", withholding_rate: "1", shipping_fee: "100", service_vat_rate: "20" };
    await as(boss, "createChannel", channel);
    const id = await db.value<number>("select id from channels where name = 'Defterli kanal'");
    await as(boss, "updateChannel", { ...channel, id, commission_rate: "21,5", shipping_fee: "90" });
    expect(await log("channels", id)).toEqual([
      { field: "created", old_value: null, new_value: null, ...by },
      { field: "commission_rate", old_value: "18.00", new_value: "21.50", ...by },
      { field: "shipping_fee", old_value: "100.00", new_value: "90.00", ...by },
    ]);
  });

  test("kullanıcı değişikliği yazılır, şifre özeti asla", async () => {
    const phrase = "yağmurlu salı kahvesi";
    const boss = await newUser(db, ["admin"]);
    await as(boss, "createUser", { username: "defterli", name: "Defterli", roles: ["sales"] });
    const id = await db.value<number>("select id from users where username = 'defterli'");
    await as(boss, "updateUser", { id, name: "Defterli K.", roles: ["sales", "warehouse"] });
    await as(boss, "resetPassword", { id });
    await as(boss, "setUserActive", { id, active: "0" });
    await as(boss, "setUserActive", { id, active: "1" });
    await db.rows("update users set password_hash = $2, password_expires_at = null where id = $1", [id, await hashPassword(phrase)]);
    await signInAs(db, id);
    expect(await changePassword(null, form({ current: phrase, next: "üç kırmızı krampon", again: "üç kırmızı krampon" }))).toMatchObject({ ok: true });
    const by = { user_id: boss, role: "admin" };
    expect(await log("users", id)).toEqual([
      { field: "created", old_value: null, new_value: null, ...by },
      { field: "name", old_value: "Defterli", new_value: "Defterli K.", ...by },
      { field: "roles", old_value: "sales", new_value: "sales, warehouse", ...by },
      { field: "password", old_value: null, new_value: null, ...by },
      { field: "is_active", old_value: "true", new_value: "false", ...by },
      { field: "is_active", old_value: "false", new_value: "true", ...by },
      { field: "password", old_value: null, new_value: null, user_id: null, role: null },
      // Kendi şifresini değiştirdi: rolüyle değil, kendi adına.
      { field: "password", old_value: null, new_value: null, user_id: id, role: null },
    ]);
    expect(await db.value("select count(*)::int from change_log l where l::text like '%scrypt%'")).toBe(0);
  });

  test("defter silinmez, değiştirilmez, boşaltılmaz", async () => {
    for (const sql of ["update change_log set user_id = null", "delete from change_log", "truncate change_log"]) {
      await expect(db.rows(sql)).rejects.toThrow(/değiştirilemez ve silinemez/);
    }
  });
});

describe("demoda", () => {
  const demo = testDb();
  beforeAll(() => resetDemo(demo.pool.options.connectionString));

  test("hazır veri deftere yazılmaz, ziyaretçinin değişikliği rolüyle yazılır, gece silinir", async () => {
    const count = () => demo.value<number>("select count(*)::int from change_log");
    expect(await count()).toBe(0);
    const previous = [process.env.DATABASE_URL, app.pool] as const;
    process.env.DATABASE_URL = demo.pool.options.connectionString;
    app.pool = undefined;
    try {
      jar.values.set("role", "admin");
      expect(await actions.updateProduct(null, form({ id: 1, name: "Başka ad", category: "Forma", price: "1", vat_rate: "10" }))).toMatchObject({ ok: true });
      expect(await actions.createUser(null, form({ username: "ziyaretci", name: "Ziyaretçi", roles: ["admin"] }))).toEqual({ ok: false, message: "Bu işlem için yetkiniz yok." });
    } finally {
      await (app.pool as Pool | undefined)?.end();
      [process.env.DATABASE_URL, app.pool] = previous;
    }
    expect((await log("products", 1, demo)).map(({ user_id, role }) => ({ user_id, role }))[0]).toEqual({ user_id: null, role: "admin" });
    expect(await demo.value("select count(*)::int from sales_orders where customer_id is null")).toBe(0);
    await resetDemo(demo.pool.options.connectionString);
    expect(await count()).toBe(0);
  });
});

describe("eski kurulumdaki müşteri adları", () => {
  /** 001-014 ile kurulmuş bir veritabanı; 015 sonradan uygulanır. */
  async function before015(isDemo: boolean) {
    const name = `t_${randomUUID().replaceAll("-", "")}`;
    const admin = new pg.Client({ connectionString: `${inject("serverUrl")}postgres` });
    await admin.connect();
    await admin.query(`create database ${name} template template0`);
    await admin.end();
    const client = new pg.Client({ connectionString: `${inject("serverUrl")}${name}` });
    await client.connect();
    const files = readdirSync("db/migrations").sort();
    for (const file of files.filter((file) => file < "015")) await client.query(readFileSync(`db/migrations/${file}`, "utf8"));
    if (isDemo) await client.query("update app_settings set is_demo = true");
    await client.query(`
      insert into channels (name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate) values ('Kanal', true, 18, 1, 100, 20);
      insert into products (name, category, price, vat_rate) values ('Forma', 'Forma', 2200, 10);
      insert into product_variants (product_id, color, size) values (1, 'Mavi', 'M');
      select create_sales_order(1, customer_id_for('Deniz A.', 'İzmir'), '[{"variant_id": 1, "quantity": 1}]', 'admin');
      select create_sales_order(1, customer_id_for('Elif K.', 'Bursa'), '[{"variant_id": 1, "quantity": 1}]', 'admin');`);
    return { client, apply: () => client.query(`begin; ${readFileSync(`db/migrations/${files.find((file) => file.startsWith("015"))}`, "utf8")}; commit`) };
  }

  test("gerçek kurulumda silinir, siparişler ve tutarları kalır; eski kayıtta rol görünür", async () => {
    const { client, apply } = await before015(false);
    try {
      await apply();
      expect((await client.query("select count(*)::int as count from customers")).rows).toEqual([{ count: 0 }]);
      expect((await client.query("select id, customer_id, user_id, actor, a.gross from sales_orders o join sales_order_amounts a on a.sales_order_id = o.id order by id")).rows).toEqual([
        { id: 1001, customer_id: null, user_id: null, actor: "admin", gross: "2200.00" },
        { id: 1002, customer_id: null, user_id: null, actor: "admin", gross: "2200.00" },
      ]);
      // Dosyanın kendisi deftere iş yazmaz.
      expect((await client.query("select count(*)::int as count from change_log")).rows).toEqual([{ count: 0 }]);
    } finally {
      await client.end();
    }
  });

  test("canlıdaki demoda kalır", async () => {
    const { client, apply } = await before015(true);
    try {
      await apply();
      expect((await client.query("select count(*)::int as count from customers")).rows).toEqual([{ count: 2 }]);
      expect((await client.query("select count(*)::int as count from sales_orders where customer_id is null")).rows).toEqual([{ count: 0 }]);
    } finally {
      await client.end();
    }
  });

  test("bekleyen listesinde kayıt varsa hiçbir şey silinmez, dosya durur", async () => {
    const { client, apply } = await before015(false);
    try {
      await client.query("insert into waitlist_entries (variant_id, customer_id, quantity) values (1, 1, 1)");
      await expect(apply()).rejects.toThrow(/Bekleyenler listesinde kayıt var.*delete from waitlist_entries/);
      await client.query("rollback");
      expect((await client.query("select count(*)::int as count from customers")).rows).toEqual([{ count: 2 }]);
    } finally {
      await client.end();
    }
  });
});

test("gerçek kurulumda siparişe müşteri adı yazılamaz", async () => {
  const seller = await newUser(db, ["sales"]);
  const variant = await newVariant(db);
  await openStock(db, variant, 1);
  const order = idOf(await as(seller, "createOrder", { channel_id: await newChannel(db), customer_name: "Elif K.", customer_city: "İzmir", variant_id: variant, quantity: 1 }));
  expect(await db.value("select customer_id from sales_orders where id = $1", [order])).toBeNull();
  expect(await db.value("select count(*)::int from customers where name = 'Elif K.'")).toBe(0);
  for (const action of ["addWaitlistEntry", "notifyWaitlistEntry", "convertWaitlistEntry", "cancelWaitlistEntry"]) {
    await signInAs(db, await newUser(db, ["admin", "sales"]));
    expect(await actions[action](null, form({ id: 1, variant_id: variant, customer_name: "Elif K.", customer_city: "İzmir", quantity: 1 }))).toEqual({ ok: false, message: "Bu işlem için yetkiniz yok." });
  }
  await expect(markDemo(db)).rejects.toThrow("içinde kayıt var");
});
