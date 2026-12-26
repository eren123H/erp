import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { SelectField } from "@/components/field";
import { OrderLinesInput } from "@/components/order-lines-input";
import { Slip } from "@/components/slip";
import { createPurchaseOrder } from "@/lib/actions/purchasing";
import { listVariantOptions } from "@/lib/queries/products";
import { listSuppliers } from "@/lib/queries/purchasing";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Tedarikçiye sipariş ver" };

export default async function NewPurchaseOrderPage() {
  await requirePermission("purchasing.edit");
  const [suppliers, variants] = await Promise.all([listSuppliers(), listVariantOptions()]);

  return (
    <Slip>
      <h1 className="text-2xl font-bold">Tedarikçiye sipariş ver</h1>
      <p className="mt-1 mb-6 text-muted-foreground">
        Stok bu adımda artmaz. Ürünler depoya gelince mal kabul yapılır. Maliyetleri KDV hariç yazın.
      </p>
      <ActionForm action={createPurchaseOrder} className="grid gap-6">
        <SelectField name="supplier_id" label="Tedarikçi" required className="max-w-sm">
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
          ))}
        </SelectField>
        <OrderLinesInput variants={variants} withCost />
        <SubmitButton size="lg" className="justify-self-start">Siparişi ver</SubmitButton>
      </ActionForm>
    </Slip>
  );
}
