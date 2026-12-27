import "server-only";
import { query, queryOne } from "../db";
import type { JournalKind, MovementType, OrderStatus, ReturnReason } from "../labels";
import type { Role } from "../permissions";
import { personOf } from "./changes";
import { pageSize } from "../params";

export type Channel = { id: number; name: string };

export const listChannels = () => query<Channel>("select id, name from channels order by id");

export type OrderRow = {
  id: number;
  created_at: Date;
  channel: string;
  /** Yalnızca demoda vardır. */
  customer: string | null;
  city: string | null;
  status: OrderStatus;
  items: string;
  gross: string;
};

/** Listede olmayan durum ya da kanal seçilirse filtre boş sonuç verir, hata vermez. */
export async function listOrders(filter: { status: string; channelId: string; page: number }) {
  const where = "($1 = '' or o.status::text = $1) and ($2 = '' or o.channel_id::text = $2)";
  const args = [filter.status, filter.channelId];
  const [rows, count] = await Promise.all([
    query<OrderRow>(
      `select o.id, o.created_at, c.name as channel, cu.name as customer, cu.city, o.status, a.gross,
              (select string_agg(l.quantity || ' × ' || variant_label(l.variant_id), E'\\n' order by l.id)
                 from sales_order_lines l where l.sales_order_id = o.id) as items
         from sales_orders o
         join channels c on c.id = o.channel_id
         left join customers cu on cu.id = o.customer_id
         join sales_order_amounts a on a.sales_order_id = o.id
        where ${where}
        order by o.id desc limit $3 offset $4`,
      [...args, pageSize, (filter.page - 1) * pageSize],
    ),
    queryOne<{ total: number }>(`select count(*)::integer as total from sales_orders o where ${where}`, args),
  ]);
  return { rows, total: count!.total };
}

/** Durum sekmelerindeki sayılar. */
export async function countOrders(channelId: string): Promise<Partial<Record<OrderStatus, number>>> {
  const rows = await query<{ status: OrderStatus; count: number }>(
    "select status, count(*)::integer as count from sales_orders where $1 = '' or channel_id::text = $1 group by status",
    [channelId],
  );
  return Object.fromEntries(rows.map((row) => [row.status, row.count]));
}

export type Order = {
  id: number;
  status: OrderStatus;
  channel: string;
  /** Yalnızca demoda vardır. */
  customer: string | null;
  city: string | null;
  actor: Role | "system";
  person: string | null;
  gross: string;
  created_at: Date;
  approved_at: Date | null;
  shipped_at: Date | null;
  completed_at: Date | null;
  cancelled_at: Date | null;
};

export const getOrder = (id: number) =>
  queryOne<Order>(
    `select o.id, o.status, c.name as channel, cu.name as customer, cu.city, o.actor, ${personOf("o")}, a.gross,
            o.created_at, o.approved_at, o.shipped_at, o.completed_at, o.cancelled_at
       from sales_orders o
       join channels c on c.id = o.channel_id
       left join customers cu on cu.id = o.customer_id
       join sales_order_amounts a on a.sales_order_id = o.id
      where o.id = $1`,
    [id],
  );

export type OrderLine = {
  id: number;
  variant_id: number;
  product_id: number;
  label: string;
  quantity: number;
  returnable: number;
  unit_price: string;
  vat_rate: string;
  gross: string;
  available: number;
};

export const listOrderLines = (orderId: number) =>
  query<OrderLine>(
    `select l.id, l.variant_id, v.product_id, variant_label(l.variant_id) as label, l.quantity, l.returnable,
            l.unit_price, l.vat_rate, l.quantity * l.unit_price as gross, s.available
       from sales_order_line_status l
       join product_variants v on v.id = l.variant_id
       join variant_stock s on s.variant_id = l.variant_id
      where l.sales_order_id = $1 order by l.id`,
    [orderId],
  );

export type StockTrace = {
  id: number;
  variant_id: number;
  type: MovementType;
  occurred_at: Date;
  before: number;
  change: number;
  after: number;
};

/** İz: bu siparişin eldeki adette yaptığı değişiklikler. */
export const traceStock = (orderId: number) =>
  query<StockTrace>(
    `select m.id, m.variant_id, m.type, m.occurred_at,
            m.on_hand_before as before, m.quantity as change, m.on_hand_after as after
       from movement_history m
      where m.id in (select sm.id from stock_movements sm
                       join sales_order_lines l on l.id = sm.sales_order_line_id
                      where l.sales_order_id = $1)
      order by m.id`,
    [orderId],
  );

