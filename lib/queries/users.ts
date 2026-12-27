import "server-only";
import { query, queryOne } from "../db";
import type { Role } from "../permissions";

/** Şifre özeti buraya hiç alınmaz. */
export type User = {
  id: number; username: string; name: string; roles: Role[]; is_active: boolean;
  password_expires_at: Date | null; is_password_expired: boolean;
};

export const listUsers = () =>
  query<User>(
    `select id, username, name, roles::text[] as roles, is_active, password_expires_at,
            coalesce(password_expires_at < now(), false) as is_password_expired
       from users order by is_active desc, same_key(name), id`,
  );

export const hasUsers = async () => (await queryOne<{ has: boolean }>("select exists (select 1 from users) as has"))!.has;
