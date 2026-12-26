import { beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import type { FormAction } from "@/lib/actions/run";
import { roles, type Role } from "@/lib/permissions";
import { newVariant, openStock, stock, testDb } from "./helpers";
import { approve, complete, newChannel, newCustomer, newSale, sellAndShip, status } from "./sales-helpers";

// Sunucu işlemleri tarayıcı olmadan, doğrudan çağrılır: "düğmeyi gizledik ama
// isteği elle gönderen biri geçebiliyor mu?" sorusunun testi.
let role: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (role ? { value: role } : undefined) }),
}));
vi.mock("next/cache", () => ({ refresh: () => {} }));

const db = testDb();
let actions: Record<string, FormAction>;

beforeAll(async () => {
  process.env.DATABASE_URL = `${inject("serverUrl")}${await db.value("select current_database()")}`;
  actions = {
    ...(await import("@/lib/actions/stock")),
    ...(await import("@/lib/actions/purchasing")),
    ...(await import("@/lib/actions/sales")),
    ...(await import("@/lib/actions/accounting")),
  } as unknown as Record<string, FormAction>;
  return () => (globalThis as unknown as { pool?: { end(): Promise<void> } }).pool?.end();
});
beforeEach(() => void (role = undefined));

const form = (fields: Record<string, string | number>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.append(key, String(value));
  return data;
};

// TASARIM.md bölüm 4'teki tablo, işlem işlem.
const allowed: Record<string, Role[]> = {
  createProduct: ["admin"],
  updateProduct: ["admin"],
  addVariant: ["admin"],
  updateReorderLevel: ["admin"],
  recordOpening: ["admin"],
  recordCount: ["admin", "warehouse"],
  recordDamage: ["admin", "warehouse"],
  reverseMovement: ["admin", "warehouse"],
  createPurchaseOrder: ["admin"],
  receiveGoods: ["admin", "warehouse"],
  createSampleOrder: ["admin", "sales"],
  createOrder: ["admin", "sales"],
  approveOrder: ["admin", "sales"],
  shipOrder: ["admin", "warehouse"],
  completeOrder: ["admin", "sales"],
  cancelOrder: ["admin", "sales"],
  registerReturn: ["admin", "sales", "warehouse"],
  addWaitlistEntry: ["admin", "sales"],
  notifyWaitlistEntry: ["admin", "sales"],
  convertWaitlistEntry: ["admin", "sales"],
  cancelWaitlistEntry: ["admin", "sales"],
  createPayout: ["accounting"],
};

describe("rol izni sunucuda kontrol edilir", () => {
  test("her işlemin izin satırı vardır", () => {
    const exported = Object.keys(actions).filter((name) => typeof actions[name] === "function");
    expect(exported.sort()).toEqual(Object.keys(allowed).sort());
  });

  for (const [name, permitted] of Object.entries(allowed)) {
    for (const candidate of roles) {
      const isAllowed = permitted.includes(candidate);
      test(`${name}: ${candidate} ${isAllowed ? "yapabilir" : "yapamaz"}`, async () => {
        role = candidate;
        // Boş form: yetkisi olan rol "form hatalı" yanıtına, olmayan "yetkiniz yok"a takılır.
        const result = await actions[name](null, new FormData());
        if (isAllowed) expect(result.message).not.toMatch(/yetkiniz yok/);
        else expect(result).toEqual({ ok: false, message: "Bu işlem için yetkiniz yok." });
      });
    }
  }

  test("rolü olmayan ya da çerezi uydurulmuş ziyaretçi hiçbir işlem yapamaz", async () => {
    for (const fake of [undefined, "root", "system", "ADMIN"]) {
      role = fake;
      for (const name of Object.keys(allowed)) {
        expect(await actions[name](null, new FormData())).toMatchObject({
          ok: false, message: expect.stringMatching(/rol seçin/),
        });
      }
    }
  });

  test("yetkisiz istek veriyi değiştirmez", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await newSale(db, channel, [[id, 1]]);
    await approve(db, order);
    role = "sales";
    await actions.shipOrder(null, form({ id: order }));
    role = "accounting";
    await actions.recordCount(null, form({ variant_id: id, counted: 0 }));
    expect(await status(db, order)).toBe("approved");
    expect((await stock(db, id)).on_hand).toBe(5);
  });
});

