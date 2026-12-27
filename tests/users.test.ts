import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, test } from "vitest";
import { hashPassword, passwordProblem, temporaryPassword, verifyPassword } from "@/lib/password.mjs";
import { resetDemo } from "../scripts/migrate.mjs";
import { markDemo, testDb } from "./helpers";
import { newUser } from "./session-helpers";

// Gerçek kurulum: demo değil. Kurallar burada veritabanının kendisinde denenir, ekranlar sign-in.test.ts'te.
const db = testDb();
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest();
const token = () => sha256(randomBytes(32));

type Attempt = { user_id: number | null; password_hash: string | null; attempt_key: string; wait_seconds: number };
const attempt = async (username: string, device: Buffer | null = null) =>
  (await db.rows<Attempt>("select * from begin_sign_in($1, $2)", [username, device]))[0];
const open = (user: number, hash: string, key: string, session = token(), device: Buffer | null = null) =>
  db.value<boolean>("select open_session($1, $2, $3, $4, $5)", [user, hash, key, session, device]);
const find = async (session: Buffer) => (await db.rows("select * from find_session($1)", [session]))[0];
const count = (table: string) => db.value<number>(`select count(*)::int from ${table}`);

describe("şifre özeti", () => {
  test("doğru şifreyi tanır, yanlışını tanımaz; özetten şifre okunmaz", async () => {
    const stored = await hashPassword("yağmurlu salı kahvesi");
    expect(stored).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(stored).not.toContain("salı");
    expect(await verifyPassword("yağmurlu salı kahvesi", stored)).toBe(true);
    expect(await verifyPassword("yağmurlu salı kahvesI", stored)).toBe(false);
    // Aynı şifrenin iki özeti farklıdır; iki kişinin şifresi aynıysa veritabanından anlaşılmaz.
    expect(await hashPassword("yağmurlu salı kahvesi")).not.toBe(stored);
  });

  test("harfi iki parça yazan klavyeyle ve kopyalarken kalan boşlukla da aynı şifredir", async () => {
    const stored = await hashPassword("çok güzel bir gün");
    expect(await verifyPassword(" çok güzel bir gün\n".normalize("NFD"), stored)).toBe(true);
    // Mesajlaşma programından yapıştırınca araya giren, ekranda görünmeyen karakterler.
    expect(await verifyPassword("\u200Bçok güzel\u2060 bir gün\0", stored)).toBe(true);
    expect(await verifyPassword("çok güzel bir gün", await hashPassword("çok gü\u00ADzel bir gün"))).toBe(true);
  });

  test("kayıtlı olmayan kişide de aynı sürede hesap yapılır, sonuç hep yanlıştır", async () => {
    const stored = await hashPassword("yağmurlu salı kahvesi");
    const time = async (hash: string | null) => {
      const start = performance.now();
      expect(await verifyPassword("başka bir cümle yazdım", hash)).toBe(false);
      return performance.now() - start;
    };
    const [known, unknown] = [await time(stored), await time(null)];
    expect(unknown).toBeGreaterThan(known / 3);
  });

  test("kısa, çok bilinen ya da kullanıcı adını içeren şifre reddedilir", () => {
    expect(passwordProblem("kısa şifre", "ayse")).toMatch(/en az 15/);
    expect(passwordProblem("a".repeat(5) + " bcde ".repeat(40), "ayse")).toMatch(/en fazla 200/);
    for (const known of ["123456789012345", "passwordpassword", "Şifre123Şifre123", "aaaaaaaaaaaaaaaa", "qwertyuiopasdfgh",
      "abcabcabcabcabcabc", "Dokuzuncu Kulvar 2026", "yonetici-parola-1", "1qaz2wsx3edc4rfv", "111122223333444", "sifre1234567890!"]) {
      expect(passwordProblem(known, "ayse"), known).toMatch(/çok bilinen/);
    }
    expect(passwordProblem("bu cümlede AYŞE geçiyor", "ayşe")).toMatch(/Kullanıcı adınız/);
    expect(passwordProblem("bu cümlede ayse.k geçiyor", "Ayse.K")).toMatch(/Kullanıcı adınız/);
    // Simgeleri atılınca bir iki harf kalan adda her cümle "adınız geçiyor" diye geri çevrilmesin.
    for (const short of ["a--", "e.k", "_._"]) expect(passwordProblem("kırmızı çiçek topladım", short), short).toBeNull();
    expect(passwordProblem("burada e.k yazıyor işte", "e.k")).toMatch(/Kullanıcı adınız/);
    for (const good of ["yağmurlu salı kahvesi", "üç kırmızı krampon", "mavi top 42 numara", "Zr7!pq9Lm2#xv4Tb"]) {
      expect(passwordProblem(good, "ayse"), good).toBeNull();
    }
  });

  test("geçici şifre her seferinde farklıdır, kurala uyar, karışan harf içermez", () => {
    const made = Array.from({ length: 50 }, temporaryPassword);
    expect(new Set(made).size).toBe(50);
    for (const password of made) {
      expect(password).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
      expect(password).not.toMatch(/[ilo01]/);
      expect(passwordProblem(password, "ayse")).toBeNull();
    }
  });
});

