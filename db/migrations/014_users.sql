-- Gerçek kurulumda şifreli giriş. Demoda bu tablolar boş kalır: ziyaretçi yalnızca rol seçer.
-- Şifrenin ve oturum anahtarının kendisi hiçbir tabloda yoktur, yalnızca özetleri vardır.

create table users (
  id integer generated always as identity primary key,
  username text not null check (username ~ '^[a-zA-Z0-9çğıöşüÇĞİÖŞÜ._-]{3,30}$'),
  name text not null check (length(trim(name)) between 2 and 60),
  roles actor_role[] not null check (cardinality(roles) > 0
    and roles <@ array['admin', 'sales', 'warehouse', 'accounting']::actor_role[]),
  password_hash text not null check (password_hash like 'scrypt$%'),  -- lib/password.mjs yazar
  password_expires_at timestamptz,    -- doluysa geçici şifredir: değiştirilene kadar hiçbir ekran açılmaz
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index users_username_key on users (same_key(username));

-- Çerezde rastgele anahtar, burada özeti (sha256) durur. Bu tabloyu okuyan biri oturum açamaz.
create table user_sessions (
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  user_id integer not null references users,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
create index on user_sessions (user_id);

-- Kişinin daha önce giriş yaptığı tarayıcılar. Yanlış denemeleri ayrı sayılır; yoksa kullanıcı adını
-- bilen herkes yanlış şifre yazıp durarak o kişiyi dışarıda tutabilirdi. Tek başına kapı açmaz.
create table user_devices (
  token_hash bytea not null check (octet_length(token_hash) = 32),
  user_id integer not null references users,       -- aynı bilgisayarı iki kişi kullanabilir
  last_used_at timestamptz not null default now(),
  primary key (token_hash, user_id)
);

create table sign_in_attempts (
  attempt_key text primary key,
  failures integer not null,
  blocked_until timestamptz not null default '-infinity',
  last_at timestamptz not null default now()
);
create index on sign_in_attempts (last_at);

-- -------------------------------------------------------------- Kullanıcı kuralları

create function guard_user() returns trigger
language plpgsql as $$
begin
  if tg_op in ('DELETE', 'TRUNCATE') then
    raise exception 'Hesap silinmez, kapatılır.';
  end if;
  if tg_op = 'INSERT' then
    -- Kilit: işaret aynı anda açılıyorsa hangisi önce biterse öteki onu görür.
    perform 1 from app_settings for share;
    if is_demo() then
      raise exception 'Demoda kullanıcı açılmaz.';
    end if;
    return new;
  end if;
  -- Geçici şifreli yönetici sayılmaz: 24 saat içinde girmezse içeride yönetici kalmazdı.
  if (old.is_active and 'admin' = any(old.roles) and old.password_expires_at is null)
     and not (new.is_active and 'admin' = any(new.roles) and new.password_expires_at is null) then
    -- Sıraya girilir; yoksa aynı anda gelen iki istek birbirinin yöneticisini görüp ikisini de kapatırdı.
    perform pg_advisory_xact_lock(hashtext('last_admin'));
    if not exists (select 1 from users where id <> new.id and is_active and 'admin' = any(roles) and password_expires_at is null) then
      raise exception 'Son yönetici kapatılamaz, yöneticiliği alınamaz, şifresi sıfırlanamaz. Önce, girip kendi şifresini belirlemiş başka bir yönetici olmalı.';
    end if;
  end if;
  return new;
end $$;

create trigger user_rules before insert or update or delete on users
  for each row execute function guard_user();
create trigger no_truncate before truncate on users
  for each statement execute function guard_user();

-- Kullanıcı adının deneme sayacı. Özet tutulur: ad kutusuna yanlışlıkla yazılan şifre tabloda okunmasın.
create function name_attempt_key(p_username text) returns text
language sql immutable as $$
  select 'name:' || encode(sha256(convert_to(same_key(p_username), 'UTF8')), 'hex')
$$;

-- Hesap kapanınca ya da şifre değişince açık bütün oturumlar biter; çalınan telefon böyle dışarıda kalır.
-- Eski şifrenin yanlış denemeleri de silinir: şifresini unutup beklemeye düşen, yenisiyle hemen girebilsin.
create function close_sessions() returns trigger
language plpgsql as $$
begin
  delete from user_sessions where user_id = new.id;
  if new.password_hash <> old.password_hash then
    delete from sign_in_attempts
     where attempt_key = name_attempt_key(new.username) or starts_with(attempt_key, format('device:%s:', new.id));
  end if;
  return null;
end $$;

create trigger close_sessions after update on users
  for each row when (not new.is_active or new.password_hash <> old.password_hash)
  execute function close_sessions();

-- 010'daki işlem aynı; kullanıcısı olan veritabanı da demo yapılamaz.
create or replace function guard_demo_flag() returns trigger
language plpgsql as $$
begin
  if new.is_demo and not is_demo() and (
       exists (select 1 from channels) or exists (select 1 from suppliers)
       or exists (select 1 from products) or exists (select 1 from customers)
       or exists (select 1 from users)) then
    raise exception 'Bu veritabanı demo yapılamaz, içinde kayıt var.';
  end if;
  return new;
end $$;

-- --------------------------------------------------------------------------- Giriş

-- Denemeyi şifreye bakılmadan önce sayar ve kaç saniye beklemek gerektiğini döndürür. 0: denenebilir.
-- Beşinci denemeden sonra 1, 2, 4, 8, sonra hep 15 dakika. Bir gün denenmeyen baştan başlar.
create function count_attempt(p_key text) returns integer
language plpgsql as $$
declare
  v_attempt sign_in_attempts;
begin
  delete from sign_in_attempts where last_at < now() - interval '1 day';
  -- Satır açılır ya da kilitlenir: aynı anda gelen yüz istek de tek tek sayılır. Tek komuttur; arada satır silinirse
  -- (şifre yenilenince olur) bekleyen istekler sayılmadan geçmesin.
  insert into sign_in_attempts (attempt_key, failures) values (p_key, 0)
    on conflict (attempt_key) do update set failures = sign_in_attempts.failures
    returning * into v_attempt;
  if v_attempt.blocked_until > now() then
    return ceil(extract(epoch from v_attempt.blocked_until - now()));
  end if;
  update sign_in_attempts
     set failures = v_attempt.failures + 1, last_at = now(),
         blocked_until = case when v_attempt.failures < 4 then blocked_until
           else now() + least(15, power(2, least(v_attempt.failures - 4, 4))) * interval '1 minute' end
   where attempt_key = p_key;
  return 0;
end $$;

-- Girişin ilk yarısı. Kayıtlı olmayan ve kapalı hesapta user_id ile password_hash boş gelir, gerisi aynıdır.
create function begin_sign_in(p_username text, p_device bytea,
  out user_id integer, out password_hash text, out is_password_expired boolean, out attempt_key text, out wait_seconds integer)
language plpgsql as $$
declare
  v_user users;
begin
  select * into v_user from users u where same_key(u.username) = same_key(p_username) and u.is_active;
  attempt_key := case
    when exists (select 1 from user_devices d where d.token_hash = p_device and d.user_id = v_user.id)
      then format('device:%s:%s', v_user.id, encode(p_device, 'hex'))
    else name_attempt_key(p_username) end;
  wait_seconds := count_attempt(attempt_key);
  if wait_seconds = 0 then
    user_id := v_user.id;
    password_hash := v_user.password_hash;
    is_password_expired := v_user.password_expires_at <= now();
  end if;
end $$;

-- İkinci yarısı: şifre doğru çıktı. Bu arada hesap kapandıysa ya da şifre değiştiyse oturum açılmaz.
create function open_session(p_user_id integer, p_password_hash text, p_attempt_key text, p_session bytea, p_device bytea)
returns boolean
language plpgsql as $$
begin
  perform 1 from users where id = p_user_id and is_active and password_hash = p_password_hash
     and (password_expires_at is null or password_expires_at > now()) for share;
  if not found then
    return false;
  end if;
  delete from sign_in_attempts where attempt_key = p_attempt_key;
  delete from user_sessions where last_used_at < now() - interval '7 days' or created_at < now() - interval '30 days';
  delete from user_devices where last_used_at < now() - interval '1 year';
  insert into user_sessions (token_hash, user_id) values (p_session, p_user_id);
  if p_device is not null then
    insert into user_devices (token_hash, user_id) values (p_device, p_user_id)
      on conflict (token_hash, user_id) do update set last_used_at = now();
  end if;
  return true;
end $$;

-- Çerezdeki anahtarın sahibi. Roller her istekte buradan okunur; değişen rol bir sonraki tıklamada geçerlidir.
-- Oturum 7 gün kullanılmazsa, en geç 30 günde kapanır. Son kullanım saatte en çok bir kez yazılır.
create function find_session(p_session bytea)
returns table (user_id integer, username text, name text, roles text[], must_change_password boolean, is_password_expired boolean)
language plpgsql as $$
begin
  update user_sessions s set last_used_at = now()
   where s.token_hash = p_session and s.last_used_at between now() - interval '7 days' and now() - interval '1 hour'
     and s.created_at > now() - interval '30 days';
  return query
  select u.id, u.username, u.name, u.roles::text[], u.password_expires_at is not null,
         coalesce(u.password_expires_at < now(), false)
    from user_sessions s join users u on u.id = s.user_id
   where s.token_hash = p_session and u.is_active
     and s.last_used_at > now() - interval '7 days' and s.created_at > now() - interval '30 days';
end $$;
