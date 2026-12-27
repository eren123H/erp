import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { roles } from "@/lib/permissions";
import {
  getBalances, getCostSplit, getOpenWork, getTopReturned, lensFor, listBuckets, listChannelShares, listIncoming, listLowShelf, listMetrics,
  listRecentOrders, listReturnReasons, listShoeSizes, listTopProducts, listWaiting, metricsOf, parsePeriod, periods,
  type MetricKey, type Period,
} from "@/lib/queries/dashboard";
import { markDemo, newVariant, openStock, testDb } from "./helpers";
import { visitor } from "./session-helpers";
import { newChannel, newSale } from "./sales-helpers";

const db = testDb();
const app = globalThis as unknown as { pool?: { end: () => Promise<void> } };
beforeAll(async () => {
  process.env.DATABASE_URL = db.pool.options.connectionString;
  await markDemo(db);
  await db.rows("select reset_demo()");
});
afterAll(() => app.pool?.end());

const count = (sql: string) => db.value<number>(`select count(*)::int from ${sql}`);
const days = (period: Period) => periods[period].count * periods[period].step;

/** Kuruşlar JavaScript'te toplanmaz; karşılaştırılacak toplam da veritabanında alınır. */
const total = (values: (string | null | undefined)[]) =>
  db.value<string>("select trim_scale(coalesce(sum(v::numeric), 0))::text from unnest($1::text[]) v", [values.map((v) => v ?? null)]);
const plain = (value: string | null | undefined) => db.value<string>("select trim_scale($1::numeric)::text", [value ?? null]);

/**
 * Panelden bağımsız yazılmış karşılık: dönemde kargolanan siparişler, rapor görünümünden.
 * Önceki dönem de bugün saat kaçsa orada biter, çünkü bu dönemin son günü henüz bitmedi.
 */
const shipped = (period: Period, back = 0) =>
  db.rows<Record<"orders" | "units" | "net_sales" | "profit", string>>(
    `select count(*)::text as orders, trim_scale(coalesce(sum(p.net_sales), 0))::text as net_sales,
            trim_scale(coalesce(sum(p.profit), 0))::text as profit,
            coalesce(sum((select sum(quantity) from sales_order_lines l where l.sales_order_id = o.id)), 0)::text as units
       from sales_orders o join sales_order_profit p on p.sales_order_id = o.id
      where o.shipped_at >= ((now() at time zone 'Europe/Istanbul')::date - $1::int * ($2::int + 1) + 1)::timestamp at time zone 'Europe/Istanbul'
        and o.shipped_at <= now() - make_interval(days => $1::int * $2::int)`,
    [days(period), back]).then((rows) => rows[0]);

const metric = async (period: Period, key: MetricKey) =>
  (await listMetrics(period, "profit")).find((row) => row.key === key);

test("adresteki dönem listede yoksa 30 gün açılır", () => {
  expect(parsePeriod("7")).toBe("7");
  expect(parsePeriod("84")).toBe("84");
  for (const value of ["", "0", "-1", "31", "abc", "constructor"]) expect(parsePeriod(value)).toBe("30");
});

