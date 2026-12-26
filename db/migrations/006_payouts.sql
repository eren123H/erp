-- Hakediş ve mizan.

-- Ödenmesi beklenen siparişler (+) ve iadeler (−).
-- Sipariş teslim edilince, iade ise siparişi hakedişe girebiliyorsa listeye çıkar.
create view payout_due_items as
select o.channel_id, o.id as sales_order_id, null::integer as return_id,
       coalesce(o.completed_at, o.shipped_at) as occurred_at,
       a.gross, a.commission, a.shipping_fee as shipping, a.withholding,
       a.payable as net
  from sales_orders o
  join sales_order_amounts a on a.sales_order_id = o.id
 where o.status in ('completed', 'returned')
   and not exists (select 1 from payout_lines p where p.sales_order_id = o.id)
union all
select o.channel_id, null, r.id, r.received_at,
       -a.gross, -a.commission, a.shipping_fee, -a.withholding,
       -a.gross + a.commission - a.shipping_fee + a.withholding
  from returns r
  join return_amounts a on a.return_id = r.id
  join sales_orders o on o.id = r.sales_order_id
 where o.status in ('completed', 'returned')
   and not exists (select 1 from payout_lines p where p.return_id = r.id);

create view payout_due as
select channel_id, count(*)::integer as item_count, sum(net) as expected
  from payout_due_items
 group by channel_id;

-- Yatan parayı kaydeder. p_expected ekranda görünen tutardır; o arada yeni sipariş
-- teslim edildiyse tutar değişmiştir ve kullanıcı yeni listeyi görmeden kaydedemez.
-- Eksik yatan kısım 120 Alıcılar'da açık kalır.
create function create_payout(
  p_channel_id integer, p_paid numeric, p_expected numeric,
  p_actor actor_role, p_at timestamptz default now()
) returns integer
language plpgsql as $$
declare
  v_payout_id integer;
  v_channel text;
  t record;
begin
  select name into v_channel from channels where id = p_channel_id for update;
  if v_channel is null then
    raise exception 'Satış kanalı bulunamadı.';
  end if;
  if p_paid is null or p_paid <> round(p_paid, 2) then
    raise exception 'Yatan tutar geçerli değil.';
  end if;

  insert into payouts (channel_id, paid_at, expected_amount, paid_amount, actor)
  values (p_channel_id, p_at, 0, p_paid, p_actor) returning id into v_payout_id;
  insert into payout_lines (payout_id, sales_order_id, return_id, gross, commission, shipping, withholding)
  select v_payout_id, sales_order_id, return_id, gross, commission, shipping, withholding
    from payout_due_items where channel_id = p_channel_id
   order by occurred_at;

  select count(*) as items, sum(net) as net, sum(commission + shipping) as fees, sum(withholding) as withholding
    into t from payout_lines where payout_id = v_payout_id;
  if t.items = 0 then
    raise exception '% için ödenmeyi bekleyen sipariş yok.', v_channel;
  end if;
  if p_expected is distinct from t.net then
    raise exception 'Beklenen tutar değişti. Listeyi yeniden kontrol edip kaydedin.';
  end if;
  -- Hakediş silinemediği için yazım hatası burada yakalanır.
  if p_paid < 0 and t.net >= 0 then
    raise exception 'Yatan tutar eksi olamaz.';
  elsif p_paid > 0 and t.net < 0 then
    raise exception 'İadeler satışlardan fazla, bu hakedişte pazaryerine borç var. Tutarı eksi girin.';
  elsif abs(p_paid) > 10 * abs(t.net) then
    raise exception 'Yatan tutar beklenenin 10 katından fazla. Virgülün yerini kontrol edin.';
  end if;
  update payouts set expected_amount = t.net where id = v_payout_id;

  perform post_journal('payout', format('Hakediş, %s', v_channel), p_actor, p_at,
    array['102', '193', '320', '120'],
    array[p_paid, t.withholding, t.fees, -(p_paid + t.withholding + t.fees)],
    p_payout_id => v_payout_id);
  return v_payout_id;
end $$;

-- İz ekranındaki "Alacak" satırları: siparişin 120 Alıcılar'daki izi. Kargolanınca
-- açılır, iadede azalır, hakediş gelince kapanır. Eksik yatan tutar siparişe değil
-- hakedişe yazılır, o yüzden burada görünmez.
create view receivable_history as
with changes as (
  select e.sales_order_id, e.id as journal_entry_id, null::integer as payout_id,
         e.kind, e.occurred_at, sum(l.debit - l.credit) as change
    from journal_entries e
    join journal_lines l on l.journal_entry_id = e.id and l.account_code = '120'
   where e.sales_order_id is not null
   group by e.id
  union all
  select coalesce(p.sales_order_id, r.sales_order_id), e.id, e.payout_id,
         e.kind, e.occurred_at, -sum(p.gross)
    from payout_lines p
    join journal_entries e on e.payout_id = p.payout_id
    left join returns r on r.id = p.return_id
   group by coalesce(p.sales_order_id, r.sales_order_id), e.id
)
select *, sum(change) over running - change as before, sum(change) over running as after
  from changes
window running as (partition by sales_order_id order by journal_entry_id);

-- Mizan: bütün hesapların borç ve alacak toplamları. İki sütun eşit olmalıdır.
create view trial_balance as
select a.code, a.name,
       sum(l.debit) as debit,
       sum(l.credit) as credit,
       greatest(sum(l.debit) - sum(l.credit), 0) as debit_balance,
       greatest(sum(l.credit) - sum(l.debit), 0) as credit_balance
  from accounts a
  join journal_lines l on l.account_code = a.code
 group by a.code, a.name;
