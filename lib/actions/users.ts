"use server";

import { query, queryOne } from "../db";
import { hashPassword, temporaryPassword } from "../password.mjs";
import { roles, type Role } from "../permissions";
import { id, oneOf, text, toText } from "./input";
import { InputError, run, type ActionResult } from "./run";

type Previous = ActionResult | null;

/** Formda işaretlenen roller, tekrarsız ve hep aynı sırada. */
function chosenRoles(form: FormData): Role[] {
  const chosen = form.getAll("roles");
  if (chosen.length === 0) throw new InputError("En az bir rol seçin.");
  if (chosen.some((role) => !roles.includes(role as Role))) throw new InputError("Rol geçerli değil.");
  return roles.filter((role) => chosen.includes(role));
}

const personName = (form: FormData) => toText(form.get("name"), "Ad", 60, 2);

export async function createUser(_: Previous, form: FormData) {
  return run("users.edit", async () => {
    const username = text(form, "username", "Kullanıcı adı", 60);
    if (!/^[a-zA-Z0-9çğıöşüÇĞİÖŞÜ._-]{3,30}$/.test(username)) {
      throw new InputError("Kullanıcı adı 3-30 karakter olmalı; harf, rakam, nokta, tire ve alt çizgi kullanılabilir.");
    }
    const name = personName(form);
    const chosen = chosenRoles(form);
    const password = temporaryPassword();
    await queryOne(
      "insert into users (username, name, roles, password_hash, password_expires_at) values ($1, $2, $3, $4, now() + interval '24 hours')",
      [username, name, chosen, await hashPassword(password)],
    );
    return { message: `${name} eklendi.`, temporaryPassword: password };
  });
}

/** Değişen rol, kişinin bir sonraki tıklamasında geçerli olur. */
export async function updateUser(_: Previous, form: FormData) {
  return run("users.edit", async () => {
    const updated = await query("update users set name = $2, roles = $3 where id = $1 returning id", [
      id(form), personName(form), chosenRoles(form),
    ]);
    if (updated.length === 0) throw new InputError("Kullanıcı bulunamadı.");
    return { message: "Kullanıcı güncellendi." };
  });
}

/** Unutulan şifrenin yerine 24 saatlik geçici şifre. Kişinin açık bütün oturumları kapanır. */
export async function resetPassword(_: Previous, form: FormData) {
  return run("users.edit", async () => {
    const password = temporaryPassword();
    const [user] = await query<{ name: string }>(
      "update users set password_hash = $2, password_expires_at = now() + interval '24 hours' where id = $1 returning name",
      [id(form), await hashPassword(password)],
    );
    if (!user) throw new InputError("Kullanıcı bulunamadı.");
    return { message: `${user.name} için geçici şifre hazır.`, temporaryPassword: password };
  });
}

export async function setUserActive(_: Previous, form: FormData) {
  return run("users.edit", async () => {
    const isActive = oneOf(form, "active", "Hesap durumu", ["0", "1"]) === "1";
    const [user] = await query<{ name: string }>("update users set is_active = $2 where id = $1 returning name", [id(form), isActive]);
    if (!user) throw new InputError("Kullanıcı bulunamadı.");
    return { message: isActive ? `${user.name} yeniden girebilir.` : `${user.name} artık giremez, açık oturumları kapandı.` };
  });
}
