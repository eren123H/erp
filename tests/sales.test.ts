import { beforeAll, describe, expect, test } from "vitest";
import { entryLines, markDemo, newVariant, openStock, stock, testDb } from "./helpers";
import { approve, cancel, complete, giveBack, newChannel, newCustomer, newSale, profit, sellAndShip, ship, status } from "./sales-helpers";

const db = testDb();

describe("örnek sipariş (TASARIM.md bölüm 6)", () => {
  test("kâr 490 TL, bankaya gelecek 1.688 TL, iade sonrası −160 TL", async () => {
    const channel = await newChannel(db);
    const krampon = await newVariant(db, { price: 2200, vat: 10 });
    await openStock(db, krampon, 6, 1100);
    const id = await sellAndShip(db, channel, [[krampon, 1]]);

    expect(await profit(db, id)).toEqual({
      net_sales: "2000.00", product_cost: "1100.00", commission: "330.00", shipping: "80.00", profit: "490.00",
    });
    expect((await stock(db, krampon)).on_hand).toBe(5);
    const [amounts] = await db.rows("select gross, net, vat, commission, withholding, shipping_fee, payable from sales_order_amounts where sales_order_id = $1", [id]);
    expect(amounts).toEqual({
      gross: "2200.00", net: "2000.00", vat: "200.00", commission: "396.00", withholding: "20.00", shipping_fee: "96.00", payable: "1688.00",
    });

    await giveBack(db, id, krampon, 1);
    expect(await profit(db, id)).toEqual({
      net_sales: "0.00", product_cost: "0.00", commission: "0.00", shipping: "160.00", profit: "-160.00",
    });
    expect(await status(db, id)).toBe("returned");
    expect((await stock(db, krampon)).on_hand).toBe(6);
  });
});

