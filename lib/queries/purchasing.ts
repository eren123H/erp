import "server-only";
import { query, queryOne } from "../db";
import type { PurchaseStatus } from "../labels";
import { listLimit } from "../params";
import type { Role } from "../permissions";
import { personOf } from "./changes";

export type PurchaseOrder = {
  id: number;
  supplier: string;
  ordered_at: Date;
  ordered: number;
  received: number;
  remaining: number;
  status: PurchaseStatus;
  /** KDV hariç toplam. Yalnızca maliyet gören rollere gösterilir. */
  net_total: string;
};

/** open_total: listeye sığmayanlar dahil, bütün siparişlerde gelmesi beklenen adet. */
export const listPurchaseOrders = () =>
  query<PurchaseOrder & { open_total: number }>(
    `select id, supplier, ordered_at, ordered, received, remaining, status, net_total,
            (sum(remaining) over ())::integer as open_total
       from purchase_order_summary order by (status = 'received'), id desc limit $1`,
    [listLimit],
  );

export const getPurchaseOrder = (id: number) =>
  queryOne<PurchaseOrder>(
    `select id, supplier, ordered_at, ordered, received, remaining, status, net_total
       from purchase_order_summary where id = $1`,
    [id],
  );

export type PurchaseOrderLine = {
  id: number;
  variant_id: number;
  product_id: number;
  label: string;
  quantity: number;
  received: number;
  remaining: number;
  unit_cost: string;
  /** Bekleyen kişi sayısı. Bekleyenleri göremeyen rol için hiç sorgulanmaz. */
  waiting?: number;
  /** Kalanın hepsi gelirse haber verileceklere yeni çıkacak kişi sayısı. */
  waiting_next?: number;
};

export const listPurchaseOrderLines = (orderId: number, withWaiting: boolean) =>
  query<PurchaseOrderLine>(
    `select l.id, l.variant_id, v.product_id, variant_label(l.variant_id) as label,
            l.quantity, l.received, l.remaining, l.unit_cost
            ${withWaiting ? ", w.waiting, w.waiting_next" : ""}
       from purchase_order_line_status l join product_variants v on v.id = l.variant_id
       ${withWaiting ? `cross join lateral (
         select count(*)::integer as waiting,
                count(*) filter (where not q.is_ready and q.available + l.remaining >= q.quantity)::integer as waiting_next
           from waitlist_queue q where q.variant_id = l.variant_id and q.status = 'waiting') w` : ""}
      where l.purchase_order_id = $1 order by l.id`,
    [orderId],
  );

export type Receipt = {
  id: number;
  received_at: Date;
  actor: Role;
  person: string | null;
  items: { label: string; quantity: number }[];
  journal_entry_id: number;
};

export const listReceipts = (orderId: number) =>
  query<Receipt>(
    `select r.id, r.received_at, r.actor, ${personOf("r")}, e.id as journal_entry_id,
            json_agg(json_build_object('label', variant_label(pl.variant_id), 'quantity', l.quantity) order by l.id) as items
       from goods_receipts r
       join goods_receipt_lines l on l.goods_receipt_id = r.id
       join purchase_order_lines pl on pl.id = l.purchase_order_line_id
       join journal_entries e on e.goods_receipt_id = r.id
      where r.purchase_order_id = $1
      group by r.id, e.id order by r.id desc`,
    [orderId],
  );

export const listSuppliers = () => query<{ id: number; name: string }>("select id, name from suppliers order by id");
