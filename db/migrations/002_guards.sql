-- Veritabanının kendi koruduğu kurallar. Uygulama kodu hata yapsa bile bunlar tutar.

-- Kural 2: stok hareketi ve fiş değiştirilmez, silinmez.
create function forbid_change() returns trigger
language plpgsql as $$
begin
  -- Tek istisna: demo verisinin gece başa dönmesi (reset_demo).
  if tg_op = 'TRUNCATE' and current_setting('erp.demo_reset', true) = 'on' then
    return null;
  end if;
  raise exception 'Bu kayıt değiştirilemez ve silinemez. Düzeltme ters kayıtla yapılır.';
end $$;

create trigger immutable before update or delete on stock_movements
  for each row execute function forbid_change();
create trigger immutable before update or delete on journal_entries
  for each row execute function forbid_change();
create trigger immutable before update or delete on journal_lines
  for each row execute function forbid_change();
create trigger no_truncate before truncate on stock_movements
  for each statement execute function forbid_change();
create trigger no_truncate before truncate on journal_entries
  for each statement execute function forbid_change();
create trigger no_truncate before truncate on journal_lines
  for each statement execute function forbid_change();

-- Fişe satır yalnızca fişi yazan işlemin içinde eklenir. Sonradan eklenen satır
-- dengeli bile olsa kayıtlı fişi değiştirmiş olurdu.
create function guard_entry_closed() returns trigger
language plpgsql as $$
begin
  if (select created_xid from journal_entries where id = new.journal_entry_id)
     is distinct from pg_current_xact_id() then
    raise exception 'Kayıtlı fişe satır eklenemez. Düzeltme ters kayıtla yapılır.';
  end if;
  return new;
end $$;

create trigger entry_closed before insert on journal_lines
  for each row execute function guard_entry_closed();

-- Kural 3: eldeki adet eksiye düşemez.
-- Varyant satırı kilitlenir; aynı ürüne gelen ikinci işlem birincinin bitmesini bekler.
create function guard_stock_level() returns trigger
language plpgsql as $$
declare
  v_on_hand integer;
  v_value numeric;
begin
  perform 1 from product_variants where id = new.variant_id for no key update;

  select coalesce(sum(quantity), 0), coalesce(sum(total_cost), 0)
    into v_on_hand, v_value
    from stock_movements where variant_id = new.variant_id;

  if v_on_hand + new.quantity < 0 then
    raise exception 'Stok yetersiz: eldeki % adet, çıkmak istenen % adet.',
      v_on_hand, -new.quantity;
  end if;
  -- Raf boşaldıysa malın değeri de sıfırlanmış olmalı.
  if v_on_hand + new.quantity = 0 and v_value + new.total_cost <> 0 then
    raise exception 'Stok bitti ama değeri sıfırlanmadı.' using errcode = 'data_exception';
  end if;
  return new;
end $$;

create trigger stock_level before insert on stock_movements
  for each row execute function guard_stock_level();

-- Kural 4: borç toplamı alacak toplamına eşit olmayan fiş kaydedilemez.
-- "deferred": kontrol, bütün satırlar yazıldıktan sonra işlem kapanırken yapılır.
create function guard_entry_balance() returns trigger
language plpgsql as $$
declare
  v_entry_id integer;
  v_lines integer;
  v_debit numeric;
  v_credit numeric;
begin
  if tg_table_name = 'journal_entries' then
    v_entry_id := new.id;
  else
    v_entry_id := new.journal_entry_id;
  end if;

  select count(*), sum(debit), sum(credit) into v_lines, v_debit, v_credit
    from journal_lines where journal_entry_id = v_entry_id;

  if v_lines = 0 then
    raise exception 'Fiş % kaydedilemedi: satırı yok.', v_entry_id;
  elsif v_debit <> v_credit then
    raise exception 'Fiş % kaydedilemedi: borç % ile alacak % eşit değil.',
      v_entry_id, v_debit, v_credit;
  end if;
  return null;
end $$;

create constraint trigger balanced after insert on journal_entries
  deferrable initially deferred
  for each row execute function guard_entry_balance();
create constraint trigger balanced after insert on journal_lines
  deferrable initially deferred
  for each row execute function guard_entry_balance();

-- Demo sınırı: site herkese açık, bir ziyaretçi binlerce kayıt açıp listeleri
-- yavaşlatamasın. Sayım eklemeyle aynı işlemdedir ve ekleyenler sıraya girer; yoksa
-- aynı anda gelen iki istek de eski sayıyı görüp geçerdi.
create function guard_demo_limit() returns trigger
language plpgsql as $$
declare
  v_total integer;
  v_limit integer;
  v_label text;
begin
  perform pg_advisory_xact_lock(hashtext('demo_limit'), hashtext(tg_table_name));
  if tg_table_name = 'product_variants' then
    v_limit := 500;
    v_label := 'varyant';
    select count(*) into v_total from product_variants;
  else
    v_limit := 200;
    v_label := 'bekleyen';
    select count(*) into v_total from waitlist_entries where status in ('waiting', 'notified');
  end if;
  if v_total > v_limit then
    raise exception 'Demoda en fazla % % olabilir. Eklenenler gece silinir, yarın yeniden deneyin.', v_limit, v_label;
  end if;
  return null;
end $$;

create trigger demo_limit after insert on product_variants
  for each statement execute function guard_demo_limit();
create trigger demo_limit after insert on waitlist_entries
  for each statement execute function guard_demo_limit();