describe("işlemler formdan veritabanına", () => {
  test("yönetici siparişi baştan sona götürür", async () => {
    role = "admin";
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const created = await actions.createOrder(null, form({
      channel_id: channel, customer_name: "Elif K.", customer_city: "İzmir", variant_id: id, quantity: 2,
    }));
    expect(created).toMatchObject({ ok: true });
    const order = Number(created.href!.split("/").pop());
    expect(await actions.approveOrder(null, form({ id: order }))).toMatchObject({ ok: true });
    expect(await actions.shipOrder(null, form({ id: order }))).toMatchObject({ ok: true });
    const line = await db.value("select id from sales_order_lines where sales_order_id = $1", [order]);
    expect(await actions.registerReturn(null, form({
      id: order, reason: "size", [`good-${line}`]: 1, [`damaged-${line}`]: 1,
    }))).toMatchObject({ ok: true });
    expect(await status(db, order)).toBe("returned");
    expect((await stock(db, id)).on_hand).toBe(4);
  });

  test("iş kuralı hatası kullanıcıya anlaşılır metinle döner", async () => {
    role = "warehouse";
    const id = await newVariant(db);
    await openStock(db, id, 1);
    expect(await actions.recordDamage(null, form({ variant_id: id, quantity: 9 }))).toEqual({
      ok: false, message: "Stok yetersiz: eldeki 1 adet, çıkmak istenen 9 adet.",
    });
  });

  test("bozuk girişler veritabanına ulaşmadan reddedilir", async () => {
    role = "warehouse";
    const id = await newVariant(db);
    await openStock(db, id, 5);
    for (const counted of ["-1", "1.5", "abc", "", "1e3", "99999999999"]) {
      expect(await actions.recordCount(null, form({ variant_id: id, counted }))).toMatchObject({ ok: false });
    }
    expect((await stock(db, id)).on_hand).toBe(5);
  });

  test("muhasebe hakedişi Türkçe yazılmış tutarla kaydeder", async () => {
    role = "accounting";
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    await newCustomer(db);
    await complete(db, await sellAndShip(db, channel, [[id, 1]]));
    const result = await actions.createPayout(null, form({ channel_id: channel, paid: "1.600,50", expected: "1688.00" }));
    expect(result).toMatchObject({ ok: true });
    expect(await db.value("select difference from payouts where channel_id = $1", [channel])).toBe("87.50");
  });

  const product = { name: "Kaleci eldiveni", category: "Ekipman", price: "650,00", vat_rate: "20", colors: "Mavi, Kırmızı", sizes: "8, 9, 10", reorder_level: 2 };

  test("ürün eklenince her renk ve beden için varyant açılır", async () => {
    role = "admin";
    const result = await actions.createProduct(null, form(product));
    expect(result).toMatchObject({ ok: true });
    expect(await db.value(
      "select count(*)::int from product_variants v join products p on p.id = v.product_id where p.name = 'Kaleci eldiveni'")).toBe(6);
  });

  test("görünmez karakterler addan sayılmaz", async () => {
    role = "admin";
    expect(await actions.createProduct(null, form({ ...product, name: "\u200b\u200b\u200b" }))).toEqual({ ok: false, message: "Ürün adı boş olamaz." });
    // Harf sınıfından sayılan ama ekranda boş duran karakterler: Hangul dolgusu, boş Braille.
    for (const blank of ["\u3164\u3164", "\u2800\u2800", "\u115f\u034f\ufe0f"]) {
      expect(await actions.createProduct(null, form({ ...product, name: blank }))).toEqual({ ok: false, message: "Ürün adı boş olamaz." });
    }
    expect(await actions.createProduct(null, form({ ...product, name: "Kaleci\0 dizliği\u202e" }))).toMatchObject({ ok: true });
    expect(await db.value("select count(*)::int from products where name = 'Kaleci dizliği'")).toBe(1);
  });

  test("yapıştırılan metindeki sekme iki kelimeyi birleştirmez", async () => {
    role = "admin";
    expect(await actions.createProduct(null, form({ ...product, name: "Antrenman\tçorabı \n uzun" }))).toMatchObject({ ok: true });
    expect(await db.value("select count(*)::int from products where name = 'Antrenman çorabı uzun'")).toBe(1);
  });

  test("sınırın dışındaki fiyat anlaşılır metinle reddedilir", async () => {
    role = "admin";
    for (const price of ["1.000.000", "0", "-5", "0,00", "999999999"]) {
      expect(await actions.createProduct(null, form({ ...product, name: "Pahalı ürün", price }))).toEqual({
        ok: false, message: "Satış fiyatı 0,01 ile 999.999,99 TL arasında olmalı.",
      });
    }
  });

  test("olmayan varyantın kritik sınırı değişti denmez", async () => {
    role = "admin";
    expect(await actions.updateReorderLevel(null, form({ variant_id: 999_999, reorder_level: 5 }))).toEqual({
      ok: false, message: "Ürün bulunamadı.",
    });
  });

  test("demo sınırı aynı anda gelen isteklerle de aşılamaz", async () => {
    const id = await newVariant(db);
    role = "admin";
    const letters = "A,B,C,D,E,F,G,H,I,J";
    const products = await Promise.all(Array.from({ length: 12 }, (_, n) =>
      actions.createProduct(null, form({ ...product, name: `Toplu ürün ${n}`, colors: letters, sizes: letters }))));
    expect(products.filter((result) => result?.ok).length).toBeGreaterThan(0);
    expect(products.filter((result) => !result?.ok).length).toBeGreaterThan(0);
    expect(await db.value("select count(*)::int from product_variants")).toBeLessThanOrEqual(500);
    // Reddedilen istek varyantsız ürün de bırakmaz.
    expect(await db.value("select count(*)::int from products p where not exists (select from product_variants where product_id = p.id)")).toBe(0);

    const entries = await Promise.all(Array.from({ length: 220 }, () =>
      actions.addWaitlistEntry(null, form({ variant_id: id, customer_name: "Elif K.", customer_city: "İzmir", quantity: 1 }))));
    expect(entries.filter((result) => result?.ok).length).toBeGreaterThan(0);
    expect(await db.value("select count(*)::int from waitlist_entries where status in ('waiting', 'notified')")).toBe(200);
  });

  test("demo dolunca yeni varyant ve bekleyen eklenmez", async () => {
    const id = await db.value<number>("select min(variant_id) from variant_stock where available <= 0");
    await db.rows(
      `insert into waitlist_entries (variant_id, customer_id, quantity)
       select $1, customer_id_for('Kalabalık', 'İzmir'), 1
         from generate_series(1, 200 - (select count(*)::int from waitlist_entries where status in ('waiting', 'notified')))`, [id]);
    await db.rows(
      `insert into product_variants (product_id, color, size)
       select product_id, 'Renk', n::text
         from product_variants, generate_series(1, 500 - (select count(*)::int from product_variants)) n where id = $1`, [id]);
    role = "admin";
    expect(await actions.addWaitlistEntry(null, form({ variant_id: id, customer_name: "Elif K.", customer_city: "İzmir", quantity: 1 })))
      .toMatchObject({ ok: false, message: expect.stringMatching(/en fazla 200 bekleyen/) });
    expect(await actions.createProduct(null, form({ ...product, name: "Son ürün" })))
      .toMatchObject({ ok: false, message: expect.stringMatching(/en fazla 500 varyant/) });
    expect(await actions.addVariant(null, form({ product_id: 1, color: "Mor", size: "1", reorder_level: 1 })))
      .toMatchObject({ ok: false, message: expect.stringMatching(/en fazla 500 varyant/) });
  });
});
