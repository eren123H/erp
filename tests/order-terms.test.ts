import { beforeAll, describe, expect, test } from "vitest";
import { newVariant, openStock, testDb } from "./helpers";
import { approve, complete, giveBack, newChannel, newCustomer, profit, ship } from "./sales-helpers";

// Kural 11 ve 17: sipariş kendi fiyatı ya da kesintisiyle gelirse o, gelmezse üründen ve
// kanaldan okunur; her durumda satış anında siparişe kopyalanır.
const db = testDb();
let channel: number;
let customer: number;
let krampon: number;

type Line = { variant_id: number; quantity: number; unit_price?: string; commission_rate?: string };
const order = (lines: Line[], shippingFee: string | null = null, channelId = channel) =>
  db.value<number>("select create_sales_order($1, $2, $3, 'sales', now(), $4)", [channelId, customer, JSON.stringify(lines), shippingFee]);
const line = async (id: number) =>
  (await db.rows("select unit_price, vat_rate, commission_rate, withholding_rate from sales_order_lines where sales_order_id = $1", [id]))[0];
const send = async (id: number) => {
  await approve(db, id);
  await ship(db, id);
};
const bank = async (id: number) =>
  (await db.rows("select gross, commission, shipping, withholding, payable from sales_order_bank where sales_order_id = $1", [id]))[0];

beforeAll(async () => {
  channel = await newChannel(db);
  customer = await newCustomer(db);
  krampon = await newVariant(db, { price: 2200, vat: 10 });
  await openStock(db, krampon, 50, 1100);
});