describe("sipariş yolu", () => {
  test("onay ürünü ayırır, stok kargoda düşer", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 6);
    const order = await newSale(db, channel, [[id, 1]]);
    expect(await stock(db, id)).toMatchObject({ on_hand: 6, reserved: 0, available: 6 });
    await approve(db, order);
    expect(await stock(db, id)).toMatchObject({ on_hand: 6, reserved: 1, available: 5 });
    await ship(db, order);
    expect(await stock(db, id)).toMatchObject({ on_hand: 5, reserved: 0, available: 5 });
    await complete(db, order);
    expect(await status(db, order)).toBe("completed");
  });

  test("satılabilir adet yetmiyorsa onay reddedilir", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 2);
    await approve(db, await newSale(db, channel, [[id, 2]]));
    const late = await newSale(db, channel, [[id, 1]]);
    await expect(approve(db, late)).rejects.toThrow(/Satılabilir adet yetmiyor/);
    expect(await status(db, late)).toBe("new");
  });

  test("son ürüne iki kanaldan aynı anda gelen siparişlerden yalnızca biri onaylanır", async () => {
    const a = await newChannel(db);
    const b = await newChannel(db);
    for (let round = 0; round < 5; round++) {
      const id = await newVariant(db);
      await openStock(db, id, 1);
      const orders = [await newSale(db, a, [[id, 1]]), await newSale(db, b, [[id, 1]])];
      const results = await Promise.allSettled(orders.map((order) => approve(db, order)));
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(await stock(db, id)).toMatchObject({ on_hand: 1, reserved: 1, available: 0 });
    }
  });

  test("aynı sipariş aynı anda iki kez kargolanamaz", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await newSale(db, channel, [[id, 1]]);
    await approve(db, order);
    const results = await Promise.allSettled([ship(db, order), ship(db, order), ship(db, order)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await stock(db, id)).on_hand).toBe(4);
  });

  test("ters sırada ürün içeren siparişler birbirini kilitlemez", async () => {
    const channel = await newChannel(db);
    const a = await newVariant(db);
    const b = await newVariant(db);
    await openStock(db, a, 20);
    await openStock(db, b, 20);
    const orders = await Promise.all(
      Array.from({ length: 8 }, (_, i) => newSale(db, channel, i % 2 ? [[a, 1], [b, 1]] : [[b, 1], [a, 1]])),
    );
    await Promise.all(orders.map((order) => approve(db, order)));
    await Promise.all(orders.map((order) => ship(db, order)));
    expect((await stock(db, a)).on_hand).toBe(12);
  });

  test("adım atlanamaz; iptal kargodan önce olur ve ayrılanı bırakır", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 3);
    const order = await newSale(db, channel, [[id, 1]]);
    await expect(ship(db, order)).rejects.toThrow(/onaylan/i);
    await expect(complete(db, order)).rejects.toThrow(/kargolan/i);
    await approve(db, order);
    await cancel(db, order);
    expect(await stock(db, id)).toMatchObject({ on_hand: 3, reserved: 0 });
    const shipped = await sellAndShip(db, channel, [[id, 1]]);
    await expect(cancel(db, shipped)).rejects.toThrow(/kargo/i);
  });

  test("ayrılan ürün sayımda eksik çıkarsa kargolama tamamen geri döner", async () => {
    const channel = await newChannel(db);
    const a = await newVariant(db);
    const b = await newVariant(db);
    await openStock(db, a, 1);
    await openStock(db, b, 1);
    const order = await newSale(db, channel, [[a, 1], [b, 1]]);
    await approve(db, order);
    await db.rows("select record_count($1, 0, null, 'warehouse')", [b]);
    await expect(ship(db, order)).rejects.toThrow(/Stok yetersiz/);
    expect((await stock(db, a)).on_hand).toBe(1);
    expect(await db.value("select count(*)::int from journal_entries where sales_order_id = $1", [order])).toBe(0);
    expect(await status(db, order)).toBe("approved");
  });

  test("oranlar satış anında kopyalanır; sonradan değişse de sipariş değişmez", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await newSale(db, channel, [[id, 1]]);
    await db.rows("update products set vat_rate = 20, price = 9999 where id = (select product_id from product_variants where id = $1)", [id]);
    await db.rows("update channels set commission_rate = 50, shipping_fee = 500, withholding_rate = 9 where id = $1", [channel]);
    await approve(db, order);
    await ship(db, order);
    expect((await profit(db, order)).profit).toBe("490.00");
  });

  test("aynı siparişte %10 ve %20 KDV birlikte doğru ayrılır", async () => {
    const channel = await newChannel(db);
    const shoe = await newVariant(db, { price: 1100, vat: 10 });
    const ball = await newVariant(db, { price: 600, vat: 20 });
    await openStock(db, shoe, 1, 500);
    await openStock(db, ball, 1, 200);
    const order = await sellAndShip(db, channel, [[shoe, 1], [ball, 1]]);
    const [amounts] = await db.rows("select gross, net, vat from sales_order_amounts where sales_order_id = $1", [order]);
    expect(amounts).toEqual({ gross: "1700.00", net: "1500.00", vat: "200.00" });
  });
});

describe("tutar sınırları", () => {
  test("fiyat bir milyon TL'den az olmalı", async () => {
    await newVariant(db, { price: 999_999.99 });
    await expect(newVariant(db, { price: 1_000_000 })).rejects.toThrow(/price/);
  });

  test("tek siparişin toplamı 100 milyon TL'yi geçemez", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db, { price: 900_000 });
    await newSale(db, channel, [[id, 111]]);
    await expect(newSale(db, channel, [[id, 112]])).rejects.toThrow(/100\.000\.000/);
  });
});

describe("İz: ayrılan adedin geçmişi", () => {
  test("onayda artar, kargoda azalır; başka siparişin ayırdığı da sayılır", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 6);
    await approve(db, await newSale(db, channel, [[id, 2]]));
    const order = await newSale(db, channel, [[id, 1]]);
    await approve(db, order);
    await ship(db, order);
    expect(await db.rows(
      "select event, reserved_before, reserved_after from reservation_history where sales_order_id = $1 order by occurred_at", [order],
    )).toEqual([
      { event: "approved", reserved_before: 2, reserved_after: 3 },
      { event: "shipped", reserved_before: 3, reserved_after: 2 },
    ]);
  });
});

