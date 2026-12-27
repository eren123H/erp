import { readdirSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { ActionResult, FormAction } from "@/lib/actions/run";
import { changePassword, signIn, signOut } from "@/lib/actions/session";
import { createUser, resetPassword, setUserActive, updateUser } from "@/lib/actions/users";
import { hashPassword } from "@/lib/password.mjs";
import { roles } from "@/lib/permissions";
import { getViewer } from "@/lib/session";
import { resetDemo } from "../scripts/migrate.mjs";
import { testDb } from "./helpers";
import { jar, newUser, signInAs } from "./session-helpers";

// Gerçek kurulum, tarayıcı gibi: çerezler jar'da durur, sayfalar ve işlemler doğrudan çağrılır.
vi.mock("next/headers", () => ({ cookies: async () => jar }));
vi.mock("next/cache", () => ({ refresh: () => {} }));
class Redirect extends Error {}
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Redirect(to); },
  notFound: () => { throw new Error("404"); },
  usePathname: () => "/", useRouter: () => ({}),
}));

const db = testDb();
const app = globalThis as unknown as { pool?: Pool };
const phrase = "yağmurlu salı kahvesi";
let admin: number;

const form = (fields: Record<string, string | number | string[]>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) for (const one of [value].flat()) data.append(key, String(one));
  return data;
};
const enter = (username: string, password: string) => signIn(null, form({ username, password }));
const roleOf = async () => (await getViewer())?.roles;
const go = async (work: () => unknown) => {
  try {
    await work();
    return "açıldı";
  } catch (error) {
    return error instanceof Redirect ? error.message : `hata: ${error}`;
  }
};

/** Bütün ekranlar ve indirilen dosyalar, klasörden okunur: yeni eklenen ekran da kendiliğinden denenir. */
const screens = ["app/(app)", "app"].flatMap((dir) =>
  readdirSync(dir, { recursive: dir !== "app", encoding: "utf8" })
    .filter((file) => /(^|\/)(page|layout)\.tsx$|(^|\/)route\.ts$/.test(file))
    .map((file) => path.join(dir, file))).filter((file) => !["app/layout.tsx", "app/page.tsx"].includes(file));

async function openScreen(file: string) {
  const screen = await import(path.resolve(file)) as Record<string, (props: unknown) => unknown>;
  const props = () => ({ params: Promise.resolve({ id: "1", slug: "returns" }), searchParams: Promise.resolve({}), children: null });
  return go(() => (screen.GET ?? screen.default)(props()));
}

let actions: Record<string, FormAction>;
beforeAll(async () => {
  process.env.DATABASE_URL = db.pool.options.connectionString;
  admin = await newUser(db, ["admin"], { username: "patron", name: "Deniz K.", passwordHash: await hashPassword(phrase) });
  actions = {
    ...(await import("@/lib/actions/stock")),
    ...(await import("@/lib/actions/purchasing")),
    ...(await import("@/lib/actions/sales")),
    ...(await import("@/lib/actions/accounting")),
    ...(await import("@/lib/actions/settings")),
    ...(await import("@/lib/actions/import")),
    ...(await import("@/lib/actions/users")),
  } as unknown as Record<string, FormAction>;
});
afterAll(() => app.pool?.end());
beforeEach(() => jar.values.clear());

