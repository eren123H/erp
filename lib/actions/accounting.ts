"use server";

import { call } from "../db";
import { amount, id } from "./input";
import { run, type ActionResult } from "./run";

export async function createPayout(_: ActionResult | null, form: FormData) {
  return run("accounting.edit", async (role) => {
    const payoutId = await call<number>("create_payout", [
      id(form, "channel_id"),
      amount(form, "paid", "Yatan tutar"),
      amount(form, "expected", "Beklenen tutar"),
      role,
    ]);
    return { message: "Hakediş kaydedildi.", href: `/accounting/payouts/${payoutId}` };
  });
}
