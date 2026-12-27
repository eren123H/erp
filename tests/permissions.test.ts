import { beforeAll, beforeEach, describe, expect, inject, test, vi } from "vitest";
import type { FormAction } from "@/lib/actions/run";
import { can, roleFor, roles, type Permission, type Role } from "@/lib/permissions";
import { markDemo, newVariant, openStock, stock, testDb } from "./helpers";
import { approve, complete, newChannel, newCustomer, newSale, sellAndShip, status } from "./sales-helpers";
import { person, visitor } from "./session-helpers";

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
  await markDemo(db);
  process.env.DATABASE_URL = `${inject("serverUrl")}${await db.value("select current_database()")}`;
  actions = {
    ...(await import("@/lib/actions/stock")),
    ...(await import("@/lib/actions/purchasing")),
    ...(await import("@/lib/actions/sales")),
    ...(await import("@/lib/actions/accounting")),
    ...(await import("@/lib/actions/settings")),
    ...(await import("@/lib/actions/import")),
    ...(await import("@/lib/actions/users")),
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
  updateVariantCodes: ["admin"],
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
  createChannel: ["admin"],
  updateChannel: ["admin"],
  createSupplier: ["admin"],
  updateSupplier: ["admin"],
  importProducts: ["admin"],
  importCounts: ["admin", "warehouse"],
  // Demoda kullanıcı açılmaz; gerçek kurulumdaki izinler aşağıda ve sign-in.test.ts içinde.
  createUser: [],
  updateUser: [],
  resetPassword: [],
  setUserActive: [],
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

describe("birden çok rolü olan kişi", () => {
  const every = [
    "products.edit", "stock.adjust", "purchasing.view", "purchasing.edit", "purchasing.receive", "orders.edit", "orders.ship",
    "returns.create", "waitlist.view", "waitlist.edit", "accounting.view", "accounting.edit", "cost.view", "settings.edit", "users.edit",
  ] as const satisfies Permission[];

  test("rollerinin izinlerini toplar, fazlasını almaz", () => {
    for (let mask = 1; mask < 2 ** roles.length; mask++) {
      const held = roles.filter((_, bit) => mask & (1 << bit));
      for (const permission of every) {
        const expected = held.some((one) => can(person(one), permission));
        expect(can(person(...held), permission), `${held}: ${permission}`).toBe(expected);
        // Kayda yazılan rol, izni gerçekten veren ve kişide olan bir roldür.
        const recorded = roleFor(person(...held), permission);
        if (recorded) expect(held.includes(recorded) && can(person(recorded), permission)).toBe(true);
      }
    }
    expect(can(person("sales", "warehouse"), "cost.view")).toBe(false);
    expect(can(person("sales", "warehouse"), "purchasing.view")).toBe(true);
    expect(can(person("sales"), "purchasing.view")).toBe(false);
    expect(roleFor(person("admin", "accounting"), "accounting.edit")).toBe("accounting");
  });

  test("bekleyen listesi yalnızca demoda, kullanıcılar yalnızca gerçek kurulumda vardır", () => {
    expect(can(person(...roles), "waitlist.view")).toBe(false);
    expect(can(person(...roles), "waitlist.edit")).toBe(false);
    expect(can(visitor("sales"), "waitlist.edit")).toBe(true);
    expect(can(visitor("admin"), "users.edit")).toBe(false);
    expect(can(person("admin"), "users.edit")).toBe(true);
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

  test("açılışı yalnızca yönetici geri alır, çünkü maliyeti o yazar", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 5, 11000);
    const opening = await db.value<number>("select id from stock_movements where variant_id = $1", [id]);
    role = "warehouse";
    expect(await actions.reverseMovement(null, form({ id: opening }))).toEqual({ ok: false, message: "Açılış stokunu yalnızca yönetici geri alabilir." });
    expect((await stock(db, id)).on_hand).toBe(5);
    role = "admin";
    expect(await actions.reverseMovement(null, form({ id: opening }))).toMatchObject({ ok: true });
    expect(await actions.recordOpening(null, form({ variant_id: id, quantity: 5, unit_cost: "1.100" }))).toMatchObject({ ok: true });
    expect(await stock(db, id)).toMatchObject({ on_hand: 5, average_cost: "1100.00" });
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

  test("yarım numara ikiye bölünmez, bitişik yazılan numaralar bölünür", async () => {
    role = "admin";
    for (const [name, written, sizes] of [
      ["Yarım numara", "41, 42, 42,5, 43", ["41", "42", "42,5", "43"]],
      ["Bitişik yarım", "41,42,42,5,43", ["41", "42", "42,5", "43"]],
      ["Bitişik çocuk", "3,4,5", ["3", "4", "5"]],
      ["Bitişik tam", "44,45,46", ["44", "45", "46"]],
      ["Noktalı virgül", "S; M;42,5", ["S", "M", "42,5"]],
      ["Yarım eldiven", "8; 8,5; 9; 9,5", ["8", "8,5", "9", "9,5"]],
      ["Tek yarım", "8,5;", ["8,5"]],
      ["Yarım ve ülke", "8,5 US; 9 US", ["8,5 US", "9 US"]],
      ["Karışık ayırıcı", "S,M;L", ["S", "M", "L"]],
      ["Uzun çocuk", "1, 2, 3, 4, 5, 6", ["1", "2", "3", "4", "5", "6"]],
      ["Noktalı yarım", "8.5, 9", ["8.5", "9"]],
      ["Tekrarlı", "S, s, M, 42.5, 42,5", ["S", "M", "42.5"]],
      ["Ölçülü matara", "0,5 L; 0,75 L; 1 L", ["0,5 L", "0,75 L", "1 L"]],
      ["Ölçülü ağırlık", "1,25 kg; 2,5 kg; 5 kg", ["1,25 kg", "2,5 kg", "5 kg"]],
      ["Ölçülü bandaj", "2,5 cm; 3,8 cm;26,7cm", ["2,5 cm", "3,8 cm", "26,7cm"]],
      ["Noktalı ölçü", "0.75 L, 1 L", ["0.75 L", "1 L"]],
      ["Yaş aralığı", "3-4,5-6,7-8", ["3-4", "5-6", "7-8"]],
      ["Yaş aralığı yazılı", "3-4,5-6 yaş", ["3-4", "5-6 yaş"]],
      ["Yaş aralığı bölülü", "3/4,5/6,7/8", ["3/4", "5/6", "7/8"]],
      ["Noktalı dizi", "4,4.5,5,5.5", ["4", "4.5", "5", "5.5"]],
      ["Noktalı dizi iki", "4.5,5,5.5,6", ["4.5", "5", "5.5", "6"]],
      ["İki ülke", "42,5 / 8,5; 43 / 9", ["42,5 / 8,5", "43 / 9"]],
      ["İki ülke parantezli", "42,5 (UK 8,5); 43 (UK 9)", ["42,5 (UK 8,5)", "43 (UK 9)"]],
      ["Yarımlı aralık", "8,5-9,5; 10-11", ["8,5-9,5", "10-11"]],
      ["Ayrık ve boşluklu", "40; 41, 42", ["40", "41", "42"]],
      ["Buçuksuz küsurat", "42.7; 43.3; 44", ["42.7", "43.3", "44"]],
      ["Plaka", "1.25; 2.5; 5; 10", ["1.25", "2.5", "5", "10"]],
      ["Büyükten küçüğe", "46,45,44,43", ["46", "45", "44", "43"]],
      ["Kemer", "85-130,90-105", ["85-130", "90-105"]],
      ["Harfli bitişik", "10,11,12,2XL", ["10", "11", "12", "2XL"]],
      ["Sonda nokta", "40, 41, 42.", ["40", "41", "42"]],
      ["Birimli tek", "1 L; 2 L", ["1 L", "2 L"]],
      ["Kesirli", "42 1/2, 43 1/3", ["42 1/2", "43 1/3"]],
    ] as const) {
      expect(await actions.createProduct(null, form({ ...product, name, colors: "Siyah", sizes: written }))).toMatchObject({ ok: true });
      expect((await db.rows("select size from product_variants v join products p on p.id = v.product_id where p.name = $1 order by v.id", [name])).map((row) => row.size), written).toEqual(sizes);
    }
  });

  test("iki türlü okunabilen numara tahmin edilmez, ne yazılacağı söylenir", async () => {
    role = "admin";
    const before = await db.value("select count(*)::int from products");
    for (const sizes of ["8,5", "8, 8,5, 9", "8,8,5,9", "4,5", "4, 4,5, 5", "3,4,5, 5,5, 6", "7,5; 8, 8,5",
      "3,4,5,5,6", "4,5,6,5,7", "4,5,6,5", "2,3,4,5,5,6", "8,5-9,5, 10-11", "8.5, 9, 9,5", "8, 8,5."]) {
      expect(await actions.createProduct(null, form({ ...product, name: "Belirsiz numara", sizes })), sizes)
        .toMatchObject({ ok: false, message: expect.stringMatching(/\d,5.*noktalı virgülle ayırın/i) });
    }
    for (const sizes of ["0,75 L, 1 L", "1 kg, 1,25 kg", "26,7 cm, 27,3 cm", "41,42 cm; 43 cm",
      "1,25; 2,5; 5; 10", "0,5; 0,75; 1", "40; 40,6; 41,3; 42", "42,7 EU; 43,3 EU", '7,25"; 7,5"; 8"', "40;41,42", "3,4,5;6",
      "40, 40,6, 41,3, 42", "42,7 EU, 43,3 EU", "1,25, 5, 10", "0,75, 1"]) {
      expect(await actions.createProduct(null, form({ ...product, name: "Belirsiz numara", sizes })), sizes)
        .toMatchObject({ ok: false, message: expect.stringMatching(/tek beden mi.*küsuratı noktayla/) });
    }
    expect(await db.value("select count(*)::int from products")).toBe(before);
  });

  test("boşlukla ya da alt alta yazılan bedenler tek beden diye açılmaz", async () => {
    role = "admin";
    for (const sizes of ["40 41 42", "40\n41\n42", "S M L XL", "40 41 42 43 44 45", "38, 39 40",
      "40\n40,5\n41\n41,5", "40 40.5 41", "39-42 43-46", "S/M L/XL"]) {
      expect(await actions.createProduct(null, form({ ...product, name: "Boşluklu", sizes })), sizes)
        .toMatchObject({ ok: false, message: expect.stringMatching(/Bedenleri ayırarak yazın/) });
    }
  });

  test("kodun önüne konan tek tırnak formda da silinir", async () => {
    role = "admin";
    const id = Number((await actions.createProduct(null, form({ ...product, name: "Tırnaklı", colors: "Siyah", sizes: "M" })) as { href: string }).href.split("/").pop());
    expect(await actions.addVariant(null, form({ product_id: id, color: "Siyah", size: "L", reorder_level: 1, barcode: "'8690000000912", sku: "'1905" }))).toMatchObject({ ok: true });
    expect(await db.rows("select barcode, sku from product_variants where product_id = $1 and size = 'L'", [id])).toEqual([{ barcode: "8690000000912", sku: "1905" }]);
    // Mağazanın kendi noktalı kodu elle yazılabilir.
    expect(await actions.addVariant(null, form({ product_id: id, color: "Siyah", size: "XL", reorder_level: 1, barcode: "10.200.308" }))).toMatchObject({ ok: true });
  });

  test("yalnızca yazılışı farklı ikinci ürün ya da varyant formdan açılamaz", async () => {
    role = "admin";
    const id = Number((await actions.createProduct(null, form({ ...product, name: "Kırmızı atkı", colors: "Kırmızı, KIRMIZI", sizes: "42,5; 43" })) as { href: string }).href.split("/").pop());
    expect(await db.value("select count(*)::int from product_variants where product_id = $1", [id])).toBe(2);
    const twin = { ok: false, message: "Bu adda bir ürün zaten var." };
    for (const name of ["Kırmızı atkı", "KIRMIZI ATKI"]) expect(await actions.createProduct(null, form({ ...product, name }))).toEqual(twin);
    const other = Number((await actions.createProduct(null, form({ ...product, name: "Mavi atkı" })) as { href: string }).href.split("/").pop());
    expect(await actions.updateProduct(null, form({ ...product, id: other, name: "kırmızı Atkı" }))).toEqual(twin);
    // Kendi adının yazılışını düzeltmek serbesttir.
    expect(await actions.updateProduct(null, form({ ...product, id, name: "Kırmızı Atkı" }))).toMatchObject({ ok: true });
    for (const [color, size] of [["Kırmızı", "43"], ["KIRMIZI", "43"], ["Kırmızı", "42.5"]]) {
      expect(await actions.addVariant(null, form({ product_id: id, color, size, reorder_level: 1 }))).toEqual({ ok: false, message: "Bu renk ve beden bu üründe zaten var." });
    }
  });

  test("KDV 0,10 yazılırsa binde bir sayılmaz, ne yazılacağı söylenir", async () => {
    role = "admin";
    const message = "KDV oranı 0,10 okundu. Yüzde 10 için 10 yazın.";
    expect(await actions.createProduct(null, form({ ...product, name: "Yanlış KDV", vat_rate: "0,10" }))).toEqual({ ok: false, message });
    const id = await db.value<number>("select id from products where name = 'Kaleci eldiveni'");
    expect(await actions.updateProduct(null, form({ ...product, id, vat_rate: "0,10" }))).toEqual({ ok: false, message });
    expect(await actions.updateProduct(null, form({ ...product, id, vat_rate: "0" }))).toMatchObject({ ok: true });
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

  test("barkod ve stok kodu yazılır, başka üründekiyle aynı olamaz, boş bırakılınca silinir", async () => {
    role = "admin";
    const [first, second] = [await newVariant(db), await newVariant(db)];
    const codes = (id: number) => db.rows("select barcode, sku from product_variants where id = $1", [id]);
    expect(await actions.updateVariantCodes(null, form({ variant_id: first, barcode: " 869 0000 000011 ", sku: "KRM-42" }))).toMatchObject({ ok: true });
    expect(await codes(first)).toEqual([{ barcode: "8690000000011", sku: "KRM-42" }]);
    expect(await actions.updateVariantCodes(null, form({ variant_id: second, barcode: "8690000000011", sku: "" })))
      .toEqual({ ok: false, message: "Bu barkod başka bir üründe kayıtlı." });
    expect(await actions.updateVariantCodes(null, form({ variant_id: second, barcode: "", sku: "KRM-42" })))
      .toEqual({ ok: false, message: "Bu stok kodu başka bir üründe kayıtlı." });
    expect(await actions.updateVariantCodes(null, form({ variant_id: second, barcode: "8,69E+12", sku: "" })))
      .toMatchObject({ ok: false, message: expect.stringMatching(/Barkod bozulmuş/) });
    // İki varyantın da kodu boş olabilir.
    for (const id of [first, second]) {
      expect(await actions.updateVariantCodes(null, form({ variant_id: id, barcode: "", sku: " " }))).toMatchObject({ ok: true });
    }
    expect(await codes(first)).toEqual([{ barcode: null, sku: null }]);
  });

  test("yalnızca harf büyüklüğü farklı iki kod olamaz, sayımda karışır", async () => {
    role = "admin";
    const [first, second] = [await newVariant(db), await newVariant(db)];
    expect(await actions.updateVariantCodes(null, form({ variant_id: first, barcode: "AB-100", sku: "AT-1" }))).toMatchObject({ ok: true });
    expect(await actions.updateVariantCodes(null, form({ variant_id: second, barcode: "", sku: "at-1" }))).toEqual({ ok: false, message: "Bu stok kodu başka bir üründe kayıtlı." });
    expect(await actions.updateVariantCodes(null, form({ variant_id: second, barcode: "ab-100", sku: "" }))).toEqual({ ok: false, message: "Bu barkod başka bir üründe kayıtlı." });
  });

  test("demoda örnek dosyanın kodları elle yazılamaz, sonraki ziyaretçinin dosyası bozulur", async () => {
    role = "admin";
    const id = await newVariant(db);
    const message = "Bu kod demodaki örnek dosyaya ayrılmış. Başka bir kod yazın.";
    expect(await actions.updateVariantCodes(null, form({ variant_id: id, barcode: "2910000000014", sku: "" }))).toEqual({ ok: false, message });
    for (const sku of ["ke-mav-8", "ti-syh-m", "tı-syh-m", "KE-MAV-8"]) {
      expect(await actions.updateVariantCodes(null, form({ variant_id: id, barcode: "", sku })), sku).toEqual({ ok: false, message });
    }
    expect(await actions.addVariant(null, form({
      product_id: await db.value<number>("select product_id from product_variants where id = $1", [id]),
      color: "Mor", size: "44", reorder_level: 1, barcode: "2910000000014", sku: "",
    }))).toEqual({ ok: false, message });
    // Örnek dosyadan gelen ürünün penceresi değiştirilmeden kaydedilirse sorun çıkmaz.
    await db.rows("update product_variants set barcode = '2910000000014', sku = 'KE-MAV-8' where id = $1", [id]);
    expect(await actions.updateVariantCodes(null, form({ variant_id: id, barcode: "2910000000014", sku: "KE-MAV-8" }))).toMatchObject({ ok: true });
    // Yalnızca stok kodu değişiyorsa barkodun ayrılmış olması engel değildir; başka ayrılmış koda geçilemez.
    expect(await actions.updateVariantCodes(null, form({ variant_id: id, barcode: "2910000000014", sku: "KE-MAV-9" }))).toEqual({ ok: false, message });
    expect(await actions.updateVariantCodes(null, form({ variant_id: id, barcode: "2910000000014", sku: "BENIM-KODUM" }))).toMatchObject({ ok: true });
    expect(await actions.updateVariantCodes(null, form({ variant_id: id, barcode: "2910000000014", sku: "" }))).toMatchObject({ ok: true });

    // Kodu taşıyan ürünün adı da değişmez, yoksa örnek dosya onu başka ürün sanır. Yazılışı, fiyatı, kategorisi değişebilir.
    const [owner] = await db.rows<{ id: number; name: string }>("select p.id, p.name from products p join product_variants v on v.product_id = p.id where v.id = $1", [id]);
    expect(await actions.updateProduct(null, form({ ...product, id: owner.id, name: "Eldiven" })))
      .toEqual({ ok: false, message: "Bu ürün demodaki örnek dosyada geçiyor, adı değişmez. Fiyatını ve kategorisini değiştirebilirsiniz." });
    expect(await actions.updateProduct(null, form({ ...product, id: owner.id, name: owner.name.toLocaleUpperCase("tr"), price: "999" }))).toMatchObject({ ok: true });
    await db.rows("update product_variants set barcode = null, sku = null where id = $1", [id]);
    expect(await actions.updateProduct(null, form({ ...product, id: owner.id, name: owner.name }))).toMatchObject({ ok: true });
  });

  const channel = {
    name: "Pazaryeri C", kind: "marketplace", commission_rate: "21,5", withholding_rate: "1", shipping_fee: "1.084,50", service_vat_rate: "20",
  };

  test("yönetici kanal ekler, oranını değiştirir; eski sipariş eski oranla kalır", async () => {
    role = "admin";
    expect(await actions.createChannel(null, form(channel))).toMatchObject({ ok: true });
    const [row] = await db.rows("select id, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate from channels where name = 'Pazaryeri C'");
    expect(row).toMatchObject({ is_marketplace: true, commission_rate: "21.50", withholding_rate: "1.00", shipping_fee: "1084.50", service_vat_rate: "20.00" });
    const order = await newSale(db, row.id as number, [[await newVariant(db), 1]]);
    expect(await actions.updateChannel(null, form({ ...channel, id: row.id as number, commission_rate: "25", shipping_fee: "0" }))).toMatchObject({ ok: true });
    expect(await db.value("select commission_rate from channels where id = $1", [row.id])).toBe("25.00");
    expect(await db.value("select commission_rate from sales_order_lines where sales_order_id = $1", [order])).toBe("21.50");
    expect(await actions.createChannel(null, form(channel))).toEqual({ ok: false, message: "Bu kayıt zaten var." });
    expect(await actions.updateChannel(null, form({ ...channel, name: "Yok", id: 999_999 }))).toEqual({ ok: false, message: "Kanal bulunamadı." });
  });

  test("hatalı oran ve bedel anlaşılır metinle reddedilir", async () => {
    role = "admin";
    for (const [bad, message] of [
      [{ commission_rate: "101" }, /Komisyon oranı 0 ile 100/], [{ commission_rate: "-1" }, /Komisyon oranı 0 ile 100/],
      [{ commission_rate: "" }, /Komisyon oranı geçerli/], [{ shipping_fee: "-5" }, /Kargo bedeli 0 ile/],
      [{ shipping_fee: "1.000.000" }, /Kargo bedeli 0 ile/], [{ kind: "başka" }, /Kanal türü seçin/],
      [{ kind: "own" }, /Kendi sitenizde stopaj 0/], [{ name: "  " }, /Kanal adı boş/],
    ] as const) {
      expect(await actions.createChannel(null, form({ ...channel, name: "Hatalı kanal", ...bad }))).toMatchObject({ ok: false, message: expect.stringMatching(message) });
    }
    expect(await db.value("select count(*)::int from channels where name = 'Hatalı kanal'")).toBe(0);
  });

  test("yönetici tedarikçi ekler ve adını değiştirir", async () => {
    role = "admin";
    expect(await actions.createSupplier(null, form({ name: "Yeni tedarikçi" }))).toMatchObject({ ok: true });
    const id = await db.value<number>("select id from suppliers where name = 'Yeni tedarikçi'");
    expect(await actions.updateSupplier(null, form({ id, name: "Yeni ad" }))).toMatchObject({ ok: true });
    expect(await db.value("select name from suppliers where id = $1", [id])).toBe("Yeni ad");
    expect(await actions.updateSupplier(null, form({ id: 999_999, name: "Yok" }))).toEqual({ ok: false, message: "Tedarikçi bulunamadı." });
  });

  test("satış rolü satılan fiyatı yazar, kesintiyi değiştiremez", async () => {
    role = "sales";
    const channelId = await newChannel(db);
    const id = await newVariant(db);
    const order = { channel_id: channelId, customer_name: "Elif K.", customer_city: "İzmir", variant_id: id, quantity: 1 };
    const created = await actions.createOrder(null, form({ ...order, unit_price: "1.980,50", commission_rate: "", shipping_fee: " " }));
    expect(created).toMatchObject({ ok: true });
    expect(await db.rows("select unit_price, commission_rate from sales_order_lines where sales_order_id = $1", [Number(created.href!.split("/").pop())]))
      .toEqual([{ unit_price: "1980.50", commission_rate: "18.00" }]);
    for (const field of ["commission_rate", "shipping_fee"]) {
      expect(await actions.createOrder(null, form({ ...order, [field]: "0" }))).toEqual({ ok: false, message: "Kesintiyi yalnızca yönetici değiştirebilir." });
    }
    expect(await actions.createOrder(null, form({ ...order, unit_price: "0" }))).toEqual({ ok: false, message: "Satış fiyatı 0,01 ile 999.999,99 TL arasında olmalı." });
  });

  test("yönetici siparişe özel komisyon ve kargo yazar", async () => {
    role = "admin";
    const channelId = await newChannel(db);
    const created = await actions.createOrder(null, form({
      channel_id: channelId, customer_name: "Elif K.", customer_city: "İzmir", variant_id: await newVariant(db), quantity: 1,
      commission_rate: "12,5", shipping_fee: "0",
    }));
    const order = Number(created.href!.split("/").pop());
    expect(await db.rows(
      `select l.unit_price, l.commission_rate, o.shipping_fee from sales_orders o
         join sales_order_lines l on l.sales_order_id = o.id where o.id = $1`, [order],
    )).toEqual([{ unit_price: "2200.00", commission_rate: "12.50", shipping_fee: "0.00" }]);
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