describe("giriş", () => {
  test("doğru şifre içeri alır, çerezde yalnızca rastgele anahtar durur", async () => {
    expect(await enter("PATRON", phrase)).toMatchObject({ ok: true, href: "/dashboard" });
    expect(await getViewer()).toEqual({ userId: admin, name: "Deniz K.", roles: ["admin"], isDemo: false });
    expect([...jar.values.keys()].sort()).toEqual(["device", "session"]);
    expect(jar.values.get("session")).toMatch(/^[\w-]{43}$/);
    expect(jar.values.get("session")).not.toBe(jar.values.get("device"));
  });

  test("yanlış şifre, kayıtlı olmayan ad ve kapalı hesap aynı yanıtı alır", async () => {
    const id = await newUser(db, ["sales"], { username: "ayrilan", passwordHash: await hashPassword(phrase) });
    await db.rows("update users set is_active = false where id = $1", [id]);
    const message = "Kullanıcı adı ya da şifre yanlış.";
    for (const [username, password] of [["patron", "bambaşka bir cümle"], ["yok.boyle", phrase], ["ayrilan", phrase], ["patron", "x".repeat(5000)]]) {
      expect(await enter(username, password), username).toEqual({ ok: false, message });
    }
    expect(await enter("", "")).toEqual({ ok: false, message: "Kullanıcı adını ve şifreyi yazın." });
    expect(jar.values.size).toBe(0);
  });

  test("beş yanlıştan sonra bekletir; daha önce giriş yapmış tarayıcı girebilir", async () => {
    await newUser(db, ["sales"], { username: "hedef", passwordHash: await hashPassword(phrase) });
    await enter("hedef", phrase);
    const device = jar.values.get("device")!;
    jar.values.clear();
    for (let round = 0; round < 5; round++) expect((await enter("hedef", "yanlış bir cümle yazdım")).message).toMatch(/yanlış/);
    // Doğru şifre de beklemede denenmez; kayıtlı olmayan adda da aynı yanıt gelir.
    const wait = { ok: false, message: "Çok deneme oldu, 1 dakika sonra deneyin." };
    expect(await enter("hedef", phrase)).toEqual(wait);
    for (let round = 0; round < 5; round++) await enter("boyle.biri.yok", phrase);
    expect(await enter("boyle.biri.yok", phrase)).toEqual(wait);
    expect(jar.values.size).toBe(0);

    jar.values.set("device", device);
    expect(await enter("hedef", phrase)).toMatchObject({ ok: true });
    expect(jar.values.get("device")).toBe(device);
  });

  test("aşırı uzun ad ve şifre veritabanına hiç gitmez", async () => {
    const attempts = () => db.value<number>("select count(*)::int from sign_in_attempts");
    const before = await attempts();
    const wrong = { ok: false, message: "Kullanıcı adı ya da şifre yanlış." };
    const start = performance.now();
    expect(await enter("1.".repeat(450_000), phrase)).toEqual(wrong);
    expect(await enter("patron", "x".repeat(900_000))).toEqual(wrong);
    expect(performance.now() - start).toBeLessThan(300);
    expect(await attempts()).toBe(before);
  });

  test("aynı tarayıcıda yeniden girince önceki oturum kapanır", async () => {
    await enter("patron", phrase);
    const old = jar.values.get("session")!;
    await enter("patron", phrase);
    jar.values.set("session", old);
    expect(await getViewer()).toBeNull();
  });

  test("çıkış oturumu veritabanında da kapatır; kopyalanmış çerez işe yaramaz", async () => {
    const copied = await signInAs(db, admin);
    expect(await go(signOut)).toBe("/");
    expect(jar.values.has("session")).toBe(false);
    jar.values.set("session", copied);
    expect(await getViewer()).toBeNull();
  });

  test("rol değişikliği bir sonraki istekte geçerlidir", async () => {
    const id = await newUser(db, ["sales"]);
    await signInAs(db, id);
    expect(await roleOf()).toEqual(["sales"]);
    await db.rows("update users set roles = '{warehouse}' where id = $1", [id]);
    expect(await roleOf()).toEqual(["warehouse"]);
  });
});

describe("oturumu olmayan hiçbir şey açamaz", () => {
  /** Kapıyı zorlayan çerezler. Her biri bütün ekranlarda ve işlemlerde denenir. */
  const keys: Record<string, () => Promise<unknown>> = {
    "çerez yok": async () => {},
    "uydurma anahtar": async () => jar.set("session", "A".repeat(43)),
    "bozuk anahtar": async () => jar.set("session", "' or 1=1 --"),
    "rol çerezi": async () => roles.forEach((role) => jar.set("role", role)),
    "anahtarın özeti": async () => {
      await signInAs(db, admin);
      const hash = await db.value<Buffer>("select token_hash from user_sessions order by created_at desc limit 1");
      jar.set("session", hash.toString("base64url"));
    },
    "süresi geçmiş": async () => {
      await signInAs(db, admin);
      await db.rows("update user_sessions set created_at = now() - interval '31 days'");
    },
    "kapatılmış hesap": async () => {
      const id = await newUser(db, ["admin", "sales", "warehouse", "accounting"]);
      await db.rows("update users set is_active = false where id = $1", [id]);
      await signInAs(db, id);
    },
  };

  test("ekran listesi boş değil", () => {
    expect(screens.length).toBeGreaterThan(25);
    expect(Object.keys(actions).length).toBeGreaterThan(30);
  });

  for (const [name, take] of Object.entries(keys)) {
    test(`${name}: bütün ekranlar girişe yollar, bütün işlemler reddeder`, async () => {
      await take();
      for (const file of screens.filter((file) => !file.startsWith("app/api"))) expect(await openScreen(file), file).toBe("/");
      expect(await openScreen("app/password/page.tsx")).toBe("/");
      for (const [action, run] of Object.entries(actions)) {
        expect(await run(null, new FormData()), action).toEqual({ ok: false, message: "Oturumunuz kapanmış. Yeniden giriş yapın." });
      }
      expect(await changePassword(null, form({ current: phrase, next: "üç kırmızı krampon", again: "üç kırmızı krampon" })))
        .toEqual({ ok: false, message: "Oturumunuz kapanmış. Yeniden giriş yapın." });
    });
  }
});