describe("sipariş kendi bilgisiyle gelirse", () => {
  test("bilgi verilmezse her şey üründen ve kanaldan okunur", async () => {
    const id = await order([{ variant_id: krampon, quantity: 1 }]);
    expect(await line(id)).toEqual({ unit_price: "2200.00", vat_rate: "10.00", commission_rate: "18.00", withholding_rate: "1.00" });
    await send(id);
    expect(await profit(db, id)).toMatchObject({ profit: "490.00" });
    expect(await bank(id)).toMatchObject({ payable: "1688.00" });
    await complete(db, id);
    await giveBack(db, id, krampon, 1);
    expect(await profit(db, id)).toMatchObject({ profit: "-160.00" });
  });

  test("aynı bilgi siparişle gelince sonuç bölüm 6'dakiyle aynıdır", async () => {
    const other = await newChannel(db, { commission: 5, shipping: 10 });
    const id = await order([{ variant_id: krampon, quantity: 1, unit_price: "2200.00", commission_rate: "18" }], "96.00", other);
    await send(id);
    expect(await profit(db, id)).toMatchObject({ profit: "490.00" });
    expect(await bank(id)).toMatchObject({ payable: "1688.00" });
  });

  test("indirimli satışın kârı ve bankaya geleni indirimli fiyattan hesaplanır", async () => {
    // 1.980 TL brüt: net 1.800, KDV 180. Komisyon %18 = 356,40 (net 297). Kargo 96 (net 80). Stopaj 18.
    const id = await order([{ variant_id: krampon, quantity: 1, unit_price: "1980.00" }]);
    await send(id);
    expect(await profit(db, id)).toEqual({
      net_sales: "1800.00", product_cost: "1100.00", commission: "297.00", shipping: "80.00", profit: "323.00",
    });
    expect(await bank(id)).toEqual({
      gross: "1980.00", commission: "356.40", shipping: "96.00", withholding: "18.00", payable: "1509.60",
    });
    expect(await db.value("select price from products p join product_variants v on v.product_id = p.id where v.id = $1", [krampon])).toBe("2200.00");
  });

  test("siparişe özel komisyon ve kargo yalnızca o siparişi etkiler", async () => {
    const id = await order([{ variant_id: krampon, quantity: 1, commission_rate: "12.5" }], "60");
    expect(await line(id)).toMatchObject({ commission_rate: "12.50", withholding_rate: "1.00" });
    await send(id);
    expect(await bank(id)).toEqual({ gross: "2200.00", commission: "275.00", shipping: "60.00", withholding: "20.00", payable: "1845.00" });
    expect(await db.value("select commission_rate from channels where id = $1", [channel])).toBe("18.00");
    expect(await line(await order([{ variant_id: krampon, quantity: 1 }]))).toMatchObject({ commission_rate: "18.00" });
  });

  test("sıfır komisyon ve sıfır kargo da bir bilgidir, kanaldakine dönülmez", async () => {
    const id = await order([{ variant_id: krampon, quantity: 1, commission_rate: "0" }], "0");
    await send(id);
    expect(await bank(id)).toMatchObject({ commission: "0.00", shipping: "0.00", payable: "2180.00" });
  });

  test("satırlar farklı fiyat ve komisyon taşıyabilir", async () => {
    const top = await newVariant(db, { price: 600, vat: 20 });
    const id = await order([
      { variant_id: krampon, quantity: 1, unit_price: "2000.00", commission_rate: "20" },
      { variant_id: top, quantity: 2, unit_price: "540.00" },
    ]);
    expect(await db.rows("select unit_price, vat_rate, commission_rate from sales_order_lines where sales_order_id = $1 order by id", [id])).toEqual([
      { unit_price: "2000.00", vat_rate: "10.00", commission_rate: "20.00" },
      { unit_price: "540.00", vat_rate: "20.00", commission_rate: "18.00" },
    ]);
  });

  test("oran sonradan değişince eski sipariş değişmez", async () => {
    const own = await newChannel(db, { commission: 10 });
    const id = await order([{ variant_id: krampon, quantity: 1 }], null, own);
    await db.rows("update channels set commission_rate = 30, shipping_fee = 200, withholding_rate = 5 where id = $1", [own]);
    await send(id);
    expect(await bank(id)).toEqual({ gross: "2200.00", commission: "220.00", shipping: "96.00", withholding: "20.00", payable: "1864.00" });
  });

  test("oranlar tam o sırada değişirse sipariş eskiyle yeniyi karıştırmaz", async () => {
    const own = await newChannel(db);
    const editor = await db.pool.connect();
    try {
      await editor.query("begin");
      await editor.query("update channels set name = 'Yeni ad', commission_rate = 30, shipping_fee = 200 where id = $1", [own]);
      const pending = order([{ variant_id: krampon, quantity: 1 }], null, own);
      await new Promise((resolve) => setTimeout(resolve, 300)); // sipariş, kanalın kilidinde bekler
      await editor.query("commit");
      const id = await pending;
      expect(await db.rows("select o.shipping_fee, l.commission_rate from sales_orders o join sales_order_lines l on l.sales_order_id = o.id where o.id = $1", [id]))
        .toEqual([{ shipping_fee: "96.00", commission_rate: "18.00" }]);
    } finally {
      editor.release();
    }
  });

  test("anlamsız bilgi reddedilir, yarım sipariş kalmaz", async () => {
    const before = await db.value("select count(*)::int from sales_orders");
    for (const [bad, fee] of [
      [{ unit_price: "0" }, null], [{ unit_price: "-5" }, null], [{ unit_price: "1000000" }, null], [{ unit_price: "0.004" }, null],
      [{ commission_rate: "100.01" }, null], [{ commission_rate: "-1" }, null], [{ unit_price: "NaN" }, null], [{ commission_rate: "NaN" }, null],
      [{}, "-1"], [{}, "1000000"], [{}, "NaN"],
    ] as const) {
      await expect(order([{ variant_id: krampon, quantity: 1, ...bad }], fee), JSON.stringify([bad, fee])).rejects.toThrow(/olmalı/);
    }
    expect(await db.value("select count(*)::int from sales_orders")).toBe(before);
  });
});

describe("kanal kuralları", () => {
  test("kendi sitede stopaj olmaz", async () => {
    await expect(newChannel(db, { marketplace: false, withholding: 1 })).rejects.toThrow(/own_site_no_withholding/);
  });

  test("hiç kesintisi olmayan kanaldan sipariş kargolanır", async () => {
    const free = await newChannel(db, { marketplace: false, commission: 0, withholding: 0, shipping: 0 });
    const id = await order([{ variant_id: krampon, quantity: 1 }], null, free);
    await send(id);
    expect(await profit(db, id)).toMatchObject({ commission: "0.00", shipping: "0.00", profit: "900.00" });
  });
});

describe("kendi sitesi olmayan satıcı", () => {
  const other = testDb();
  test("bekleyen siparişe dönerken neyin eksik olduğu söylenir", async () => {
    await newChannel(other);
    const variant = await newVariant(other);
    const entry = await other.value("select add_waitlist_entry($1, $2, 1)", [variant, await newCustomer(other)]);
    await openStock(other, variant, 1);
    await expect(other.rows("select convert_waitlist_entry($1, 'sales')", [entry])).rejects.toThrow(/kendi siteniz için bir satış kanalı/i);
  });
});