describe("kullanıcı kaydı", () => {
  test("kullanıcı adı yazılışı farklı olsa da tektir", async () => {
    await newUser(db, ["sales"], { username: "ilknur" });
    await expect(newUser(db, ["sales"], { username: "İLKNUR" })).rejects.toThrow(/users_username_key/);
  });

  test("bozuk ad, boş rol, sistem rolü ve açık yazılmış şifre girmez", async () => {
    await expect(newUser(db, ["sales"], { username: "a b" })).rejects.toThrow(/check/);
    await expect(newUser(db, ["sales"], { username: "ab" })).rejects.toThrow(/check/);
    await expect(newUser(db, [])).rejects.toThrow(/check/);
    await expect(newUser(db, ["system" as "admin"])).rejects.toThrow(/check/);
    await expect(newUser(db, ["sales"], { passwordHash: "açık şifre" })).rejects.toThrow(/check/);
  });

  test("hesap silinmez, tablo da boşaltılamaz", async () => {
    const id = await newUser(db, ["sales"]);
    await expect(db.rows("delete from users where id = $1", [id])).rejects.toThrow("Hesap silinmez, kapatılır.");
    await expect(db.rows("truncate users cascade")).rejects.toThrow("Hesap silinmez, kapatılır.");
  });
});

describe("son yönetici", () => {
  const close = (id: number) => db.rows("update users set is_active = false where id = $1", [id]);

  test("kapatılamaz, yöneticiliği alınamaz; ikinci yönetici varken olur", async () => {
    const first = await newUser(db, ["admin", "accounting"]);
    await expect(close(first)).rejects.toThrow(/Son yönetici/);
    await expect(db.rows("update users set roles = '{sales}' where id = $1", [first])).rejects.toThrow(/Son yönetici/);
    await db.rows("update users set roles = '{admin}', name = 'Yeni ad' where id = $1", [first]);
    const second = await newUser(db, ["admin"]);
    await close(first);
    await expect(close(second)).rejects.toThrow(/Son yönetici/);
    // Kapalı yönetici sayılmaz, kapalı hesabın rolü değişebilir.
    await db.rows("update users set roles = '{sales}' where id = $1", [first]);
  });

  test("şifresini henüz belirlememiş yönetici sayılmaz; hiç girmezse içeride yönetici kalmazdı", async () => {
    await db.rows("update users set is_active = true, roles = '{admin}'");
    const [first, ...others] = (await db.rows<{ id: number }>("select id from users order by id")).map((row) => row.id);
    for (const id of others) await close(id);
    const second = await newUser(db, ["admin"]);
    await db.rows("update users set password_expires_at = now() + interval '24 hours' where id = $1", [second]);
    await expect(close(first)).rejects.toThrow(/Son yönetici.*şifresini belirlemiş/);
    await db.rows("update users set password_expires_at = null where id = $1", [second]);
    await close(first);
  });

  test("biri ötekinin şifresini sıfırlarken öteki onu kapatırsa yalnızca biri olur", async () => {
    await db.rows("update users set is_active = true, password_expires_at = null, roles = '{admin}'");
    const [first, second, ...others] = (await db.rows<{ id: number }>("select id from users order by id")).map((row) => row.id);
    for (const id of others) await close(id);
    const other = await db.pool.connect();
    try {
      await other.query("begin");
      await other.query("update users set password_hash = 'scrypt$gecici', password_expires_at = now() + interval '1 day' where id = $1", [second]);
      const closing = close(first).then(() => "kapandı", (error: Error) => error.message);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await other.query("commit");
      expect(await closing).toMatch(/Son yönetici/);
    } finally {
      other.release();
    }
    await db.rows("update users set password_expires_at = null");
  });

  test("aynı anda gelen iki istek ikisini birden kapatamaz", async () => {
    await newUser(db, ["admin"]);
    for (let round = 0; round < 10; round++) {
      await db.rows("update users set is_active = true where 'admin' = any(roles)");
      const admins = await db.rows<{ id: number }>("select id from users where is_active and 'admin' = any(roles)");
      const results = await Promise.allSettled(admins.map(({ id }) => close(id)));
      expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
      expect(await db.value("select count(*)::int from users where is_active and 'admin' = any(roles)")).toBe(1);
    }
  });
});

