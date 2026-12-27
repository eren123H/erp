import { beforeAll, describe, expect, test } from "vitest";
import { markDemo, testDb } from "./helpers";

const db = testDb();
beforeAll(async () => {
  await markDemo(db);
  await db.rows("select reset_demo()");
}, 60_000);

const count = (sql: string) => db.value<number>(`select count(*)::int from ${sql}`);

describe("demo verisi", () => {
  test("her varyantta eldeki adet hareketlerin toplamıdır ve eksi değildir", async () => {
    expect(await count(`variant_stock s where s.on_hand <> coalesce(
      (select sum(quantity) from stock_movements m where m.variant_id = s.variant_id), 0) or s.on_hand < 0`)).toBe(0);
  });

  test("153 hesabı stok değerine, mizanda borç alacağa eşittir", async () => {
    expect(await db.value("select debit_balance from trial_balance where code = '153'")).toBe(
      await db.value("select sum(stock_value) from variant_stock"),
    );
    expect(await db.value("select sum(debit) = sum(credit) from trial_balance")).toBe(true);
  });

  test("1042 numaralı sipariş tasarımdaki örnek sipariştir", async () => {
    const [row] = await db.rows(
      `select c.name as channel, p.net_sales, p.product_cost, p.commission, p.shipping, p.profit, a.payable
         from sales_orders o join channels c on c.id = o.channel_id
         join sales_order_profit p on p.sales_order_id = o.id
         join sales_order_amounts a on a.sales_order_id = o.id where o.id = 1042`);
    expect(row).toEqual({
      channel: "Pazaryeri A", net_sales: "2000.00", product_cost: "1100.00", commission: "330.00",
      shipping: "80.00", profit: "490.00", payable: "1688.00",
    });
    const [move] = await db.rows(
      `select on_hand_before, on_hand_after from movement_history m
         join sales_order_lines l on l.id = m.sales_order_line_id where l.sales_order_id = 1042 and m.type = 'shipment'`);
    expect(move).toEqual({ on_hand_before: 6, on_hand_after: 5 });
  });

  test("ziyaretçinin deneyebileceği her durum hazırdır", async () => {
    expect(await count("sales_orders where status = 'new'")).toBeGreaterThanOrEqual(3);
    expect(await count("sales_orders where status = 'approved'")).toBeGreaterThanOrEqual(1);
    expect(await count("sales_orders where status = 'returned'")).toBeGreaterThanOrEqual(3);
    expect(await count("waitlist_queue where is_ready")).toBeGreaterThanOrEqual(1);
    expect(await count("purchase_order_summary where status = 'open'")).toBeGreaterThanOrEqual(1);
    expect(await count("purchase_order_summary where status = 'partial' and ordered = 20 and remaining = 8")).toBe(1);
    expect(await count("payouts where difference > 0")).toBe(1);
    expect(await count("payout_due where expected > 0")).toBeGreaterThanOrEqual(1);
    // Krampon siyah 44 bitti, 3 kişi bekliyor ve 6 adedi yolda.
    const [row] = await db.rows(
      `select s.on_hand, (select count(*)::int from waitlist_queue w where w.variant_id = s.variant_id) as waiting,
              (select sum(remaining)::int from purchase_order_line_status l where l.variant_id = s.variant_id) as incoming
         from variant_stock s join product_variants v on v.id = s.variant_id join products p on p.id = v.product_id
        where p.name = 'Çim saha kramponu' and v.color = 'Siyah' and v.size = '44'`);
    expect(row).toEqual({ on_hand: 0, waiting: 3, incoming: 6 });
  });

  test("gelecekte tarihli kayıt yoktur", async () => {
    expect(await count("stock_movements where occurred_at > now()")).toBe(0);
    expect(await count("sales_orders where greatest(created_at, approved_at, shipped_at, completed_at) > now()")).toBe(0);
  });

  test("hareketler tarih sırasıyla yazılmıştır", async () => {
    expect(await count(`(select occurred_at < lag(occurred_at) over (partition by variant_id order by id) as wrong
                          from stock_movements) t where wrong`)).toBe(0);
  });

  test("gece sıfırlaması ziyaretçinin yaptıklarını siler, numaralar baştan başlar", async () => {
    const before = await count("sales_orders");
    await db.rows("select create_sample_order()");
    await db.rows("insert into customers (name, city) values ('Ziyaretçi yazısı', 'İzmir')");
    await db.rows("select reset_demo()");
    expect(await count("sales_orders")).toBe(before);
    expect(await count("customers where name = 'Ziyaretçi yazısı'")).toBe(0);
    expect(await db.value("select min(id) from sales_orders")).toBe(1001);
  });

  test("tablo istatistikleri değişse de aynı demo verisi oluşur", async () => {
    const fingerprint = () => db.rows(
      `select count(*)::int as movements, md5(string_agg(variant_id || ':' || quantity || ':' || total_cost, ',' order by id)) as hash
         from stock_movements`);
    const before = await fingerprint();
    await db.rows("analyze");
    await db.rows("select reset_demo()");
    expect(await fingerprint()).toEqual(before);
  });
});

test("her demo varyantının barkodu ve stok kodu vardır", async () => {
  expect(await count("product_variants where barcode is null or sku is null")).toBe(0);
  // 2 ile başlayan EAN-13 mağaza içi kullanıma ayrılmıştır: gerçek bir ürünün barkodu olamaz.
  expect(await count("product_variants where barcode !~ '^2[0-9]{12}$'")).toBe(0);
  expect(await db.value("select barcode from product_variants where id = 1")).toBe("2900000000018");
});

describe("raporlar", () => {
  test("kanal kârlılığı sipariş kârlarının toplamıdır", async () => {
    expect(await db.value("select sum(profit) from report_channel_profit")).toBe(
      await db.value("select sum(profit) from sales_order_profit"),
    );
    expect(await count("report_channel_profit")).toBe(3);
  });

  test("beden ve renk raporundaki eldeki adet stokla aynıdır", async () => {
    expect(await db.value("select sum(on_hand)::int from report_variant_sales")).toBe(
      await db.value("select sum(on_hand)::int from variant_stock"),
    );
    expect(await db.value("select sum(sold_total)::int from report_variant_sales")).toBe(
      await db.value("select -sum(quantity)::int from stock_movements where type = 'shipment'"),
    );
  });

  test("iade raporu iade edilen adetlerin ve kargo giderinin tamamını kapsar", async () => {
    expect(await db.value("select sum(returned_units)::int from report_returns")).toBe(
      await db.value("select sum(quantity)::int from return_lines"),
    );
    const damage = await db.value(
      "select -sum(total_cost) from stock_movements where type = 'damage' and return_line_id is not null");
    expect(await db.value("select sum(damage_cost) from report_returns")).toBe(damage);
    const returnShipping = Number(await db.value("select sum(shipping_net) from return_amounts"));
    expect(Number(await db.value("select sum(shipping_cost) from report_returns"))).toBeGreaterThan(returnShipping);
  });

  test("stok değeri raporu 153 hesabıyla tutar", async () => {
    expect(await db.value("select sum(stock_value) from report_stock_value")).toBe(
      await db.value("select debit_balance from trial_balance where code = '153'"),
    );
  });

  test("hakediş raporu eksik yatan tek ödemeyi gösterir", async () => {
    const rows = await db.rows("select channel, difference from report_payout_check where difference <> 0");
    expect(rows).toEqual([{ channel: "Pazaryeri B", difference: "240.00" }]);
  });
});
