import "server-only";
import { cache } from "react";
import { query, queryOne } from "../db";
import type { OrderStatus, ReturnReason } from "../labels";
import { can, type Permission, type Viewer } from "../permissions";

// ------------------------------------------------------------------- Dönem

/** Dönem = nokta sayısı × noktanın kapsadığı gün. 12 haftalık grafikte her nokta 7 gündür. */
export const periods = {
  "7": { count: 7, step: 1, label: "7 gün" },
  "30": { count: 30, step: 1, label: "30 gün" },
  "84": { count: 12, step: 7, label: "12 hafta" },
} as const;
export type Period = keyof typeof periods;

export const parsePeriod = (value: string): Period => (Object.hasOwn(periods, value) ? (value as Period) : "30");
const daysOf = (period: Period) => periods[period].count * periods[period].step;

// ------------------------------------------------------------------ Rakamlar

export type MetricKey = "net_sales" | "profit" | "margin" | "orders" | "units" | "basket" | "returned" | "return_rate";

/** Rolün panele baktığı yer: kâr, satış ya da adet. Listede olmayan rakam sorgudan hiç dönmez. */
export const metricsOf = {
  profit: ["net_sales", "profit", "margin", "orders", "basket", "return_rate"],
  sales: ["net_sales", "orders", "units", "basket", "return_rate"],
  units: ["orders", "units", "returned", "return_rate"],
} as const satisfies Record<string, readonly MetricKey[]>;
export type Lens = keyof typeof metricsOf;

export function lensFor(viewer: Viewer): Lens {
  if (can(viewer, "cost.view")) return "profit";
  return can(viewer, "orders.edit") ? "sales" : "units";
}

/** Oranların değişimi yüzde değil puan farkıdır: %20'den %22'ye 2 puan. */
const rates: readonly MetricKey[] = ["margin", "return_rate"];

// Satış, siparişin kargolandığı güne; iade, malın geri geldiği güne yazılır.
// age: bugünden kaç gün önce. İkisi de İstanbul saatine göre.
const facts = `
  with today as (
    select (now() at time zone 'Europe/Istanbul')::date as today
  ), facts as (
    select o.shipped_at as at, today - (o.shipped_at at time zone 'Europe/Istanbul')::date as age, 1 as orders,
           (select sum(l.quantity) from sales_order_lines l where l.sales_order_id = o.id) as units,
           0 as returned, p.net_sales, p.profit
      from today cross join sales_orders o
      join sales_order_profit p on p.sales_order_id = o.id
    union all
    select r.received_at, today - (r.received_at at time zone 'Europe/Istanbul')::date, 0, 0,
           (select sum(l.quantity) from return_lines l where l.return_id = r.id), 0, 0
      from today cross join returns r
  )`;

const measures = `
  coalesce(sum(f.net_sales), 0) as net_sales, coalesce(sum(f.profit), 0) as profit,
  round(100 * sum(f.profit) / nullif(sum(f.net_sales), 0), 1) as margin,
  coalesce(sum(f.orders), 0)::numeric as orders, coalesce(sum(f.units), 0)::numeric as units,
  round(sum(f.net_sales) / nullif(sum(f.orders), 0), 2) as basket,
  coalesce(sum(f.returned), 0)::numeric as returned,
  round(100 * sum(f.returned) / nullif(sum(f.units), 0), 1) as return_rate`;

export type Metric = { key: MetricKey; value: string | null; change: string | null };

/**
 * Dönemin toplamları ve bir önceki aynı uzunluktaki döneme göre değişimi. Bugün henüz bitmediği için
 * önceki dönem de aynı saatte kesilir. Kayıtlar önceki dönemin tamamını kapsamıyorsa değişim boş kalır; yarım dönemle karşılaştırmak "%1500 arttı" dedirtir.
 */
export function listMetrics(period: Period, lens: Lens): Promise<Metric[]> {
  const rows = metricsOf[lens].map((key) => {
    const change = rates.includes(key)
      ? `n.${key} - b.${key}`
      : `round(100 * (n.${key} - b.${key}) / nullif(abs(b.${key}), 0))`;
    return `('${key}', n.${key}, case when is_covered then ${change} end)`;
  });
  return query<Metric>(
    `${facts}, totals as (
       select t.period, ${measures}
         from generate_series(0, 1) as t(period)
         left join facts f on f.age / $1 = t.period and (t.period = 0 or f.at <= now() - make_interval(days => $1))
        group by t.period
     )
     select m.key, m.value, m.change
       from totals n join totals b on n.period = 0 and b.period = 1
      cross join (select max(age) >= 2 * $1 - 1 as is_covered from facts) c
      cross join lateral (values ${rows.join(", ")}) as m(key, value, change)`,
    [daysOf(period)],
  );
}