export type ReservationTrace = {
  variant_id: number;
  event: "approved" | "shipped" | "cancelled";
  occurred_at: Date;
  before: number;
  change: number;
  after: number;
};

export const traceReservations = (orderId: number) =>
  query<ReservationTrace>(
    `select variant_id, event, occurred_at, reserved_before as before, change, reserved_after as after
       from reservation_history where sales_order_id = $1 order by occurred_at`,
    [orderId],
  );

/** journal_entry_id: tutarı sıfır olan hakedişin fişi yoktur. */
export type ReceivableTrace = {
  journal_entry_id: number | null;
  payout_id: number | null;
  kind: JournalKind;
  before: string;
  change: string;
  after: string;
};

export const traceReceivable = (orderId: number) =>
  query<ReceivableTrace>(
    `select journal_entry_id, payout_id, kind, before, change, after
       from receivable_history where sales_order_id = $1 order by occurred_at, journal_entry_id`,
    [orderId],
  );

export type Profit = {
  net_sales: string;
  product_cost: string;
  commission: string;
  shipping: string;
  profit: string;
};

/** Kâr yalnızca cost.view izni olan rol için sorgulanır. */
export const getOrderProfit = (orderId: number) =>
  queryOne<Profit>(
    "select net_sales, product_cost, commission, shipping, profit from sales_order_profit where sales_order_id = $1",
    [orderId],
  );

export type BankAmounts = { gross: string; commission: string; shipping: string; withholding: string; payable: string };

export const getOrderBank = (orderId: number) =>
  queryOne<BankAmounts>(
    "select gross, commission, shipping, withholding, payable from sales_order_bank where sales_order_id = $1",
    [orderId],
  );

export type OrderReturn = {
  id: number;
  reason: ReturnReason;
  received_at: Date;
  actor: Role;
  person: string | null;
  items: { label: string; quantity: number; is_damaged: boolean }[];
};

export const listOrderReturns = (orderId: number) =>
  query<OrderReturn>(
    `select r.id, r.reason, r.received_at, r.actor, ${personOf("r")},
            json_agg(json_build_object('label', variant_label(sl.variant_id), 'quantity', l.quantity,
                                       'is_damaged', l.is_damaged) order by l.id) as items
       from returns r
       join return_lines l on l.return_id = r.id
       join sales_order_lines sl on sl.id = l.sales_order_line_id
      where r.sales_order_id = $1
      group by r.id order by r.id`,
    [orderId],
  );

export type WaitlistRow = {
  id: number;
  customer: string;
  city: string;
  variant_id: number;
  product_id: number;
  label: string;
  quantity: number;
  status: "waiting" | "notified";
  created_at: Date;
  waiting_days: number;
  available: number;
  is_ready: boolean;
  is_covered: boolean;
};

const waitlistSql = `
  select w.id, cu.name as customer, cu.city, w.variant_id, v.product_id, variant_label(w.variant_id) as label,
         w.quantity, w.status, w.created_at, 
         (now() at time zone 'Europe/Istanbul')::date - (w.created_at at time zone 'Europe/Istanbul')::date as waiting_days,
         w.available, w.is_ready, w.is_covered
    from waitlist_queue w
    join customers cu on cu.id = w.customer_id
    join product_variants v on v.id = w.variant_id`;

/** Stoku gelenler üstte, her ürünün içinde en eski bekleyen önce. */
export const listWaitlist = () =>
  query<WaitlistRow>(`${waitlistSql} order by w.is_ready desc, label, w.created_at, w.id`);

/** Mal kabul ekranında: bu siparişle gelen ürünler için haber bekleyenler. */
export const listReadyForPurchaseOrder = (purchaseOrderId: number) =>
  query<WaitlistRow>(
    `${waitlistSql}
      where w.is_ready
        and w.variant_id in (
          select variant_id from purchase_order_line_status where purchase_order_id = $1 and received > 0)
      order by label, w.created_at, w.id`,
    [purchaseOrderId],
  );

export type ClosedWaitlistRow = {
  id: number;
  customer: string;
  city: string;
  label: string;
  quantity: number;
  created_at: Date;
  sales_order_id: number | null;
};

export const listClosedWaitlist = () =>
  query<ClosedWaitlistRow>(
    `select w.id, cu.name as customer, cu.city, variant_label(w.variant_id) as label, w.quantity,
            w.created_at, w.sales_order_id
       from waitlist_entries w join customers cu on cu.id = w.customer_id
      where w.status in ('ordered', 'cancelled') order by w.id desc limit 10`,
  );