describe("yanlış deneme", () => {
  test("beş denemeden sonra bekletir; büyük harfle yazmak sayacı sıfırlamaz", async () => {
    await newUser(db, ["sales"], { username: "Ömer" });
    for (const username of ["ömer", "ÖMER", "Ömer", "ömer", "ömer"]) expect((await attempt(username)).wait_seconds).toBe(0);
    const blocked = await attempt("ömer");
    expect(blocked.wait_seconds).toBeGreaterThan(50);
    expect(blocked.wait_seconds).toBeLessThanOrEqual(60);
    // Beklemedeyken özet hiç verilmez, dolayısıyla şifre denenemez.
    expect(blocked).toMatchObject({ user_id: null, password_hash: null });
  });

  test("bekleme uzar, 15 dakikada durur; bir gün denenmezse baştan başlar", async () => {
    const { attempt_key } = await attempt("yok.boyle.biri");
    const minutes = [];
    await db.rows("update sign_in_attempts set failures = 4 where attempt_key = $1", [attempt_key]);
    for (let round = 0; round < 7; round++) {
      expect((await attempt("yok.boyle.biri")).wait_seconds).toBe(0);
      minutes.push(Math.ceil((await attempt("yok.boyle.biri")).wait_seconds / 60));
      await db.rows("update sign_in_attempts set blocked_until = now() where attempt_key = $1", [attempt_key]);
    }
    expect(minutes).toEqual([1, 2, 4, 8, 15, 15, 15]);
    await db.rows("update sign_in_attempts set last_at = now() - interval '25 hours' where attempt_key = $1", [attempt_key]);
    for (let round = 0; round < 5; round++) expect((await attempt("yok.boyle.biri")).wait_seconds).toBe(0);
  });

  test("aynı anda yüz istek gelse de yalnızca beşi şifre deneyebilir", async () => {
    const id = await newUser(db, ["sales"], { username: "kalabalik" });
    const all = await Promise.all(Array.from({ length: 100 }, () => attempt("kalabalik")));
    expect(all.filter((one) => one.user_id === id)).toHaveLength(5);
  });

  test("sayaç o anda silinse de sırada bekleyen denemeler sayılır", async () => {
    await db.rows("insert into sign_in_attempts (attempt_key, failures) values ('sirada', 4)");
    const holder = await db.pool.connect();
    try {
      await holder.query("begin");
      await holder.query("select 1 from sign_in_attempts where attempt_key = 'sirada' for update");
      const waiting = Array.from({ length: 7 }, () => db.value<number>("select count_attempt('sirada')"));
      await new Promise((resolve) => setTimeout(resolve, 150));
      await holder.query("delete from sign_in_attempts where attempt_key = 'sirada'");
      await holder.query("commit");
      const waits = await Promise.all(waiting);
      expect(waits.filter((seconds) => seconds === 0)).toHaveLength(5);
      expect(await db.value("select failures from sign_in_attempts where attempt_key = 'sirada'")).toBe(5);
    } finally {
      holder.release();
    }
  });

  test("kayıtlı olmayan ve kapalı hesap, kayıtlı olandan ayırt edilmez", async () => {
    const id = await newUser(db, ["sales"], { username: "ayrilan" });
    await db.rows("update users set is_active = false where id = $1", [id]);
    for (const username of ["ayrilan", "hic.olmadi"]) {
      for (let round = 0; round < 5; round++) {
        expect(await attempt(username)).toMatchObject({ user_id: null, password_hash: null, wait_seconds: 0 });
      }
      expect((await attempt(username)).wait_seconds).toBeGreaterThan(50);
    }
  });

  test("daha önce giriş yapmış tarayıcı ayrı sayılır, başkasının cihazıyla geçilmez", async () => {
    const [mine, theirs] = [token(), token()];
    const id = await newUser(db, ["sales"], { username: "telefonlu" });
    const other = await newUser(db, ["sales"], { username: "komsu" });
    const first = await attempt("telefonlu");
    expect(await open(id, first.password_hash!, first.attempt_key, token(), mine)).toBe(true);
    const neighbour = await attempt("komsu");
    expect(await open(other, neighbour.password_hash!, neighbour.attempt_key, token(), theirs)).toBe(true);

    // Saldırgan adı bilir ve sayacı doldurur.
    for (let round = 0; round < 6; round++) await attempt("telefonlu");
    expect((await attempt("telefonlu")).wait_seconds).toBeGreaterThan(0);
    expect((await attempt("telefonlu", theirs)).wait_seconds).toBeGreaterThan(0);
    expect((await attempt("telefonlu", token())).wait_seconds).toBeGreaterThan(0);
    expect(await attempt("telefonlu", mine)).toMatchObject({ user_id: id, wait_seconds: 0 });
    // O tarayıcının da kendi sayacı vardır.
    for (let round = 0; round < 4; round++) expect((await attempt("telefonlu", mine)).wait_seconds).toBe(0);
    expect((await attempt("telefonlu", mine)).wait_seconds).toBeGreaterThan(0);
  });

  test("aynı bilgisayarı kullanan iki kişinin denemeleri karışmaz", async () => {
    const shared = token();
    for (const username of ["ortak.bir", "ortak.iki"]) {
      const id = await newUser(db, ["sales"], { username });
      const { password_hash, attempt_key } = await attempt(username, shared);
      expect(await open(id, password_hash!, attempt_key, token(), shared)).toBe(true);
    }
    for (let round = 0; round < 6; round++) await attempt("ortak.bir", shared);
    expect((await attempt("ortak.bir", shared)).wait_seconds).toBeGreaterThan(0);
    expect((await attempt("ortak.iki", shared)).wait_seconds).toBe(0);
  });

  test("kullanıcı adı kutusuna yanlışlıkla yazılan şifre veritabanında kalmaz", async () => {
    await attempt("yagmurlu sali kahvesi");
    expect(await db.value("select count(*)::int from sign_in_attempts where attempt_key ilike '%yagmur%'")).toBe(0);
  });
});

