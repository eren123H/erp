import { InputField } from "./field";
import { moneyInput } from "@/lib/format";

/** Ürün ekleme ve düzenleme formlarının ortak alanları. */
export function ProductFields({ product }: { product?: { name: string; category: string; price: string; vat_rate: string } }) {
  return (
    <>
      <InputField name="name" label="Ürün adı" defaultValue={product?.name} required minLength={2} maxLength={80} />
      <InputField name="category" label="Kategori" defaultValue={product?.category} required minLength={2} maxLength={40} />
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField name="price" label="Satış fiyatı (TL, KDV dahil)" inputMode="decimal" defaultValue={product && moneyInput(product.price)} placeholder="1.250,00" required />
        <InputField name="vat_rate" label="KDV oranı (%)" inputMode="decimal" defaultValue={product ? moneyInput(product.vat_rate).replace(/,00$/, "") : undefined} placeholder="10" required />
      </div>
    </>
  );
}