describe("rakam şeridi", () => {
  test.each(["7", "30", "84"] as const)("%s günlük toplamlar rapor görünümüyle aynıdır", async (period) => {
    const expected = await shipped(period);
    for (const key of ["orders", "net_sales", "profit"] as const) {
      expect(await plain((await metric(period, key))!.value)).toBe(expected[key]);
    }
    const units = (await listMetrics(period, "units")).find((row) => row.key === "units");
    expect(units!.value).toBe(expected.units);
  });

  test("değişim, bir önceki aynı uzunluktaki döneme göre hesaplanır", async () => {
    const [now, before] = [await shipped("30"), await shipped("30", 1)];
    expect(Number(before.orders)).toBeGreaterThan(0);
    for (const key of ["net_sales", "profit", "orders"] as const) {
      const expected = await db.value<string>(
        "select round(100 * ($1::numeric - $2::numeric) / abs($2::numeric))::text", [now[key], before[key]]);
      expect((await metric("30", key))!.change).toBe(expected);
    }
    // Oranlarda yüzdenin yüzdesi alınmaz, puan farkı yazılır.
    const margin = "round(100 * $1::numeric / $2::numeric, 1)";
    const expected = await db.value<string>(
      `select trim_scale(${margin} - ${margin.replace("$1", "$3").replace("$2", "$4")})::text`,
      [now.profit, now.net_sales, before.profit, before.net_sales]);
    expect(await plain((await metric("30", "margin"))!.change)).toBe(expected);
  });

  test("kayıtlar önceki dönemin tamamını kapsamıyorsa değişim yazılmaz", async () => {
    // Demo verisi yaklaşık 90 gün geriye gider: önceki 12 haftanın yalnızca son günleri kayıtlı.
    expect(Number((await shipped("84", 1)).orders)).toBeLessThan(Number((await shipped("84")).orders) / 4);
    for (const row of await listMetrics("84", "profit")) expect(row.change).toBeNull();
  });

  test("önceki dönem aynı saatte kesilir: o günün geri kalanı karşılaştırmaya girmez", async () => {
    const channel = await newChannel(db);
    const variant = await db.value<number>("select variant_id from variant_stock where available >= 2 order by available desc limit 1");
    const before = (await shipped("7", 1)).orders;
    const change = async () => (await metric("7", "orders"))!.change;
    const old = await change();
    const id = await newSale(db, channel, [[variant, 1]]);
    await db.rows("select approve_sales_order($1)", [id]);
    await db.rows("select ship_sales_order($1, 'warehouse', now() - interval '7 days' + interval '10 seconds')", [id]);
    expect((await shipped("7", 1)).orders).toBe(before);
    expect(await change()).toBe(old);
  });

  test("gün sınırı İstanbul gece yarısıdır", async () => {
    const channel = await newChannel(db);
    const variant = await db.value<number>("select variant_id from variant_stock where available >= 2 order by available desc limit 1");
    const before = Number((await shipped("7")).orders);
    const midnight = "((now() at time zone 'Europe/Istanbul')::date - 6)::timestamp at time zone 'Europe/Istanbul'";
    // Biri gece yarısından bir saniye önce, biri tam gece yarısı kargolanıyor.
    for (const at of [`${midnight} - interval '1 second'`, midnight]) {
      const id = await newSale(db, channel, [[variant, 1]]);
      await db.rows("select approve_sales_order($1)", [id]);
      await db.rows(`select ship_sales_order($1, 'warehouse', ${at})`, [id]);
    }
    expect(Number((await metric("7", "orders"))!.value)).toBe(before + 1);
    expect((await listBuckets("7", "units"))[0].values.orders).not.toBe("0");
  });
});

describe("rol yalnızca kendi rakamlarını alır", () => {
  const visible = {
    admin: ["net_sales", "profit", "margin", "orders", "basket", "return_rate"],
    accounting: ["net_sales", "profit", "margin", "orders", "basket", "return_rate"],
    sales: ["net_sales", "orders", "units", "basket", "return_rate"],
    warehouse: ["orders", "units", "returned", "return_rate"],
  };

  test.each(roles)("%s", async (role) => {
    const lens = lensFor(visitor(role));
    expect(metricsOf[lens]).toEqual(visible[role]);
    expect((await listMetrics("30", lens)).map((row) => row.key)).toEqual(visible[role]);
    for (const bucket of await listBuckets("30", lens)) {
      expect(Object.keys(bucket.values).sort()).toEqual([...visible[role]].sort());
      expect(Object.keys(bucket.plot).sort()).toEqual([...visible[role]].sort());
    }
    const text = JSON.stringify([await listChannelShares("30", lens), await listTopProducts("30", lens)]);
    expect(text.includes("profit") || text.includes("margin")).toBe(lens === "profit");
    expect(text.includes("net_sales")).toBe(lens !== "units");
  });

  test("bekleyen işler", async () => {
    expect(Object.keys(await getOpenWork(visitor("admin"))).sort()).toEqual(
      ["incoming", "payout_due", "to_approve", "to_notify", "to_order", "to_ship"]);
    expect(Object.keys(await getOpenWork(visitor("sales"))).sort()).toEqual(["to_approve", "to_notify"]);
    expect(Object.keys(await getOpenWork(visitor("warehouse"))).sort()).toEqual(["incoming", "to_ship"]);
    expect(Object.keys(await getOpenWork(visitor("accounting"))).sort()).toEqual(["payout_due"]);
  });

  test("yoldaki mal, satın almayı görmeyen role gelmez", async () => {
    expect((await listLowShelf(true)).rows[0]).toHaveProperty("incoming");
    expect((await listLowShelf(false)).rows[0]).not.toHaveProperty("incoming");
  });
});

