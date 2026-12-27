import { createHash, randomBytes } from "node:crypto";
import type { Role, Viewer } from "@/lib/permissions";
import type { Db } from "./helpers";

let counter = 0;

/** Testlik kullanıcı. Özet uydurmadır; gerçek şifre gereken test kendi özetini verir. */
export function newUser(
  db: Db,
  roles: Role[],
  options: { username?: string; name?: string; passwordHash?: string } = {},
): Promise<number> {
  counter += 1;
  return db.value<number>(
    "insert into users (username, name, roles, password_hash) values ($1, $2, $3, $4) returning id",
    [options.username ?? `deneme${counter}`, options.name ?? `Deneme ${counter}`, roles, options.passwordHash ?? `scrypt$deneme${counter}`],
  );
}

/** Demoda bu rolü seçmiş ziyaretçi. */
export const visitor = (role: Role): Viewer => ({ userId: null, name: null, roles: [role], isDemo: true });

/** Gerçek kurulumda bu rolleri olan kişi. */
export const person = (...roles: Role[]): Viewer => ({ userId: 1, name: "Deneme", roles, isDemo: false });

/** Tarayıcının çerezleri. next/headers yerine geçer: vi.mock("next/headers", () => ({ cookies: async () => jar })) */
export const jar = {
  values: new Map<string, string>(),
  get(name: string) {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  },
  set(name: string, value: string) {
    this.values.set(name, value);
  },
  delete(name: string) {
    this.values.delete(name);
  },
};

/** Kişiyi şifre sormadan içeri alır: oturumu veritabanına, anahtarını çereze yazar. */
export async function signInAs(db: Db, userId: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.rows("insert into user_sessions (token_hash, user_id) values ($1, $2)", [createHash("sha256").update(token).digest(), userId]);
  jar.values.set("session", token);
  return token;
}
