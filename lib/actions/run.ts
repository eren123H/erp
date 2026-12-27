import "server-only";
import { refresh } from "next/cache";
import { actAs, userMessage } from "../db";
import { roleFor, type Permission, type Role, type Viewer } from "../permissions";
import { getAccount, getViewer } from "../session";
import { isDemo } from "../settings";

/**
 * İş başarısızsa ama gösterilecek bir şey varsa (yenilenen önizleme) work kendi ok değerini döndürür.
 * temporaryPassword yalnızca yöneticiye, bir kez gösterilir; hiçbir yerde saklanmaz.
 */
export type ActionResult = { ok: boolean; message: string; href?: string; temporaryPassword?: string };
export type FormAction = (previous: ActionResult | null, form: FormData) => Promise<ActionResult>;

/** Formdaki bir değer hatalıysa fırlatılır, metni kullanıcıya gösterilir. */
export class InputError extends Error {}

export const sessionMessages = {
  demo: "Önce giriş ekranından bir rol seçin.",
  closed: "Oturumunuz kapanmış. Yeniden giriş yapın.",
  temporary: "Önce geçici şifrenizi değiştirin.",
  expired: "Geçici şifrenin süresi dolmuş. Yöneticiden yenisini isteyin.",
};

/**
 * Her işlemin ortak girişi. Tarayıcıda düğmenin gizli olması yetmez: isteği elle
 * gönderen biri de burada durur. Yetki, veri okunmadan önce kontrol edilir.
 * work'ün bütün sorguları tek veritabanı işlemidir ve kim yaptıysa onun adına yazılır (actAs).
 */
export async function run<Result extends { ok?: boolean; message: string; href?: string }>(
  permission: Permission,
  work: (role: Role, viewer: Viewer) => Promise<Result>,
): Promise<(Result & { ok: boolean }) | ActionResult> {
  try {
    const viewer = await getViewer();
    if (!viewer) {
      const reason = (await isDemo()) ? "demo" : (await getAccount()) ? "temporary" : "closed";
      return { ok: false, message: sessionMessages[reason] };
    }
    const role = roleFor(viewer, permission);
    if (!role) return { ok: false, message: "Bu işlem için yetkiniz yok." };
    const result = await actAs({ userId: viewer.userId, role }, () => work(role, viewer));
    refresh();
    return { ...result, ok: result.ok ?? true };
  } catch (error) {
    return { ok: false, message: error instanceof InputError ? error.message : userMessage(error) };
  }
}