describe("iade", () => {
  test("sağlam ve hasarlı adet birlikte sınırı aşamaz, mesaj toplamı söyler", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await sellAndShip(db, await newChannel(db), [[id, 2]]);
    const line = await db.value("select id from sales_order_lines where sales_order_id = $1", [order]);
    const back = (good: number, damaged: number) => db.rows("select register_return($1, 'size', $2, 'warehouse')", [order,
      JSON.stringify([{ line_id: line, quantity: good, is_damaged: false }, { line_id: line, quantity: damaged, is_damaged: true }])]);
    await expect(back(2, 1)).rejects.toThrow(/iade edilebilecek 2 adet, girilen 3 adet/);
    await expect(back(3, -1)).rejects.toThrow(/eksi olamaz/);
    await back(1, 1);
    expect(await stock(db, id)).toMatchObject({ on_hand: 4 });
  });

  test("satılandan fazlası iade alınamaz", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await sellAndShip(db, channel, [[id, 2]]);
    await giveBack(db, order, id, 1);
    expect(await status(db, order)).toBe("shipped");
    await expect(giveBack(db, order, id, 2)).rejects.toThrow(/iade edilebilecek/i);
    await giveBack(db, order, id, 1);
    expect(await status(db, order)).toBe("returned");
  });

  test("kargolanmamış sipariş iade alınamaz", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await newSale(db, channel, [[id, 1]]);
    await approve(db, order);
    await expect(giveBack(db, order, id, 1)).rejects.toThrow(/kargolan/i);
  });

  test("hasarlı iadede önce iade girişi, sonra hasar çıkışı yazılır", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 5);
    const order = await sellAndShip(db, channel, [[id, 1]]);
    await giveBack(db, order, id, 1, true);
    const moves = await db.rows("select type, quantity from stock_movements where variant_id = $1 order by id", [id]);
    expect(moves.slice(1)).toEqual([
      { type: "shipment", quantity: -1 },
      { type: "return", quantity: 1 },
      { type: "damage", quantity: -1 },
    ]);
    expect((await stock(db, id)).on_hand).toBe(4);
  });

  test("ürün çıktığı maliyetle geri gelir, araya zam girse bile", async () => {
    const channel = await newChannel(db);
    const id = await newVariant(db);
    await openStock(db, id, 1, 1100);
    const order = await sellAndShip(db, channel, [[id, 1]]);
    const supplier = await db.value("insert into suppliers (name) values ('Zamlı tedarikçi') returning id");
    const po = await db.value("select create_purchase_order($1, $2, 'admin')", [supplier, JSON.stringify([{ variant_id: id, quantity: 1, unit_cost: 1500 }])]);
    const line = await db.value("select id from purchase_order_lines where purchase_order_id = $1", [po]);
    await db.rows("select receive_goods($1, $2, 'admin')", [po, JSON.stringify([{ line_id: line, quantity: 1 }])]);
    await giveBack(db, order, id, 1);
    expect(await stock(db, id)).toMatchObject({ on_hand: 2, stock_value: "2600.00" });
  });

  test("parça parça iadede kuruşlar tam kapanır", async () => {
    const channel = await newChannel(db, { commission: 17.35 });
    const id = await newVariant(db, { price: 333.33, vat: 10 });
    await openStock(db, id, 3, 100.01);
    const order = await sellAndShip(db, channel, [[id, 3]]);
    for (let i = 0; i < 3; i++) await giveBack(db, order, id, 1);
    const p = await profit(db, order);
    expect(p).toMatchObject({ net_sales: "0.00", product_cost: "0.00", commission: "0.00", shipping: "320.00" });
    expect((await stock(db, id)).stock_value).toBe("300.03");
  });
});