export type Bucket = {
  /** "2026-12-26" */
  starts_on: string;
  ends_on: string;
  /** Ekrana yazılan değerler. */
  values: Partial<Record<MetricKey, string | null>>;
  /** Noktanın grafikteki yeri. Yalnızca çizim içindir, tutar olarak yazılmaz. */
  plot: Partial<Record<MetricKey, number | null>>;
};

/** Grafiğin noktaları. Satış olmayan gün de sıfır olarak yer alır. */
export function listBuckets(period: Period, lens: Lens): Promise<Bucket[]> {
  const pairs = (cast: string) => metricsOf[lens].map((key) => `'${key}', b.${key}${cast}`).join(", ");
  return query<Bucket>(
    `${facts}, buckets as (
       select n.place, ${measures}
         from generate_series(0, $1 - 1) as n(place)
         left join facts f on f.age between 0 and $1 * $2 - 1 and $1 - 1 - f.age / $2 = n.place
        group by n.place
     )
     select (today - ($1 - b.place) * $2 + 1)::text as starts_on,
            (today - ($1 - 1 - b.place) * $2)::text as ends_on,
            jsonb_build_object(${pairs("::text")}) as values,
            jsonb_build_object(${pairs("::float8")}) as plot
       from buckets b cross join today
      order by b.place`,
    [periods[period].count, periods[period].step],
  );
}

// ------------------------------------------------------------------ Dağılımlar

/** Dönemde kargolanan siparişler. $1: gün sayısı. */
const inPeriod = `o.shipped_at >= ((now() at time zone 'Europe/Istanbul')::date - $1::integer + 1)::timestamp at time zone 'Europe/Istanbul'`;
/** Dönemde geri gelen mal. İadenin tarihi, siparişin değil malın geldiği gündür. */
const returnedInPeriod = `r.received_at >= ((now() at time zone 'Europe/Istanbul')::date - $1::integer + 1)::timestamp at time zone 'Europe/Istanbul'`;

export type ChannelShare = {
  channel_id: number;
  channel: string;
  orders: number;
  /** Satışın (depoda sipariş sayısının) yüzde kaçı bu kanaldan. Halkanın dilimi. */
  share: number;
  net_sales?: string;
  profit?: string;
  margin?: string | null;
};

export function listChannelShares(period: Period, lens: Lens): Promise<ChannelShare[]> {
  const measure = lens === "units" ? "orders" : "net_sales";
  return query<ChannelShare>(
    `with sums as (
       select c.id as channel_id, c.name as channel, count(p.sales_order_id)::integer as orders,
              coalesce(sum(p.net_sales), 0) as net_sales, coalesce(sum(p.profit), 0) as profit
         from channels c
         left join sales_orders o on o.channel_id = c.id and ${inPeriod}
         left join sales_order_profit p on p.sales_order_id = o.id
        group by c.id
     )
     select channel_id, channel, orders,
            coalesce(100.0 * greatest(${measure}, 0) / nullif(sum(greatest(${measure}, 0)) over (), 0), 0)::float8 as share
            ${lens === "units" ? "" : ", net_sales"}
            ${lens === "profit" ? ", profit, round(100 * profit / nullif(net_sales, 0), 1) as margin" : ""}
       from sums order by channel_id`,
    [daysOf(period)],
  );
}

export type CostPart = { key: "product_cost" | "commission" | "shipping" | "profit"; amount: string; percent: string; share: number };

/** Net satışın nereye gittiği. Yalnızca cost.view izniyle çağrılır. Satış yoksa boş döner. */
export const getCostSplit = (period: Period) =>
  query<CostPart>(
    `with sums as (
       select sum(p.net_sales) as net_sales, sum(p.product_cost) as product_cost, sum(p.commission) as commission,
              sum(p.shipping) as shipping, sum(p.profit) as profit
         from sales_orders o join sales_order_profit p on p.sales_order_id = o.id where ${inPeriod}
     )
     select x.key, x.amount, round(100 * x.amount / net_sales, 1) as percent,
            greatest(100 * x.amount / net_sales, 0)::float8 as share
       from sums cross join lateral (values (1, 'product_cost', product_cost), (2, 'commission', commission),
                                            (3, 'shipping', shipping), (4, 'profit', profit)) as x(place, key, amount)
      where net_sales > 0 order by x.place`,
    [daysOf(period)],
  );

