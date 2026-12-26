import { describe, expect, test } from "vitest";
import { entryLines, newVariant, openStock, stock, testDb } from "./helpers";

const db = testDb();

async function newOrder(lines: { variant_id: number; quantity: number; unit_cost: number }[]) {
  const supplier = await db.value<number>(
    "insert into suppliers (name) values ($1) returning id",
    [`Tedarikçi ${Math.random()}`],
  );
  return db.value<number>("select create_purchase_order($1, $2, 'admin')", [supplier, JSON.stringify(lines)]);
}

async function receive(orderId: number, items: [variantId: number, quantity: number][]) {
  const lines = await Promise.all(
    items.map(async ([variantId, quantity]) => ({
      line_id: await db.value<number>(
        "select id from purchase_order_lines where purchase_order_id = $1 and variant_id = $2",
        [orderId, variantId],
      ),
      quantity,
    })),
  );
  return db.value<number>("select receive_goods($1, $2, 'warehouse')", [orderId, JSON.stringify(lines)]);
}

const summary = async (orderId: number) =>
  (await db.rows("select status, ordered, received, remaining from purchase_order_summary where id = $1", [orderId]))[0];

describe("mal kabul", () => {
  test("20 sipariş edilip 12 gelirse 8 açık kalır", async () => {
    const id = await newVariant(db);
    const order = await newOrder([{ variant_id: id, quantity: 20, unit_cost: 1000 }]);
    expect(await summary(order)).toEqual({ status: "open", ordered: 20, received: 0, remaining: 20 });
    await receive(order, [[id, 12]]);
    expect(await summary(order)).toEqual({ status: "partial", ordered: 20, received: 12, remaining: 8 });
    expect((await stock(db, id)).on_hand).toBe(12);
    await receive(order, [[id, 8]]);
    expect(await summary(order)).toEqual({ status: "received", ordered: 20, received: 20, remaining: 0 });
  });

  test("açık kalandan fazlası kabul edilmez, hiçbir şey değişmez", async () => {
    const a = await newVariant(db);
    const b = await newVariant(db);
    const order = await newOrder([
      { variant_id: a, quantity: 5, unit_cost: 100 },
      { variant_id: b, quantity: 5, unit_cost: 100 },
    ]);
    await expect(receive(order, [[a, 5], [b, 6]])).rejects.toThrow(/açık kalan/i);
    expect((await stock(db, a)).on_hand).toBe(0);
    expect(await db.value("select count(*)::int from goods_receipts where purchase_order_id = $1", [order])).toBe(0);
  });

  test("aynı anda iki kez kabul edilirse yalnızca biri geçer", async () => {
    const id = await newVariant(db);
    const order = await newOrder([{ variant_id: id, quantity: 10, unit_cost: 100 }]);
    const results = await Promise.allSettled([receive(order, [[id, 10]]), receive(order, [[id, 10]])]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await stock(db, id)).on_hand).toBe(10);
  });

  test("başka siparişin satırı ya da boş liste kabul edilmez", async () => {
    const id = await newVariant(db);
    const mine = await newOrder([{ variant_id: id, quantity: 5, unit_cost: 100 }]);
    const other = await newOrder([{ variant_id: id, quantity: 5, unit_cost: 100 }]);
    const foreignLine = await db.value("select id from purchase_order_lines where purchase_order_id = $1", [other]);
    await expect(
      db.rows("select receive_goods($1, $2, 'admin')", [mine, JSON.stringify([{ line_id: foreignLine, quantity: 1 }])]),
    ).rejects.toThrow();
    await expect(db.rows("select receive_goods($1, '[]', 'admin')", [mine])).rejects.toThrow(/en az/i);
  });

  test("fişi 153 ve 191 borç, 320 alacak yazar; KDV oranı siparişten gelir", async () => {
    const id = await newVariant(db, { vat: 10 });
    const order = await newOrder([{ variant_id: id, quantity: 10, unit_cost: 1000 }]);
    // Ürünün KDV'si sonradan değişse de açık sipariş eski oranla gelir.
    await db.rows("update products set vat_rate = 20 where id = (select product_id from product_variants where id = $1)", [id]);
    const receipt = await receive(order, [[id, 10]]);
    expect(await entryLines(db, "e.goods_receipt_id = $1", [receipt])).toEqual(["153 10000.00", "191 1000.00", "320 -11000.00"]);
  });
});

describe("hareketli ağırlıklı ortalama maliyet", () => {
  test("10 × 1.000 ve 10 × 1.200 sonrası 1.100 olur", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 10, 1000);
    const order = await newOrder([{ variant_id: id, quantity: 10, unit_cost: 1200 }]);
    await receive(order, [[id, 10]]);
    expect((await stock(db, id)).average_cost).toBe("1100.00");
  });

  test("çıkış ortalamayı değiştirmez", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 10, 1000);
    const order = await newOrder([{ variant_id: id, quantity: 10, unit_cost: 1200 }]);
    await receive(order, [[id, 10]]);
    await db.rows("select record_damage($1, 7, null, 'warehouse')", [id]);
    expect((await stock(db, id)).average_cost).toBe("1100.00");
  });

  test("bölünmeyen maliyette kuruş kaybolmaz: raf boşalınca değer sıfırdır", async () => {
    const id = await newVariant(db);
    await openStock(db, id, 2, 10);
    const order = await newOrder([{ variant_id: id, quantity: 1, unit_cost: 10.01 }]);
    await receive(order, [[id, 1]]);
    for (let i = 0; i < 3; i++) await db.rows("select record_damage($1, 1, null, 'warehouse')", [id]);
    expect(await stock(db, id)).toMatchObject({ on_hand: 0, stock_value: "0.00" });
  });
});

describe("satın alma siparişi", () => {
  test("boş, tekrarlı ya da sıfır maliyetli satır reddedilir", async () => {
    const id = await newVariant(db);
    await expect(newOrder([])).rejects.toThrow(/en az/i);
    await expect(newOrder([{ variant_id: id, quantity: 1, unit_cost: 0 }])).rejects.toThrow();
    await expect(
      newOrder([
        { variant_id: id, quantity: 1, unit_cost: 5 },
        { variant_id: id, quantity: 2, unit_cost: 5 },
      ]),
    ).rejects.toThrow(/bir kez/i);
  });
});
