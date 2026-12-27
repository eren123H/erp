import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { can, isRole, type Permission, type Role } from "./permissions";
import { canPickRole } from "./settings";

const cookieName = "role";

/**
 * Demo girişi: şifre yok, ziyaretçinin seçtiği rol çerezde durur. Çerezi herkes elle yazabileceği
 * için demo olmayan veritabanında hiç dikkate alınmaz.
 */
export const getRole = cache(async (): Promise<Role | null> => {
  const value = (await cookies()).get(cookieName)?.value;
  return isRole(value) && (await canPickRole()) ? value : null;
});

export async function setRole(role: Role) {
  (await cookies()).set(cookieName, role, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function clearRole() {
  (await cookies()).delete(cookieName);
}

/** Giriş yapmamış ziyaretçiyi giriş ekranına yollar. */
export async function requireRole(): Promise<Role> {
  return (await getRole()) ?? redirect("/");
}

/** Sayfanın başında çağrılır. Yetkisi olmayan rol /no-access ekranını görür. */
export async function requirePermission(permission: Permission): Promise<Role> {
  const role = await requireRole();
  if (!can(role, permission)) redirect("/no-access");
  return role;
}