export type TopProduct = {
  product_id: number;
  product: string;
  sold: number;
  returned: number;
  available: number;
  /** En çok satana göre yüzde: satırdaki çubuğun boyu. */
  share: number;
  net_sales?: string;
};

export function listTopProducts(period: Period, lens: Lens, limit = 6): Promise<TopProduct[]> {
  return query<TopProduct>(
    `with sold as (
       select v.product_id, sum(l.quantity)::integer as sold, sum(a.net) - coalesce(sum(r.net), 0) as net_sales
         from sales_orders o
         join sales_order_lines l on l.sales_order_id = o.id
         join product_variants v on v.id = l.variant_id
        cross join lateral line_amounts(l.quantity, l.unit_price, l.vat_rate, l.commission_rate, l.withholding_rate, o.service_vat_rate) a
         left join lateral (select sum(net) as net from return_lines where sales_order_line_id = l.id) r on true
        where ${inPeriod}
        group by v.product_id
     ), returned as (
       select v.product_id, sum(l.quantity)::integer as returned
         from returns r
         join return_lines l on l.return_id = r.id
         join sales_order_lines s on s.id = l.sales_order_line_id
         join product_variants v on v.id = s.variant_id
        where ${returnedInPeriod}
        group by v.product_id
     ), stock as (
       select v.product_id, sum(s.available)::integer as available
         from variant_stock s join product_variants v on v.id = s.variant_id group by v.product_id
     )
     select p.id as product_id, p.name as product, s.sold, coalesce(r.returned, 0) as returned, t.available,
            (100.0 * s.sold / max(s.sold) over ())::float8 as share ${lens === "units" ? "" : ", s.net_sales"}
       from sold s join products p on p.id = s.product_id join stock t on t.product_id = p.id
       left join returned r on r.product_id = p.id
      order by s.sold desc, s.net_sales desc, p.id limit $2`,
    [daysOf(period), limit],
  );
}

export type ShoeSize = { size: string; sold: number; available: number };

/**
 * Ayakkabı numaraları: dönemde satılan ve şu an satılabilir adet.
 * Beden ve kategori serbest metin olduğu için yalnızca adında ayakkabı geçen kategorilerin iki haneli bedenleri sayılır.
 */
export const listShoeSizes = (period: Period) =>
  query<ShoeSize>(
    `with sold as (
       select l.variant_id, sum(l.quantity) as quantity
         from sales_orders o join sales_order_lines l on l.sales_order_id = o.id
        where ${inPeriod} group by l.variant_id
     )
     select v.size, coalesce(sum(s.quantity), 0)::integer as sold, sum(greatest(t.available, 0))::integer as available
       from product_variants v
       join products p on p.id = v.product_id
       join variant_stock t on t.variant_id = v.id
       left join sold s on s.variant_id = v.id
      where p.category ilike '%ayakkab%' and v.size ~ '^[0-9]{2}$'
      group by v.size order by v.size::integer`,
    [daysOf(period)],
  );

export type ReasonCount = { reason: ReturnReason; units: number; share: number };

/** Dönemde geri gelen adetler, nedenine göre. */
export const listReturnReasons = (period: Period) =>
  query<ReasonCount>(
    `with sums as (
       select r.reason, sum(l.quantity)::integer as units
         from returns r join return_lines l on l.return_id = r.id
        where ${returnedInPeriod}
        group by r.reason
     )
     select reason, units, (100.0 * units / max(units) over ())::float8 as share from sums order by units desc, reason`,
    [daysOf(period)],
  );

/** Dönemde en çok geri gelen ürün. */
export const getTopReturned = (period: Period) =>
  queryOne<{ product_id: number; product: string; units: number }>(
    `select p.id as product_id, p.name as product, sum(l.quantity)::integer as units
       from returns r
       join return_lines l on l.return_id = r.id
       join sales_order_lines s on s.id = l.sales_order_line_id
       join product_variants v on v.id = s.variant_id
       join products p on p.id = v.product_id
      where ${returnedInPeriod}
      group by p.id order by units desc, p.id limit 1`,
    [daysOf(period)],
  );

// --------------------------------------------------- Şu anki durum (dönemden bağımsız)

const work = {
  to_approve: ["orders.edit", "select count(*)::integer from sales_orders where status = 'new'"],
  to_ship: ["orders.ship", "select count(*)::integer from sales_orders where status = 'approved'"],
  to_notify: ["waitlist.edit", "select count(*)::integer from waitlist_queue where is_ready"],
  incoming: ["purchasing.receive", "select coalesce(sum(remaining), 0)::integer from purchase_order_summary"],
  to_order: ["purchasing.edit", "select count(*)::integer from report_stock_value where should_order"],
  payout_due: ["accounting.view", "select coalesce(sum(expected), 0) from payout_due"],
} as const satisfies Record<string, readonly [Permission, string]>;