describe("kullanıcılar", () => {
  const created = async (fields: { username: string; name?: string; roles: string[] }) => {
    const result = await createUser(null, form({ name: "Çalışan", ...fields })) as ActionResult;
    expect(result).toMatchObject({ ok: true, temporaryPassword: expect.any(String) });
    return { id: await db.value<number>("select id from users where username = $1", [fields.username]), password: result.temporaryPassword! };
  };

  test("yönetici kişi ekler; geçici şifreyle giren, değiştirene kadar hiçbir şey açamaz", async () => {
    await signInAs(db, admin);
    const { id, password } = await created({ username: "ayse", name: "Ayşe", roles: ["sales", "warehouse"] });
    expect(await db.value("select password_expires_at between now() + interval '23 hours' and now() + interval '24 hours' from users where id = $1", [id])).toBe(true);

    jar.values.clear();
    expect(await enter("ayse", password)).toMatchObject({ ok: true, href: "/password" });
    expect(await getViewer()).toBeNull();
    for (const file of screens.filter((file) => file.startsWith("app/(app)"))) expect(await openScreen(file), file).toBe("/password");
    for (const [action, run] of Object.entries(actions)) {
      expect(await run(null, new FormData()), action).toEqual({ ok: false, message: "Önce geçici şifrenizi değiştirin." });
    }
    expect(await openScreen("app/password/page.tsx")).toBe("açıldı");

    const change = (current: string, next: string, again = next) => changePassword(null, form({ current, next, again }));
    expect(await change("yanlış bir cümle bu", "üç kırmızı krampon")).toEqual({ ok: false, message: "Şu anki şifreniz yanlış." });
    expect(await change(password, "üç kırmızı krampon", "üç kırmızı krampom")).toMatchObject({ ok: false, message: expect.stringMatching(/iki yazılışı aynı değil/) });
    expect(await change(password, "kısa")).toMatchObject({ ok: false, message: expect.stringMatching(/en az 15/) });
    expect(await change(password, "ayse ile güzel günler")).toMatchObject({ ok: false, message: expect.stringMatching(/Kullanıcı adınız/) });
    // Kopyalarken gelen boşlukla ya da harfin başka yazılışıyla da aynı şifredir; yoksa yöneticinin bildiği şifre kalıcı olurdu.
    for (const same of [password, `${password} `, `\n${password}`, password.replace("-", "\uFF0D"), `${password}\0`, password.replace("-", "-\u200B")]) {
      expect(await change(password, same), JSON.stringify(same)).toMatchObject({ ok: false, message: expect.stringMatching(/eskisiyle aynı/) });
    }
    expect(await getViewer()).toBeNull();
    expect(await change(password, "üç kırmızı krampon")).toMatchObject({ ok: true, href: "/dashboard" });
    expect(await getViewer()).toMatchObject({ userId: id, name: "Ayşe", roles: ["sales", "warehouse"] });

    jar.values.clear();
    expect(await enter("ayse", password)).toMatchObject({ ok: false });
    expect(await enter("ayse", "üç kırmızı krampon")).toMatchObject({ ok: true });
  });

  test("süresi dolan geçici şifre işe yaramaz", async () => {
    await signInAs(db, admin);
    const { id, password } = await created({ username: "gecikti", roles: ["sales"] });
    await enter("gecikti", password);
    await db.rows("update users set password_expires_at = now() - interval '1 second' where id = $1", [id]);
    const expired = { ok: false, message: "Geçici şifrenin süresi dolmuş. Yöneticiden yenisini isteyin." };
    expect(await changePassword(null, form({ current: password, next: "üç kırmızı krampon", again: "üç kırmızı krampon" }))).toEqual(expired);
    jar.values.clear();
    expect(await enter("gecikti", password)).toEqual(expired);
    expect(jar.values.size).toBe(0);
  });

  test("şifresini değiştiren bu tarayıcıda kalır, öteki oturumları kapanır", async () => {
    const id = await newUser(db, ["sales"], { username: "iki.cihaz", passwordHash: await hashPassword(phrase) });
    const phone = await signInAs(db, id);
    const computer = await signInAs(db, id);
    expect(await changePassword(null, form({ current: phrase, next: "mavi top 42 numara", again: "mavi top 42 numara" }))).toMatchObject({ ok: true });
    expect(await roleOf()).toEqual(["sales"]);
    for (const old of [phone, computer]) {
      jar.values.set("session", old);
      expect(await getViewer()).toBeNull();
    }
  });

  test("şifre değiştirme ekranından da şifre tahmin edilemez", async () => {
    const id = await newUser(db, ["sales"], { username: "acik.kalan", passwordHash: await hashPassword(phrase) });
    await signInAs(db, id);
    const guess = () => changePassword(null, form({ current: "tahmin ettiğim cümle", next: "mavi top 42 numara", again: "mavi top 42 numara" }));
    for (let round = 0; round < 5; round++) expect((await guess()).message).toMatch(/yanlış/);
    expect((await guess()).message).toBe("Çok deneme oldu, 1 dakika sonra deneyin.");
  });

  test("sıfırlanan kişinin bütün oturumları kapanır, eski şifresi çalışmaz", async () => {
    const id = await newUser(db, ["sales"], { username: "unuttu", passwordHash: await hashPassword(phrase) });
    const stolen = await signInAs(db, id);
    await signInAs(db, admin);
    const result = await resetPassword(null, form({ id })) as ActionResult;
    expect(result).toMatchObject({ ok: true, temporaryPassword: expect.stringMatching(/^[a-z2-9-]{19}$/) });
    jar.values.set("session", stolen);
    expect(await getViewer()).toBeNull();
    jar.values.clear();
    expect(await enter("unuttu", phrase)).toMatchObject({ ok: false });
    expect(await enter("unuttu", result.temporaryPassword!)).toMatchObject({ ok: true, href: "/password" });
  });

  test("şifresini unutup beklemeye düşen, yeni geçici şifreyle hemen girer", async () => {
    const id = await newUser(db, ["sales"], { username: "bekleyen", passwordHash: await hashPassword(phrase) });
    await enter("bekleyen", phrase);
    const device = jar.values.get("device")!;
    for (const cookies of [[], [["device", device]]] as [string, string][][]) {
      jar.values.clear();
      for (const [name, value] of cookies) jar.values.set(name, value);
      for (let round = 0; round < 5; round++) await enter("bekleyen", "hatırlamaya çalıştığım cümle");
      expect((await enter("bekleyen", phrase)).message).toMatch(/Çok deneme oldu/);
    }
    await db.rows("insert into sign_in_attempts (attempt_key, failures) values ('device:' || $1 || '9:x', 3)", [id]);
    await signInAs(db, admin);
    const { temporaryPassword } = await resetPassword(null, form({ id })) as ActionResult;
    jar.values.clear();
    expect(await enter("bekleyen", temporaryPassword!)).toMatchObject({ ok: true, href: "/password" });
    jar.values.clear();
    jar.values.set("device", device);
    expect(await enter("bekleyen", temporaryPassword!)).toMatchObject({ ok: true });
    // Başkasının sayacı durur.
    expect(await db.value("select failures from sign_in_attempts where attempt_key = 'device:' || $1 || '9:x'", [id])).toBe(3);
  });

  test("hesap kapatılır ve yeniden açılır; son yönetici kapatılamaz", async () => {
    const id = await newUser(db, ["sales"]);
    const session = await signInAs(db, id);
    await signInAs(db, admin);
    expect(await setUserActive(null, form({ id, active: "0" }))).toMatchObject({ ok: true });
    jar.values.set("session", session);
    expect(await getViewer()).toBeNull();
    await signInAs(db, admin);
    expect(await setUserActive(null, form({ id, active: "1" }))).toMatchObject({ ok: true });
    await db.rows("update users set is_active = false where id <> $1", [admin]);
    expect(await setUserActive(null, form({ id: admin, active: "0" }))).toEqual({ ok: false, message: "Son yönetici kapatılamaz, yöneticiliği alınamaz, şifresi sıfırlanamaz. Önce, girip kendi şifresini belirlemiş başka bir yönetici olmalı." });
    // Kendini geçici şifreye düşürmek de aynı kapıya çıkar.
    expect(await resetPassword(null, form({ id: admin }))).toMatchObject({ ok: false, message: expect.stringMatching(/Son yönetici/) });
    expect(await updateUser(null, form({ id: admin, name: "Deniz K.", roles: ["sales"] }))).toMatchObject({ ok: false, message: expect.stringMatching(/Son yönetici/) });
  });

  test("ad ve roller düzenlenir; rolsüz, uydurma rollü ya da aynı adlı kişi olmaz", async () => {
    await signInAs(db, admin);
    const { id } = await created({ username: "mehmet", roles: ["sales"] });
    expect(await updateUser(null, form({ id, name: "Mehmet Y.", roles: ["warehouse", "sales", "sales"] }))).toMatchObject({ ok: true });
    expect(await db.rows("select name, roles from users where id = $1", [id])).toEqual([{ name: "Mehmet Y.", roles: "{sales,warehouse}" }]);
    expect(await updateUser(null, form({ id, name: "Mehmet Y." }))).toEqual({ ok: false, message: "En az bir rol seçin." });
    for (const role of ["system", "root"]) {
      expect(await updateUser(null, form({ id, name: "Mehmet Y.", roles: [role] }))).toEqual({ ok: false, message: "Rol geçerli değil." });
    }
    expect(await createUser(null, form({ username: "MEHMET", name: "Öteki", roles: ["sales"] }))).toEqual({ ok: false, message: "Bu kullanıcı adı alınmış." });
    expect(await createUser(null, form({ username: "a b", name: "Öteki", roles: ["sales"] }))).toMatchObject({ ok: false, message: expect.stringMatching(/3-30 karakter/) });
    for (const action of [updateUser, setUserActive, resetPassword]) {
      expect(await action(null, form({ id: 999_999, name: "Yok", roles: ["sales"], active: "0" }))).toEqual({ ok: false, message: "Kullanıcı bulunamadı." });
    }
  });

  test("yönetici olmayan kullanıcıları ne görür ne değiştirir", async () => {
    const id = await newUser(db, ["sales", "warehouse", "accounting"]);
    const before = await db.rows("select * from users order by id");
    await signInAs(db, id);
    expect(await openScreen("app/(app)/settings/users/page.tsx")).toBe("/no-access");
    for (const action of [createUser, updateUser, resetPassword, setUserActive]) {
      expect(await action(null, form({ id: admin, username: "sizan", name: "Sızan", roles: ["admin"], active: "0" })))
        .toEqual({ ok: false, message: "Bu işlem için yetkiniz yok." });
    }
    expect(await db.rows("select * from users order by id")).toEqual(before);
  });
});