describe("bekleyen müşteriler", () => {
  const wait = async (variantId: number, quantity = 1, at = "now()") =>
    db.value<number>(`select add_waitlist_entry($1, $2, $3, ${at})`, [variantId, await newCustomer(db), quantity]);

  test("mal kabulde bekleyenler tarih sırasıyla haber verileceklere çıkar", async () => {
    const id = await newVariant(db);
    const third = await wait(id, 1, "now() - interval '1 day'");
    const first = await wait(id, 1, "now() - interval '9 days'");
    const second = await wait(id, 2, "now() - interval '5 days'");
    const ready = () => db.rows("select id, is_covered from waitlist_queue where variant_id = $1 and is_ready order by created_at", [id]);
    expect(await ready()).toEqual([]);

    const supplier = await db.value("insert into suppliers (name) values ('Bekleyen tedarikçisi') returning id");
    const po = await db.value("select create_purchase_order($1, $2, 'admin')", [supplier, JSON.stringify([{ variant_id: id, quantity: 3, unit_cost: 100 }])]);
    const line = await db.value("select id from purchase_order_lines where purchase_order_id = $1", [po]);
    await db.rows("select receive_goods($1, $2, 'warehouse')", [po, JSON.stringify([{ line_id: line, quantity: 3 }])]);

    // 3 adet geldi: 1 + 2 ilk iki kişiye yeter, üçüncüye kalmaz.
    expect(await ready()).toEqual([
      { id: first, is_covered: true },
      { id: second, is_covered: true },
      { id: third, is_covered: false },
    ]);
  });

  test("gelenle karşılanamayan kişi, arkasındakinin sırasını yemez", async () => {
    const id = await newVariant(db);
    const big = await wait(id, 5, "now() - interval '2 days'");
    const small = await wait(id, 1, "now() - interval '1 day'");
    await openStock(db, id, 3);
    expect(await db.rows("select id, is_ready, is_covered from waitlist_queue where variant_id = $1 order by created_at", [id])).toEqual([
      { id: big, is_ready: false, is_covered: false },
      { id: small, is_ready: true, is_covered: true },
    ]);
  });

  test("istediği adet yetmeyen kişi haber verileceklere çıkmaz", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 1);
    const entry = await wait(id, 2);
    expect(await db.value("select is_ready from waitlist_queue where id = $1", [entry])).toBe(false);
    await expect(db.rows("select notify_waitlist_entry($1)", [entry])).rejects.toThrow(/henüz gelmedi/);
  });

  test("son ürün iki bekleyene birden söz verilemez; ikincisi listede kalır", async () => {
    await newChannel(db, { marketplace: false });
    const id = await newVariant(db);
    const entries = [await wait(id), await wait(id)];
    await openStock(db, id, 1);
    const convert = (entry: number) => db.value<number>("select convert_waitlist_entry($1, 'sales')", [entry]);
    const results = await Promise.allSettled(entries.map(convert));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await stock(db, id)).toMatchObject({ on_hand: 1, reserved: 1, available: 0 });
    expect(await db.value("select count(*)::int from waitlist_queue where variant_id = $1", [id])).toBe(1);
    expect(await db.value(
      "select count(*)::int from sales_order_lines where variant_id = $1", [id])).toBe(1);
  });

  test("stokta olan ürün için bekleyen eklenmez", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 3);
    await expect(wait(id, 1)).rejects.toThrow(/stokta/i);
  });

  test("Bekliyor → Haber verildi → Siparişe döndü", async () => {
    await newChannel(db, { marketplace: false, commission: 3, withholding: 0 });
    const id = await newVariant(db);
    const entry = await wait(id);
    await expect(db.rows("select notify_waitlist_entry($1)", [entry])).rejects.toThrow(/henüz gelmedi/);
    await openStock(db, id, 1);
    await db.rows("select notify_waitlist_entry($1)", [entry]);
    const order = await db.value<number>("select convert_waitlist_entry($1, 'sales')", [entry]);
    // Ürün hemen ayrılır, başkası araya girip alamaz.
    expect(await status(db, order)).toBe("approved");
    const [row] = await db.rows("select status, sales_order_id from waitlist_entries where id = $1", [entry]);
    expect(row).toEqual({ status: "ordered", sales_order_id: order });
    await expect(db.rows("select cancel_waitlist_entry($1)", [entry])).rejects.toThrow();
  });
});

describe("pazaryeri örnek siparişi", () => {
  const demo = testDb(); // örnek sipariş yalnızca demoda açılır
  beforeAll(() => markDemo(demo));

  test("yeni durumda, satılabilir ürünle gelir", async () => {
    await newChannel(demo);
    await newCustomer(demo);
    await openStock(demo, await newVariant(demo), 5);
    const id = await demo.value<number>("select create_sample_order()");
    expect(await status(demo, id)).toBe("new");
    await approve(demo, id);
  });
});

test("bütün satışlardan sonra 153 hesabı stok değerine eşittir", async () => {
  const ledger = await db.value("select sum(debit - credit)::text from journal_lines where account_code = '153'");
  expect(ledger).toBe(await db.value("select sum(stock_value)::text from variant_stock"));
  expect((await entryLines(db, "e.kind = 'cost_of_sale'")).length).toBeGreaterThan(0);
});
