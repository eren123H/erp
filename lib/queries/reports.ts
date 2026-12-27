import "server-only";
import { query, queryOne } from "../db";
import type { ReturnReason } from "../labels";
import { can, type Permission, type Viewer } from "../permissions";

export type ReportSlug = "channel-profit" | "variant-sales" | "returns" | "stock-value" | "payout-check";

export type Report = {
  slug: ReportSlug;
  /** Veritabanındaki görünümün adı. "SQL'i göster" bunun tanımını açar. */
  view: string;
  title: string;
  question: string;
  permission?: Permission;
  /** Maliyeti göremeyen role gösterilen metin; tabloda olmayan tutarı vaat etmez. */
  withoutCost?: { title: string; question: string };
  /** Satın almayı göremeyen role gösterilen soru; o rol yoldaki malı da görmez. */
  withoutPurchasing?: { question: string };
};

export const reports: Report[] = [
  { slug: "channel-profit", view: "report_channel_profit", title: "Kanal kârlılığı", question: "Hangi kanal çok satıyor, hangisi gerçekten kazandırıyor?", permission: "cost.view" },
  { slug: "variant-sales", view: "report_variant_sales", title: "Beden ve renk satışı", question: "Hangi numara bitiyor, hangisi rafta bekliyor?" },
  { slug: "returns", view: "report_returns", title: "İadeler", question: "Hangi ürün neden geri geliyor, kaça patlıyor?", withoutCost: { title: "İadeler", question: "Hangi ürün neden geri geliyor?" } },
  { slug: "stock-value", view: "report_stock_value", title: "Stok değeri ve kritik stok", question: "Depodaki mal ne kadar ediyor, neye sipariş vermek gerekiyor?", withoutCost: { title: "Kritik stok", question: "Neye sipariş vermek gerekiyor?" }, withoutPurchasing: { question: "Hangi varyant azaldı, hangisi bitti?" } },
  { slug: "payout-check", view: "report_payout_check", title: "Hakediş kontrolü", question: "Pazaryerinin yatırması gereken ile yatırdığı tutuyor mu?", permission: "accounting.view" },
];

/** Rolün açabildiği raporlar, o role uygun metinle. */
export function reportsFor(viewer: Viewer): Report[] {
  return reports
    .filter((report) => !report.permission || can(viewer, report.permission))
    .map((report) => ({
      ...report,
      ...(!can(viewer, "cost.view") && report.withoutCost),
      ...(!can(viewer, "purchasing.view") && report.withoutPurchasing),
    }));
}

/** Görünümün SQL tanımı. Ad, yukarıdaki listeden gelir; kullanıcıdan alınmaz. */
export async function getViewSql(view: string): Promise<string> {
  const row = await queryOne<{ sql: string }>("select pg_get_viewdef($1::regclass, true) as sql", [view]);
  return `create view ${view} as\n${row!.sql}`;
}

export type ChannelProfit = {
  channel: string; orders: number; net_sales: string; product_cost: string; commission: string;
  shipping: string; profit: string; margin_percent: string | null; profit_per_order: string;
};
export const listChannelProfit = () => query<ChannelProfit>("select * from report_channel_profit order by profit desc");

export type VariantSales = {
  variant_id: number; product_id: number; product: string; color: string; size: string;
  sold_total: number; sold_30_days: number; available: number; days_left: number | null; last_sold_at: Date | null;
};
export const listVariantSales = () =>
  query<VariantSales>(
    `select r.variant_id, v.product_id, r.product, r.color, r.size, r.sold_total, r.sold_30_days,
            r.available, r.days_left, r.last_sold_at
       from report_variant_sales r join product_variants v on v.id = r.variant_id
      order by r.sold_30_days desc, r.sold_total desc, r.variant_id`,
  );

export type ReturnRow = {
  product_id: number; product: string; reason: ReturnReason; sold_units: number; returned_units: number; return_percent: string;
};
export type ReturnCost = { shipping_cost: string; damage_cost: string; total_cost: string };
/** Maliyet sütunları yalnızca görebilen rol için veritabanından istenir. */
export const listReturns = (withCost: boolean) =>
  query<ReturnRow & Partial<ReturnCost>>(
    `select product_id, product, reason, sold_units, returned_units, return_percent
            ${withCost ? ", shipping_cost, damage_cost, total_cost" : ""}
       from report_returns
      order by product, returned_units desc, reason`,
  );

export type StockRow = {
  variant_id: number; product_id: number; product: string; color: string; size: string; on_hand: number;
  reserved: number; available: number; reorder_level: number; is_low: boolean;
};
export type IncomingStock = { incoming: number; should_order: boolean };
export type StockCost = { average_cost: string | null; stock_value: string };
/** Yoldaki mal satın almayı, tutarlar maliyeti görebilen rol için istenir. */
export const listStock = (show: { cost: boolean; incoming: boolean }) =>
  query<StockRow & Partial<IncomingStock & StockCost>>(
    `select variant_id, product_id, product, color, size, on_hand, reserved, available, reorder_level, is_low
            ${show.incoming ? ", incoming, should_order" : ""} ${show.cost ? ", average_cost, stock_value" : ""}
       from report_stock_value
      order by ${show.incoming ? "should_order desc," : ""} is_low desc, available, variant_id`,
  );
export const getStockTotal = () =>
  queryOne<{ value: string }>("select coalesce(sum(stock_value), 0) as value from report_stock_value");

export type PayoutCheck = {
  payout_id: number; paid_at: Date; channel: string; orders: number; returns: number; gross: string; fees: string;
  withholding: string; expected_amount: string; paid_amount: string; difference: string;
};
export const listPayoutCheck = () =>
  query<PayoutCheck>("select * from report_payout_check order by abs(difference) desc, payout_id desc");