test("veritabanında ne şifre ne de oturum anahtarı açık halde bulunur", async () => {
  jar.values.clear();
  await enter("patron", phrase);
  await enter("patron", "yanlış yazılmış bir şifre");
  await enter("yanlışlıkla buraya yazılan şifre", phrase);
  const created = await createUser(null, form({ username: "son.kisi", name: "Son", roles: ["sales"] })) as ActionResult;
  const secrets = [phrase, "yanlış yazılmış", "yanlışlıkla buraya", created.temporaryPassword!, jar.values.get("session")!, jar.values.get("device")!];
  const tables = await db.rows<{ name: string }>("select tablename as name from pg_tables where schemaname = 'public'");
  for (const { name } of tables) {
    const dump = await db.value<string>(`select coalesce(string_agg(t::text, E'\\n'), '') from ${name} t`);
    for (const secret of secrets) {
      expect(dump, name).not.toContain(secret);
      expect(dump, name).not.toContain(Buffer.from(secret).toString("hex"));
    }
  }
  expect(await db.value("select count(*)::int from users")).toBeGreaterThan(5);
});

describe("demoda", () => {
  const demo = testDb();
  beforeAll(() => resetDemo(demo.pool.options.connectionString));

  test("şifreli giriş kapalıdır: ne şifre hesaplar ne satır yazar", async () => {
    const previous = [process.env.DATABASE_URL, app.pool] as const;
    process.env.DATABASE_URL = demo.pool.options.connectionString;
    app.pool = undefined;
    try {
      expect(await enter("patron", phrase)).toEqual({ ok: false, message: "Önce giriş ekranından bir rol seçin." });
    } finally {
      await (app.pool as Pool | undefined)?.end();
      [process.env.DATABASE_URL, app.pool] = previous;
    }
    expect(await demo.value("select count(*)::int from sign_in_attempts")).toBe(0);
  });
});
