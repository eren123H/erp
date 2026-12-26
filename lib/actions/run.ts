import "server-only";
import { refresh } from "next/cache";
import { userMessage } from "../db";
import { can, type Permission, type Role } from "../permissions";
import { getRole } from "../session";

export type ActionResult = { ok: boolean; message: string; href?: string };
export type FormAction = (previous: ActionResult | null, form: FormData) => Promise<ActionResult>;

/** Formdaki bir değer hatalıysa fırlatılır, metni kullanıcıya gösterilir. */
export class InputError extends Error {}

/**
 * Her işlemin ortak girişi. Tarayıcıda düğmenin gizli olması yetmez: isteği elle
 * gönderen biri de burada durur. Rol izni, veri okunmadan önce kontrol edilir.
 */
export async function run(
  permission: Permission,
  work: (role: Role) => Promise<{ message: string; href?: string }>,
): Promise<ActionResult> {
  const role = await getRole();
  if (!role) return { ok: false, message: "Önce giriş ekranından bir rol seçin." };
  if (!can(role, permission)) return { ok: false, message: "Bu işlem için yetkiniz yok." };
  try {
    const result = await work(role);
    refresh();
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, message: error instanceof InputError ? error.message : userMessage(error) };
  }
}
