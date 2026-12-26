import type { Metadata } from "next";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { InputField, SelectField } from "@/components/field";
import { OrderLinesInput } from "@/components/order-lines-input";
import { Slip } from "@/components/slip";
import { createOrder } from "@/lib/actions/sales";
import { listVariantOptions } from "@/lib/queries/products";
import { listChannels } from "@/lib/queries/sales";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Sipariş gir" };

export default async function NewOrderPage() {
  await requirePermission("orders.edit");
  const [channels, variants] = await Promise.all([listChannels(), listVariantOptions()]);

  return (
    <Slip>
      <h1 className="text-2xl font-bold">Sipariş gir</h1>
      <p className="mt-1 mb-6 text-muted-foreground">
        Fiyat ve KDV üründen, komisyon ve kargo kanaldan gelir. Ürünler sipariş onaylanınca ayrılır.
      </p>
      <ActionForm action={createOrder} className="grid gap-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField name="channel_id" label="Kanal" required>
            {channels.map((channel) => (
              <option key={channel.id} value={channel.id}>{channel.name}</option>
            ))}
          </SelectField>
          <InputField name="customer_name" label="Müşteri adı" required minLength={2} maxLength={60} placeholder="Örnek: Elif K." />
          <InputField name="customer_city" label="Şehir" required minLength={2} maxLength={40} placeholder="Örnek: İzmir" />
        </div>
        <OrderLinesInput variants={variants} />
        <SubmitButton size="lg" className="justify-self-start">Siparişi kaydet</SubmitButton>
      </ActionForm>
    </Slip>
  );
}
