"use server";

import { call } from "../db";
import { id, lines, numberedFields } from "./input";
import { InputError, run, type ActionResult } from "./run";

type Previous = ActionResult | null;

export async function createPurchaseOrder(_: Previous, form: FormData) {
  return run("purchasing.edit", async (role) => {
    const orderId = await call<number>("create_purchase_order", [
      id(form, "supplier_id"),
      JSON.stringify(lines(form, true)),
      role,
    ]);
    return { message: `Satın alma siparişi ${orderId} verildi.`, href: `/purchasing/${orderId}` };
  });
}

export async function receiveGoods(_: Previous, form: FormData) {
  return run("purchasing.receive", async (role) => {
    const received = numberedFields(form, "received", "Gelen adet");
    if (received.length === 0) throw new InputError("Gelen adedi en az bir ürün için girin.");
    await call("receive_goods", [id(form), JSON.stringify(received), role]);
    const total = received.reduce((sum, line) => sum + line.quantity, 0);
    return { message: `${total} adet stoka girdi.` };
  });
}
