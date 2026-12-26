"use server";

import { redirect } from "next/navigation";
import { isRole } from "../permissions";
import { clearRole, setRole } from "../session";

export async function signIn(form: FormData) {
  const role = form.get("role");
  if (!isRole(role)) redirect("/");
  await setRole(role);
  redirect(role === "warehouse" ? "/orders?status=approved" : role === "accounting" ? "/accounting" : "/orders");
}

export async function signOut() {
  await clearRole();
  redirect("/");
}
