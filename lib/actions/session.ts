"use server";

import { redirect } from "next/navigation";
import { isRole } from "../permissions";
import { clearRole, setRole } from "../session";

export async function signIn(form: FormData) {
  const role = form.get("role");
  if (!isRole(role)) redirect("/");
  await setRole(role);
  redirect("/dashboard");
}

export async function signOut() {
  await clearRole();
  redirect("/");
}