describe("grafikler", () => {
  test.each(["7", "30", "84"] as const)("%s günde boş gün atlanmaz ve toplam şeritle tutar", async (period) => {
    const buckets = await listBuckets(period, "profit");
    expect(buckets).toHaveLength(periods[period].count);
    const starts = buckets.map((bucket) => Date.parse(bucket.starts_on));
    expect(new Set(starts.slice(1).map((start, i) => start - starts[i]))).toEqual(new Set([periods[period].step * 86_400_000]));
    expect(buckets.at(-1)!.ends_on).toBe(await db.value("select (now() at time zone 'Europe/Istanbul')::date::text"));
    for (const key of ["net_sales", "profit", "orders"] as const) {
      expect(await total(buckets.map((bucket) => bucket.values[key]))).toBe(await plain((await metric(period, key))!.value));
    }
  });

  test("çizim değeri ile yazılan tutar aynı sayıdır; satışsız günün kâr oranı boştur", async () => {
    for (const { values, plot } of await listBuckets("30", "profit")) {
      expect(plot.net_sales).toBeCloseTo(Number(values.net_sales), 2);
      expect(plot.margin === null).toBe(values.orders === "0" || Number(values.net_sales) === 0);
    }
  });

  test("kanalların toplamı şeritteki satış ve kârdır, payları 100 eder; satışsız kanal da görünür", async () => {
    const empty = await newChannel(db);
    const channels = await listChannelShares("30", "profit");
    expect(channels).toHaveLength(await count("channels"));
    expect(channels.find((row) => row.channel_id === empty)).toMatchObject({ orders: 0, share: 0 });
    for (const key of ["net_sales", "profit"] as const) {
      expect(await total(channels.map((row) => row[key]))).toBe(await plain((await metric("30", key))!.value));
    }
    // Depo satış tutarını görmez, onun payı sipariş sayısındandır. İkisi de küsuratlı kalmalı.
    for (const rows of [channels, await listChannelShares("30", "units")]) {
      expect(rows.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(100, 6);
    }
  });

  test("satıştan geriye kalan: maliyet, komisyon, kargo ve kâr toplanınca net satış eder", async () => {
    const parts = await getCostSplit("30");
    expect(parts.map((part) => part.key)).toEqual(["product_cost", "commission", "shipping", "profit"]);
    expect(await total(parts.map((part) => part.amount))).toBe(await plain((await metric("30", "net_sales"))!.value));
    expect(await total(parts.map((part) => part.percent))).toMatch(/^(99\.[89]|100(\.[12])?)$/);
    expect(await plain(parts[3].percent)).toBe(await plain((await metric("30", "margin"))!.value));
  });

  test("ürün tablosu adede göre sıralıdır ve bütün ürünler toplanınca net satışı verir", async () => {
    const all = await listTopProducts("30", "profit", 1000);
    expect(await total(all.map((row) => row.net_sales))).toBe(await plain((await metric("30", "net_sales"))!.value));
    expect(all.reduce((sum, row) => sum + row.sold, 0)).toBe(Number((await shipped("30")).units));
    expect(all.map((row) => row.sold)).toEqual(all.map((row) => row.sold).sort((a, b) => b - a));
    expect(all[0].share).toBe(100);
    expect(await listTopProducts("30", "profit")).toEqual(all.slice(0, 6));
    for (const row of all) {
      // İade sütunu, iade kutusu ve iade oranı aynı güne bakar: malın geri geldiği güne.
      expect(row.returned).toBe(await db.value(
        `select coalesce(sum(m.quantity), 0)::int from stock_movements m join product_variants v on v.id = m.variant_id
          where m.type = 'return' and v.product_id = $1
            and m.occurred_at >= ((now() at time zone 'Europe/Istanbul')::date - 29)::timestamp at time zone 'Europe/Istanbul'`,
        [row.product_id]));
      expect(row.available).toBe(await db.value(
        `select sum(s.available)::int from variant_stock s join product_variants v on v.id = s.variant_id where v.product_id = $1`,
        [row.product_id]));
    }
  });

  test("ayakkabı numaraları küçükten büyüğe, satılan ve satılabilir adetle gelir", async () => {
    const sizes = await listShoeSizes("84");
    expect(sizes.map((row) => row.size)).toEqual(["38", "39", "40", "41", "42", "43", "44"]);
    expect(sizes.reduce((sum, row) => sum + row.sold, 0)).toBe(await db.value(
      `select -sum(m.quantity)::int from stock_movements m join product_variants v on v.id = m.variant_id
        where m.type = 'shipment' and v.size ~ '^[0-9]+$'
          and m.occurred_at >= ((now() at time zone 'Europe/Istanbul')::date - 83)::timestamp at time zone 'Europe/Istanbul'`));
    expect(sizes.reduce((sum, row) => sum + row.available, 0)).toBe(await db.value(
      `select sum(greatest(s.available, 0))::int from variant_stock s join product_variants v on v.id = s.variant_id where v.size ~ '^[0-9]+$'`));
  });

  test("iade nedenlerinin toplamı dönemde iade gelen adettir", async () => {
    const reasons = await listReturnReasons("30");
    const returned = (await listMetrics("30", "units")).find((row) => row.key === "returned");
    expect(reasons.reduce((sum, row) => sum + row.units, 0)).toBe(Number(returned!.value));
    expect(Number(returned!.value)).toBeGreaterThan(0);
    expect(reasons[0].share).toBe(100);
    const top = await getTopReturned("30");
    const [expected] = await db.rows(
      `select v.product_id, sum(l.quantity)::int as units from returns r join return_lines l on l.return_id = r.id
         join sales_order_lines s on s.id = l.sales_order_line_id join product_variants v on v.id = s.variant_id
        where r.received_at >= ((now() at time zone 'Europe/Istanbul')::date - 29)::timestamp at time zone 'Europe/Istanbul'
        group by 1 order by units desc, 1 limit 1`);
    expect(top).toMatchObject(expected);
  });
});

describe("tablolar ilgili ekranlarla aynıdır", () => {
  test("bekleyen işler", async () => {
    const work = await getOpenWork(visitor("admin"));
    expect(work.to_approve).toBe(await count("sales_orders where status = 'new'"));
    expect(work.to_ship).toBe(await count("sales_orders where status = 'approved'"));
    expect(work.to_notify).toBe(await count("waitlist_queue where is_ready"));
    expect(work.to_order).toBe(await count("report_stock_value where should_order"));
    expect(work.incoming).toBe(await db.value("select sum(remaining)::int from purchase_order_summary"));
    expect(work.payout_due).toBe(await db.value("select sum(expected) from payout_due"));
  });

  test("son siparişler: en yenisi önde", async () => {
    const orders = await listRecentOrders();
    expect(orders.map((row) => row.id)).toEqual(
      (await db.rows<{ id: number }>("select id from sales_orders order by id desc limit 7")).map((row) => row.id));
    expect(orders[0].gross).toBe(await db.value("select gross from sales_order_amounts where sales_order_id = $1", [orders[0].id]));
  });

  test("rafta azalanlar: yalnızca sınıra inenler, bitenler önde", async () => {
    const { rows, total } = await listLowShelf(true);
    expect(total).toBe(await count("report_stock_value where is_low"));
    expect(rows.every((row) => row.available <= row.reorder_level)).toBe(true);
    expect(rows.map((row) => row.available)).toEqual(rows.map((row) => row.available).sort((a, b) => a - b));
  });

  test("para durumu mizanla tutar", async () => {
    const balances = await getBalances();
    const side = (code: string, sign: string) =>
      db.value(`select ${sign}(debit_balance - credit_balance) from trial_balance where code = '${code}'`);
    expect(balances.bank).toBe(await side("102", ""));
    expect(balances.receivable).toBe(await side("120", ""));
    expect(balances.supplier_debt).toBe(await side("320", "-"));
    expect(balances.payout_due).toBe(await db.value("select sum(expected) from payout_due"));
    expect(balances.stock_value).toBe(await side("153", ""));
    expect(balances.idle_stock).toBe(await db.value(
      "select sum(s.stock_value) from variant_stock s join report_variant_sales r using (variant_id) where r.sold_30_days = 0"));
  });

  test("bekleyen müşteriler ve yoldaki mal", async () => {
    const waiting = await listWaiting();
    expect(waiting.total).toBe(await count("waitlist_queue where status = 'waiting'"));
    for (const row of waiting.rows) {
      expect(row.people).toBe(await count(`waitlist_queue where status = 'waiting' and variant_id = ${row.variant_id}`));
    }
    const incoming = await listIncoming();
    expect(incoming.length).toBeGreaterThan(0);
    expect(incoming.every((row) => row.remaining > 0 && row.received + row.remaining === row.ordered)).toBe(true);
  });
});

test("haber verilen müşteri bekleyenler kutusundan düşer", async () => {
  const before = await listWaiting();
  const ready = before.rows.find((row) => row.is_ready)!;
  const entries = await db.rows<{ id: number }>("select id from waitlist_queue where variant_id = $1 and is_ready", [ready.variant_id]);
  for (const { id } of entries) await db.rows("select notify_waitlist_entry($1)", [id]);
  const after = await listWaiting();
  expect(after.rows.map((row) => row.variant_id)).not.toContain(ready.variant_id);
  expect(after.total).toBe(before.total - entries.length);
});

test("ayakkabı olmayan ürün ve barkod gibi beden numara grafiğini bozmaz", async () => {
  const before = await listShoeSizes("30");
  for (const [category, size] of [["Ayakkabı", "8690000000000"], ["Giyim", "40"]]) {
    const variant = await newVariant(db);
    await db.rows("update product_variants set size = $2 where id = $1", [variant, size]);
    await db.rows("update products set category = $2 where id = (select product_id from product_variants where id = $1)", [variant, category]);
    await openStock(db, variant, 100);
  }
  expect(await listShoeSizes("30")).toEqual(before);
});

test("boş veritabanında panel yine açılır", async () => {
  await db.rows(
    `begin; select set_config('erp.demo_reset', 'on', true);
     truncate waitlist_entries, sales_orders, purchase_orders, channels, customers, suppliers, products,
       product_variants, sales_order_lines, purchase_order_lines, goods_receipts, goods_receipt_lines,
       returns, return_lines, payouts, payout_lines, stock_movements, journal_entries, journal_lines, change_log; commit;`);
  expect((await listMetrics("30", "profit")).map((row) => [row.value, row.change])).toEqual(
    [["0", null], ["0", null], [null, null], ["0", null], [null, null], [null, null]]);
  expect(await listBuckets("30", "profit")).toHaveLength(30);
  expect(await listChannelShares("30", "profit")).toEqual([]);
  expect(await getCostSplit("30")).toEqual([]);
  expect(await listTopProducts("30", "profit")).toEqual([]);
  expect(await listShoeSizes("30")).toEqual([]);
  expect(await listReturnReasons("30")).toEqual([]);
  expect(await getTopReturned("30")).toBeUndefined();
  expect(await listRecentOrders()).toEqual([]);
  expect(await listLowShelf(true)).toEqual({ rows: [], total: 0 });
  expect(await listWaiting()).toEqual({ rows: [], total: 0 });
  expect(await listIncoming()).toEqual([]);
  expect(await getBalances()).toMatchObject({ bank: "0", receivable: "0", payout_due: "0" });
  expect(await getOpenWork(visitor("admin"))).toMatchObject({ to_approve: 0, incoming: 0, payout_due: "0" });
});
