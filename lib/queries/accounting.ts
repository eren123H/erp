import "server-only";
import { query, queryOne } from "../db";
import type { JournalKind } from "../labels";
import type { Role } from "../permissions";
import { personOf } from "./changes";
import { listLimit, pageSize } from "../params";

export type Entry = {
  id: number;
  kind: JournalKind;
  description: string;
  occurred_at: Date;
  actor: Role | "system";
  person: string | null;
  total: string;
};

export async function listEntries(filter: { kind: string; page: number }) {
  const [rows, count] = await Promise.all([
    query<Entry>(
      `select e.id, e.kind, e.description, e.occurred_at, e.actor, ${personOf("e")},
              (select sum(l.debit) from journal_lines l where l.journal_entry_id = e.id) as total
         from journal_entries e
        where $1 = '' or e.kind::text = $1
        order by e.id desc limit $2 offset $3`,
      [filter.kind, pageSize, (filter.page - 1) * pageSize],
    ),
    queryOne<{ total: number }>(
      "select count(*)::integer as total from journal_entries where $1 = '' or kind::text = $1",
      [filter.kind],
    ),
  ]);
  return { rows, total: count!.total };
}

export type EntryDetail = Entry & {
  sales_order_id: number | null;
  payout_id: number | null;
  purchase_order_id: number | null;
  movement_id: number | null;
  variant_id: number | null;
  product_id: number | null;
};

export const getEntry = (id: number) =>
  queryOne<EntryDetail>(
    `select e.id, e.kind, e.description, e.occurred_at, e.actor, ${personOf("e")}, e.sales_order_id, e.payout_id,
            g.purchase_order_id, m.id as movement_id, m.variant_id, v.product_id,
            (select sum(l.debit) from journal_lines l where l.journal_entry_id = e.id) as total
       from journal_entries e
       left join goods_receipts g on g.id = e.goods_receipt_id
       left join stock_movements m on m.id = e.stock_movement_id
       left join product_variants v on v.id = m.variant_id
      where e.id = $1`,
    [id],
  );

export type EntryLine = { journal_entry_id: number; code: string; name: string; debit: string; credit: string };

export const listEntryLines = (entryId: number) =>
  query<EntryLine>(
    `select l.journal_entry_id, a.code, a.name, l.debit, l.credit
       from journal_lines l join accounts a on a.code = l.account_code
      where l.journal_entry_id = $1 order by l.id`,
    [entryId],
  );

export type OrderEntryLine = EntryLine & { kind: JournalKind };

/** İz ekranı: siparişten doğan bütün fişlerin satırları. */
export const listOrderEntryLines = (orderId: number) =>
  query<OrderEntryLine>(
    `select l.journal_entry_id, e.kind, a.code, a.name, l.debit, l.credit
       from journal_entries e
       join journal_lines l on l.journal_entry_id = e.id
       join accounts a on a.code = l.account_code
      where e.sales_order_id = $1 order by e.id, l.id`,
    [orderId],
  );

export type TrialBalanceRow = {
  code: string;
  name: string;
  debit: string;
  credit: string;
  debit_balance: string;
  credit_balance: string;
};

export const listTrialBalance = () =>
  query<TrialBalanceRow>("select code, name, debit, credit, debit_balance, credit_balance from trial_balance order by code");

export type TrialBalanceCheck = {
  debit: string;
  credit: string;
  debit_balance: string;
  credit_balance: string;
  is_balanced: boolean;
  goods_balance: string;
  stock_value: string;
  is_stock_matching: boolean;
};

/** Toplamlar ve iki sağlama: borç = alacak, 153 hesabı = depodaki malın değeri. */
export const getTrialBalanceCheck = () =>
  queryOne<TrialBalanceCheck>(
    `select t.*, t.debit = t.credit as is_balanced, g.goods_balance, s.stock_value,
            g.goods_balance = s.stock_value as is_stock_matching
       from (select coalesce(sum(debit), 0) as debit, coalesce(sum(credit), 0) as credit,
                    coalesce(sum(debit_balance), 0) as debit_balance, coalesce(sum(credit_balance), 0) as credit_balance
               from trial_balance) t,
            (select coalesce(sum(debit - credit), 0) as goods_balance from journal_lines where account_code = '153') g,
            (select coalesce(sum(stock_value), 0) as stock_value from variant_stock) s`,
  );

export type DueChannel = { channel_id: number; channel: string; item_count: number; expected: string };

export const listDueChannels = () =>
  query<DueChannel>(
    `select d.channel_id, c.name as channel, d.item_count, d.expected
       from payout_due d join channels c on c.id = d.channel_id order by c.id`,
  );

export type PayoutItem = {
  channel_id: number;
  sales_order_id: number;
  is_return: boolean;
  gross: string;
  commission: string;
  shipping: string;
  withholding: string;
  net: string;
};

export const listDueItems = () =>
  query<PayoutItem>(
    `select d.channel_id, coalesce(d.sales_order_id, r.sales_order_id) as sales_order_id,
            d.return_id is not null as is_return, d.gross, d.commission, d.shipping, d.withholding, d.net
       from payout_due_items d left join returns r on r.id = d.return_id
      order by d.channel_id, d.occurred_at`,
  );

export type Payout = {
  id: number;
  channel: string;
  paid_at: Date;
  item_count: number;
  expected_amount: string;
  paid_amount: string;
  difference: string;
};

const payoutSql = `
  select p.id, c.name as channel, p.paid_at, p.expected_amount, p.paid_amount, p.difference,
         (select count(*)::integer from payout_lines l where l.payout_id = p.id) as item_count
    from payouts p join channels c on c.id = p.channel_id`;

export const listPayouts = () => query<Payout>(`${payoutSql} order by p.id desc limit $1`, [listLimit]);

/** journal_entry_id: tutarı sıfır olan hakedişin fişi yoktur. */
export const getPayout = (id: number) =>
  queryOne<Payout & { actor: Role; person: string | null; journal_entry_id: number | null }>(
    `select x.*, p.actor, ${personOf("p")}, e.id as journal_entry_id
       from (${payoutSql} where p.id = $1) x
       join payouts p on p.id = x.id
       left join journal_entries e on e.payout_id = x.id`,
    [id],
  );

export const listPayoutItems = (payoutId: number) =>
  query<PayoutItem>(
    `select p.channel_id, coalesce(l.sales_order_id, r.sales_order_id) as sales_order_id,
            l.return_id is not null as is_return, l.gross, l.commission, l.shipping, l.withholding, l.net
       from payout_lines l
       join payouts p on p.id = l.payout_id
       left join returns r on r.id = l.return_id
      where l.payout_id = $1 order by l.id`,
    [payoutId],
  );
