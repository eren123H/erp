import "server-only";
import { query } from "../db";
import type { OrderStatus } from "../labels";
import type { Role } from "../permissions";
import { listLimit } from "../params";

/** Kaydı yapan kişinin adı. Demoda ve kullanıcılardan önceki kayıtlarda boştur; o zaman rol gösterilir. */
export const personOf = (alias: string) => `(select u.name from users u where u.id = ${alias}.user_id) as person`;

export type Change = {
  id: number; changed_at: Date; record: string; field: string; old_value: string | null; new_value: string | null;
  person: string | null; role: Role | null;
};

/** Değişiklik defteri (015). recordId verilmezse tablodaki bütün kayıtların değişiklikleri gelir. */
export const listChanges = (table: "products" | "channels", recordId: number | null = null) =>
  query<Change>(
    `select l.id, l.changed_at, r.name as record, l.field, l.old_value, l.new_value, l.role, ${personOf("l")}
       from change_log l join ${table} r on r.id = l.record_id
      where l.table_name = $1 and ($2::integer is null or l.record_id = $2)
      order by l.id desc limit $3`,
    [table, recordId, listLimit],
  );

export type OrderStep = { status: OrderStatus; person: string | null; role: Role | null };

/** Siparişi onaylayan, kargolayan, kapatan ya da iptal eden. Siparişi açan sales_orders'tadır. */
export const listOrderSteps = (orderId: number) =>
  query<OrderStep>(
    `select l.new_value as status, l.role, ${personOf("l")}
       from change_log l
      where l.table_name = 'sales_orders' and l.record_id = $1 and l.field = 'status' order by l.id`,
    [orderId],
  );
