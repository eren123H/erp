import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { InputField } from "@/components/field";
import { OrderChannelInput } from "@/components/order-channel-input";
import { OrderLinesInput } from "@/components/order-lines-input";
import { Slip } from "@/components/slip";
import { createOrder } from "@/lib/actions/sales";
import { listVariantOptions } from "@/lib/queries/products";
import { listChannels } from "@/lib/queries/sales";
import { can } from "@/lib/permissions";
import { listChannelTerms } from "@/lib/queries/settings";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Sipariş gir" };

export default async function NewOrderPage() {
  const viewer = await requirePermission("orders.edit");
  const [channels, variants, terms] = await Promise.all([
    listChannels(),
    listVariantOptions(),
    can(viewer, "settings.edit") ? listChannelTerms() : undefined,
  ]);
  // Kanal ya da ürün yokken form doldurulamaz; panel eksik adımı gösterir.
  if (channels.length === 0 || variants.length === 0) redirect("/dashboard");

  return (
    <Slip>
      <h1 className="text-2xl font-bold">Sipariş gir</h1>
      <p className="mt-1 mb-6 text-muted-foreground">
        Ürün indirimli satıldıysa satış fiyatını yazın, boş bırakırsanız liste fiyatı geçerlidir. Komisyon ve kargo
        kanaldan gelir. Ürünler sipariş onaylanınca ayrılır.
      </p>
      <ActionForm action={createOrder} className="grid gap-6">
        <OrderChannelInput channels={channels} terms={terms}>
          {/* Gerçek kurulumda müşteri bilgisi alınmaz, siparişin geldiği panelde kalır. */}
          {viewer.isDemo && (
            <>
              <InputField name="customer_name" label="Müşteri adı" required minLength={2} maxLength={60} placeholder="Örnek: Elif K." />
              <InputField name="customer_city" label="Şehir" required minLength={2} maxLength={40} placeholder="Örnek: İzmir" />
            </>
          )}
        </OrderChannelInput>
        <OrderLinesInput variants={variants} />
        <SubmitButton size="lg" className="justify-self-start">Siparişi kaydet</SubmitButton>
      </ActionForm>
    </Slip>
  );
}