describe("oturum", () => {
  async function signedIn(roles: Parameters<typeof newUser>[1] = ["sales"]) {
    const id = await newUser(db, roles);
    const [{ username }] = await db.rows<{ username: string }>("select username from users where id = $1", [id]);
    const { password_hash, attempt_key } = await attempt(username);
    const session = token();
    expect(await open(id, password_hash!, attempt_key, session)).toBe(true);
    return { id, username, session, hash: password_hash! };
  }

  test("başarılı giriş sayacı siler, oturum kişiyi ve güncel rollerini verir", async () => {
    const { id, username, session } = await signedIn(["sales", "warehouse"]);
    expect(await find(session)).toMatchObject({ user_id: id, username, roles: ["sales", "warehouse"], must_change_password: false });
    for (let round = 0; round < 5; round++) expect((await attempt(username)).wait_seconds).toBe(0);
    await db.rows("update users set roles = '{warehouse}' where id = $1", [id]);
    expect(await find(session)).toMatchObject({ roles: ["warehouse"] });
  });

  test("uydurma anahtar oturum açmaz", async () => {
    expect(await find(token())).toBeUndefined();
  });

  test("yedi gün kullanılmayan ve otuz günü dolan oturum kapanır", async () => {
    const age = (session: Buffer, used: string, created: string) => db.rows(
      `update user_sessions set last_used_at = now() - interval '${used}', created_at = now() - interval '${created}' where token_hash = $1`, [session]);
    const { session } = await signedIn();
    await age(session, "6 days 23 hours", "29 days 23 hours");
    expect(await find(session)).toBeDefined();
    // Kullanınca yedi gün baştan başlar, otuz gün uzamaz.
    expect(await db.value("select last_used_at > now() - interval '1 minute' from user_sessions where token_hash = $1", [session])).toBe(true);
    expect(await db.value("select created_at < now() - interval '29 days' from user_sessions where token_hash = $1", [session])).toBe(true);
    await age(session, "7 days 1 hour", "8 days");
    expect(await find(session)).toBeUndefined();
    await age(session, "1 minute", "30 days 1 hour");
    expect(await find(session)).toBeUndefined();
  });

  test("hesap kapanınca ve şifre değişince açık oturumları biter", async () => {
    const closed = await signedIn();
    await db.rows("update users set is_active = false where id = $1", [closed.id]);
    expect(await find(closed.session)).toBeUndefined();
    // Hesap yeniden açılınca eski oturum geri gelmez.
    await db.rows("update users set is_active = true where id = $1", [closed.id]);
    expect(await find(closed.session)).toBeUndefined();

    const changed = await signedIn();
    const other = await signedIn();
    await db.rows("update users set password_hash = 'scrypt$yeni' where id = $1", [changed.id]);
    expect(await find(changed.session)).toBeUndefined();
    expect(await find(other.session)).toBeDefined();
  });

  test("şifre doğrulanırken hesap kapanır ya da şifre değişirse oturum açılmaz", async () => {
    const { id, username, hash } = await signedIn();
    const { attempt_key } = await attempt(username);
    await db.rows("update users set password_hash = 'scrypt$arada' where id = $1", [id]);
    expect(await open(id, hash, attempt_key)).toBe(false);
    await db.rows("update users set is_active = false where id = $1", [id]);
    expect(await open(id, "scrypt$arada", attempt_key)).toBe(false);
    expect(await db.value("select count(*)::int from user_sessions where user_id = $1", [id])).toBe(0);
  });

  test("geçici şifreli hesap işaretlenir, süresi dolunca belli olur", async () => {
    const { id, username, session } = await signedIn();
    await db.rows("update users set password_expires_at = now() + interval '1 hour' where id = $1", [id]);
    expect(await find(session)).toMatchObject({ must_change_password: true, is_password_expired: false });
    await db.rows("update users set password_expires_at = now() - interval '1 second' where id = $1", [id]);
    expect(await find(session)).toMatchObject({ must_change_password: true, is_password_expired: true });
    // Süresi dolan şifreyle yeni oturum da açılmaz.
    const again = await attempt(username);
    expect(again).toMatchObject({ user_id: id, is_password_expired: true });
    expect(await open(id, again.password_hash!, again.attempt_key)).toBe(false);
  });

  test("eski oturum, deneme ve cihaz kayıtları yeni girişte temizlenir", async () => {
    const { id } = await signedIn();
    const old = token();
    await db.rows("insert into user_sessions (token_hash, user_id, created_at) values ($1, $2, now() - interval '31 days')", [old, id]);
    await db.rows("insert into user_devices (token_hash, user_id, last_used_at) values ($1, $2, now() - interval '13 months')", [old, id]);
    await db.rows("insert into sign_in_attempts (attempt_key, failures, last_at) values ('eski', 3, now() - interval '2 days')");
    await signedIn();
    expect(await db.value("select count(*)::int from user_sessions where token_hash = $1", [old])).toBe(0);
    expect(await db.value("select count(*)::int from user_devices where token_hash = $1", [old])).toBe(0);
    expect(await db.value("select count(*)::int from sign_in_attempts where attempt_key = 'eski'")).toBe(0);
  });
});

