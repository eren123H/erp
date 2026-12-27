import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { queryOne } from "./db";
import { can, isRole, type Permission, type Role, type Viewer } from "./permissions";
import { isDemo } from "./settings";

// İki giriş, tek kapı. Demoda çerezde seçilen rol durur. Gerçek kurulumda çerezde rastgele bir anahtar
// durur, kim olduğu her istekte veritabanından okunur; rol çerezine orada hiç bakılmaz.

const day = 60 * 60 * 24;

async function setCookie(name: string, value: string, maxAge: number) {
  (await cookies()).set(name, value, {
    httpOnly: true, // sayfadaki JavaScript okuyamaz
    sameSite: "lax", // başka siteden gönderilen form bu çerezi taşımaz
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
}

export const setRole = (role: Role) => setCookie("role", role, 7 * day);

const hash = (token: string) => createHash("sha256").update(token).digest();

/** Çerezdeki anahtarın özeti. Biçimi tutmayan değer hiç sorulmaz. */
async function cookieHash(name: "session" | "device"): Promise<Buffer | null> {
  const token = (await cookies()).get(name)?.value;
  return token && /^[\w-]{43}$/.test(token) ? hash(token) : null;
}

export const deviceHash = () => cookieHash("device");

export type Account = {
  user_id: number; username: string; name: string; roles: Role[]; must_change_password: boolean; is_password_expired: boolean;
};

/** Oturumu açık kişi; geçici şifresini henüz değiştirmemiş olan da. Ekranlar buna değil getViewer'a bakar. */
export const getAccount = cache(async (): Promise<Account | null> => {
  const session = await cookieHash("session");
  if (!session || (await isDemo())) return null;
  return (await queryOne<Account>("select * from find_session($1)", [session])) ?? null;
});

/** Siteyi kullanabilen kişi. Geçici şifreyle giren, kendi şifresini belirleyene kadar burada yoktur. */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  // Çerez veritabanından önce okunur: Next.js, çerez okuyan sayfayı derlerken önceden üretmeye kalkmaz.
  const role = (await cookies()).get("role")?.value;
  if (await isDemo()) {
    return isRole(role) ? { userId: null, name: null, roles: [role], isDemo: true } : null;
  }
  const account = await getAccount();
  if (!account || account.must_change_password) return null;
  return { userId: account.user_id, name: account.name, roles: account.roles, isDemo: false };
});

/** Şifre doğrulandıktan sonra çağrılır. Bu arada hesap kapandıysa ya da şifre değiştiyse açmaz, false döner. */
export async function openSession(userId: number, passwordHash: string, attemptKey: string): Promise<boolean> {
  const token = randomBytes(32).toString("base64url");
  const known = await cookieHash("device");
  const device = known ? (await cookies()).get("device")!.value : randomBytes(32).toString("base64url");
  const row = await queryOne<{ is_open: boolean }>("select open_session($1, $2, $3, $4, $5) as is_open", [
    userId, passwordHash, attemptKey, hash(token), hash(device),
  ]);
  if (!row!.is_open) return false;
  await deleteSession(); // aynı tarayıcıda önceki oturum açık kalmasın
  await setCookie("session", token, 30 * day);
  await setCookie("device", device, 365 * day);
  return true;
}

async function deleteSession() {
  const session = await cookieHash("session");
  if (session) await queryOne("delete from user_sessions where token_hash = $1", [session]);
}

export async function closeSession() {
  await deleteSession();
  const store = await cookies();
  store.delete("session");
  store.delete("role");
}

/** Giriş yapmamış olanı giriş ekranına, geçici şifreyle gireni şifre ekranına yollar. */
export async function requireViewer(): Promise<Viewer> {
  return (await getViewer()) ?? redirect((await getAccount()) ? "/password" : "/");
}

/** Sayfanın başında çağrılır. Yetkisi olmayan /no-access ekranını görür. */
export async function requirePermission(permission: Permission): Promise<Viewer> {
  const viewer = await requireViewer();
  if (!can(viewer, permission)) redirect("/no-access");
  return viewer;
}