type WorkKey = keyof typeof work;
export type OpenWork = Partial<Record<Exclude<WorkKey, "payout_due">, number> & { payout_due: string }>;

/**
 * Bekleyen işler. Rolün izni yoksa sorgusu hiç çalışmaz. Menü ile panel aynı
 * sayıları kullanır; cache sayesinde sayfa başına bir kez sorulur.
 */
export const getOpenWork = cache(async (viewer: Viewer): Promise<OpenWork> => {
  const columns = (Object.keys(work) as WorkKey[])
    .filter((key) => can(viewer, work[key][0]))
    .map((key) => `(${work[key][1]}) as ${key}`);
  return (await queryOne<OpenWork>(`select ${columns.join(", ")}`))!;
});

export type RecentOrder = { id: number; customer: string | null; channel: string; status: OrderStatus; created_at: Date; gross: string };

export const listRecentOrders = () =>
  query<RecentOrder>(
    `select o.id, cu.name as customer, c.name as channel, o.status, o.created_at, a.gross
       from sales_orders o
       join channels c on c.id = o.channel_id
       left join customers cu on cu.id = o.customer_id
       join sales_order_amounts a on a.sales_order_id = o.id
      order by o.id desc limit 7`,
  );

export type LowVariant = {
  variant_id: number;
  product_id: number;
  product: string;
  color: string;
  size: string;
  available: number;
  reorder_level: number;
  incoming?: number;
};

/** Satılabilir adedi sınıra inen bedenler, bitenler önde. Yoldaki mal yalnızca satın almayı görene sorulur. */
export async function listLowShelf(withIncoming: boolean): Promise<{ rows: LowVariant[]; total: number }> {
  const rows = await query<LowVariant>(
    `select variant_id, product_id, product, color, size, available, reorder_level ${withIncoming ? ", incoming" : ""}
       from report_stock_value where is_low order by available, variant_id`,
  );
  return { rows: rows.slice(0, 7), total: rows.length };
}

export type Balances = Record<"bank" | "receivable" | "payout_due" | "stock_value" | "idle_stock" | "supplier_debt", string>;

/** Hesapların bugünkü bakiyesi; tedarikçi borcu da artı yazılır. idle_stock: 30 gündür satılmayan malın değeri. */
export async function getBalances(): Promise<Balances> {
  const balance = (code: string, side: string) =>
    `(select coalesce(sum(${side}), 0) from journal_lines where account_code = '${code}')`;
  return (await queryOne<Balances>(
    `select ${balance("102", "debit - credit")} as bank, ${balance("120", "debit - credit")} as receivable,
            (select coalesce(sum(expected), 0) from payout_due) as payout_due,
            ${balance("153", "debit - credit")} as stock_value,
            (select coalesce(sum(s.stock_value), 0) from variant_stock s join report_variant_sales r using (variant_id)
              where r.sold_30_days = 0) as idle_stock, ${balance("320", "credit - debit")} as supplier_debt`,
  ))!;
}

export type WaitingVariant = {
  variant_id: number;
  product_id: number;
  product: string;
  color: string;
  size: string;
  people: number;
  is_ready: boolean;
};

/** Haber bekleyen müşteriler, bedene göre; malı gelenler önde, sonra en çok beklenen. total: kişi sayısı. */
export async function listWaiting(): Promise<{ rows: WaitingVariant[]; total: number }> {
  const rows = await query<WaitingVariant>(
    `select v.id as variant_id, p.id as product_id, p.name as product, v.color, v.size,
            count(*)::integer as people, bool_or(w.is_ready) as is_ready
       from waitlist_queue w
       join product_variants v on v.id = w.variant_id
       join products p on p.id = v.product_id
      where w.status = 'waiting'
      group by v.id, p.id order by is_ready desc, people desc, v.id`,
  );
  return { rows: rows.slice(0, 7), total: rows.reduce((sum, row) => sum + row.people, 0) };
}

export type IncomingOrder = { id: number; supplier: string; ordered: number; received: number; remaining: number; ordered_at: Date };

/** Tedarikçiden beklenen mal, eski sipariş önde. */
export const listIncoming = () =>
  query<IncomingOrder>(
    `select id, supplier, ordered, received, remaining, ordered_at
       from purchase_order_summary where remaining > 0 order by ordered_at, id limit 7`,
  );