describe("demo ile kullanıcı bir arada olmaz", () => {
  test("kullanıcı varken demo işareti açılamaz, db:demo da silemez", async () => {
    expect(await count("users")).toBeGreaterThan(0);
    expect(await count("products")).toBe(0);
    await expect(markDemo(db)).rejects.toThrow("içinde kayıt var");
    await expect(resetDemo(db.pool.options.connectionString)).rejects.toThrow("içinde kayıt var");
  });

  const demo = testDb();
  test("demoda kullanıcı eklenemez", async () => {
    await markDemo(demo);
    await expect(newUser(demo, ["admin"])).rejects.toThrow("Demoda kullanıcı açılmaz.");
    await demo.rows("update app_settings set is_demo = false");
  });

  test("ikisi aynı anda gelirse yalnızca biri olur", async () => {
    const [user, flag] = [await demo.pool.connect(), await demo.pool.connect()];
    try {
      await user.query("begin");
      await user.query("insert into users (username, name, roles, password_hash) values ('ilk', 'İlk', '{admin}', 'scrypt$x')");
      const marked = flag.query("update app_settings set is_demo = true").then(() => "oldu", (error: Error) => error.message);
      await new Promise((resolve) => setTimeout(resolve, 100));
      await user.query("commit");
      expect(await marked).toMatch(/içinde kayıt var/);
    } finally {
      user.release();
      flag.release();
    }
  });
});

