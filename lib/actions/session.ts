"use server";

import { redirect } from "next/navigation";
import { actAs, queryOne, userMessage } from "../db";
import { clean, hashPassword, passwordProblem, verifyPassword } from "../password.mjs";
import { isRole } from "../permissions";
import { closeSession, deviceHash, getAccount, openSession, setRole } from "../session";
import { isDemo } from "../settings";
import { visible } from "./input";
import { sessionMessages, type ActionResult } from "./run";

/** Demo girişi: şifre yok, ziyaretçi rolünü seçer. */
export async function enterDemo(form: FormData) {
  const role = form.get("role");
  if (!isRole(role) || !(await isDemo())) redirect("/");
  await setRole(role);
  redirect("/dashboard");
}

type Checked = { user_id: number; password_hash: string; is_password_expired: boolean | null; attempt_key: string };

/**
 * Şifreyi doğrular. Deneme önce sayılır, sonra şifreye bakılır; aynı anda gelen yüz istek de sınırı aşamaz.
 * Kayıtlı olmayan adda da aynı süre hesap yapılır: ne metin ne bekleme süresi, adın kayıtlı olup olmadığını söyler.
 */
async function check(username: string, password: string, wrong: string): Promise<Checked | string> {
  const attempt = (await queryOne<Omit<Checked, "user_id" | "password_hash"> & { user_id: number | null; password_hash: string | null; wait_seconds: number }>(
    "select * from begin_sign_in($1, $2)", [username, await deviceHash()],
  ))!;
  if (attempt.wait_seconds > 0) return `Çok deneme oldu, ${Math.ceil(attempt.wait_seconds / 60)} dakika sonra deneyin.`;
  const isRight = await verifyPassword(password, attempt.password_hash);
  if (!isRight || !attempt.user_id || !attempt.password_hash) return wrong;
  if (attempt.is_password_expired) return sessionMessages.expired;
  return { ...attempt, user_id: attempt.user_id, password_hash: attempt.password_hash };
}

export async function signIn(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const [typed, password] = ["username", "password"].map((name) => String(form.get(name) ?? ""));
  const wrong = "Kullanıcı adı ya da şifre yanlış.";
  // Formdaki uzunluk sınırı yalnızca tarayıcıdadır. Elle gönderilen dev bir ad veritabanını meşgul etmesin.
  if (typed.length > 60 || password.length > 1000) return { ok: false, message: wrong };
  const username = visible(typed);
  if (!username || !password) return { ok: false, message: "Kullanıcı adını ve şifreyi yazın." };
  try {
    if (await isDemo()) return { ok: false, message: sessionMessages.demo };
    const checked = await check(username, password, wrong);
    if (typeof checked === "string") return { ok: false, message: checked };
    if (!(await openSession(checked.user_id, checked.password_hash, checked.attempt_key))) return { ok: false, message: wrong };
    const isTemporary = checked.is_password_expired !== null;
    return { ok: true, message: "Giriş yapıldı.", href: isTemporary ? "/password" : "/dashboard" };
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
}

/** Kişi kendi şifresini değiştirir. Öteki bütün oturumları kapanır, bu tarayıcıda yeni oturum açılır. */
export async function changePassword(_: ActionResult | null, form: FormData): Promise<ActionResult> {
  const [current, next, again] = ["current", "next", "again"].map((name) => String(form.get(name) ?? ""));
  try {
    const account = await getAccount();
    if (!account) return { ok: false, message: sessionMessages.closed };
    if (account.is_password_expired) return { ok: false, message: sessionMessages.expired };
    if (next !== again) return { ok: false, message: "Yeni şifrenin iki yazılışı aynı değil." };
    // Özet de boşluğu atıp hesaplanır. Ham metin karşılaştırılsaydı geçici şifre, sonuna boşluk konup kalıcı yapılabilirdi.
    if (clean(next) === clean(current)) return { ok: false, message: "Yeni şifre eskisiyle aynı olamaz." };
    const problem = passwordProblem(next, account.username);
    if (problem) return { ok: false, message: problem };
    const checked = await check(account.username, current, "Şu anki şifreniz yanlış.");
    if (typeof checked === "string") return { ok: false, message: checked };

    const hash = await hashPassword(next);
    // Bu arada yönetici şifreyi sıfırladıysa onunki kalır.
    const changed = await actAs({ userId: account.user_id, role: null }, () => queryOne(
      "update users set password_hash = $3, password_expires_at = null where id = $1 and password_hash = $2 returning id",
      [account.user_id, checked.password_hash, hash],
    ));
    if (!changed || !(await openSession(account.user_id, hash, checked.attempt_key))) return { ok: false, message: sessionMessages.closed };
    return { ok: true, message: "Şifreniz değişti. Öteki cihazlardaki oturumlarınız kapandı.", href: "/dashboard" };
  } catch (error) {
    return { ok: false, message: userMessage(error) };
  }
}

export async function signOut() {
  await closeSession();
  redirect("/");
}