describe("npm run user:admin", () => {
  const fresh = testDb();
  /** Komutu gerçekten çalıştırır; yanıtlar klavyeden yazılmış gibi satır satır gider. */
  function command(answers: string[], url = fresh.pool.options.connectionString!) {
    return new Promise<{ code: number | null; output: string }>((resolve) => {
      const child = spawn(process.execPath, ["scripts/user-admin.mjs"], { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
      let output = "";
      child.stdout.on("data", (chunk) => (output += chunk));
      child.stderr.on("data", (chunk) => (output += chunk));
      child.on("close", (code) => resolve({ code, output }));
      child.stdin.end(answers.map((answer) => `${answer}\n`).join(""));
    });
  }
  const phrase = "yağmurlu salı kahvesi";
  let admin: { id: number; password_hash: string };

  test("ilk yöneticiyi açar, hangi veritabanına yazdığını söyler, şifreyi göstermez", async () => {
    const { code, output } = await command(["patron", "Deniz K.", phrase, phrase]);
    expect(output).toContain(await fresh.value<string>("select current_database()"));
    expect(output).not.toContain(phrase);
    expect(output).not.toContain("erp:erp");
    expect(code).toBe(0);
    [admin] = await fresh.rows("select id, name, roles, password_hash, password_expires_at from users");
    expect(admin).toMatchObject({ name: "Deniz K.", roles: "{admin}", password_expires_at: null });
    expect(await verifyPassword(phrase, admin.password_hash)).toBe(true);
  });

  test("kötü şifre ya da tutmayan tekrar kabul edilmez", async () => {
    expect((await command(["ikinci", "İkinci", "123456789012345", phrase])).output).toMatch(/çok bilinen/);
    expect((await command(["ikinci", "İkinci", phrase, "başka bir cümle bu"])).output).toMatch(/aynı değil/);
    expect((await command(["a b", "İkinci"])).code).not.toBe(0);
    expect(await fresh.value("select count(*)::int from users")).toBe(1);
  });

  test("unutulan şifreyi yeniler, kapalı hesabı açar, yöneticiliği geri verir", async () => {
    const [helper] = await fresh.rows<{ id: number }>("insert into users (username, name, roles, password_hash) values ('yardimci', 'Yardımcı', '{sales}', 'scrypt$x') returning id");
    await fresh.rows("update users set is_active = false where id = $1", [helper.id]);
    expect((await command(["yardimci", "h"])).output).toMatch(/Hiçbir şey değişmedi/);
    expect((await command(["YARDIMCI", "e", phrase, phrase])).code).toBe(0);
    const [row] = await fresh.rows<{ password_hash: string }>("select is_active, roles, password_hash from users where id = $1", [helper.id]);
    expect(row).toMatchObject({ is_active: true, roles: "{sales,admin}" });
    expect(await verifyPassword(phrase, row.password_hash)).toBe(true);
  });

  test("bozuk adreste veritabanı şifresini ekrana basmaz, vazgeçince ilgisiz uyarı çıkmaz", async () => {
    // Şifresinde özel karakter olan, bir çizgisi düşmüş ya da başı kopyalanmamış adresler.
    const broken = [..."#/?"].map((sign) => `postgres://erp:cok${sign}gizli@127.0.0.1:1/erp`);
    for (const url of [...broken, "postgresql:/erp:gizli@127.0.0.1/erp", "postgresql:erp:gizli@127.0.0.1/erp", "erp:gizli@127.0.0.1/erp", "postgres://erp:2026/gizli@127.0.0.1:1/erp"]) {
      const { code, output } = await command([], url);
      expect(output).toMatch(/DATABASE_URL okunamadı|bağlanılamadı/);
      expect(output).not.toContain("gizli");
      expect(code).toBe(1);
    }
    const { output } = await command(["patron2"]);
    expect(output).toMatch(/Yarıda kesildi/);
    expect(output).not.toMatch(/TERMINATION/i);
  });

  test("demo veritabanında reddeder", async () => {
    const other = demoUrl;
    const { code, output } = await command(["patron", "Deniz", phrase, phrase], other());
    expect(output).toMatch(/demo/i);
    expect(code).not.toBe(0);
  });

  const marked = testDb();
  beforeAll(() => markDemo(marked));
  const demoUrl = () => marked.pool.options.connectionString!;
});
