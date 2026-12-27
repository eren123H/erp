"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { money } from "@/lib/format";
import type { VariantOption } from "@/lib/queries/products";

/**
 * Sipariş satırları: ürün, adet ve tutar. Satın almada tutar birim maliyettir ve zorunludur.
 * Satışta satılan fiyattır; boş bırakılırsa üründeki liste fiyatı geçerlidir.
 */
export function OrderLinesInput({ variants, withCost = false }: { variants: VariantOption[]; withCost?: boolean }) {
  const [rows, setRows] = useState([0]);
  const [picked, setPicked] = useState<Record<number, string>>({});
  const id = useId();
  const amountTitle = withCost ? "birim maliyet (KDV hariç)" : "birim fiyat (KDV dahil)";
  const products = [...new Set(variants.map((variant) => variant.product))];
  const priceHint = (variantId?: string) => {
    const variant = variants.find((item) => String(item.id) === variantId);
    return variant ? `Liste: ${money(variant.price)}` : "Birim fiyat";
  };

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">Ürünler</legend>
      {/* Kutuların kendi etiketi var (aria-label); bu satır yalnızca göz içindir. */}
      <p aria-hidden className="mb-2 text-sm text-muted-foreground sm:hidden">Ürün, adet ve {amountTitle}</p>
      <div aria-hidden className="mb-1 hidden gap-2 text-sm text-muted-foreground sm:flex">
        <span className="flex-1">Ürün</span>
        <span className="w-20">Adet</span>
        <span className="w-48">{amountTitle[0].toLocaleUpperCase("tr") + amountTitle.slice(1)}</span>
        {rows.length > 1 && <span className="w-16" />}
      </div>
      <ul className="grid gap-3">
        {rows.map((row, index) => (
          <li key={row} className="flex flex-wrap items-center gap-2 border-b pb-3 sm:flex-nowrap sm:border-0 sm:pb-0">
            <NativeSelect name="variant_id" required value={picked[row] ?? ""} onChange={(event) => setPicked({ ...picked, [row]: event.target.value })} aria-label={`${index + 1}. ürün`} className="w-full sm:flex-1" id={`${id}-${row}`}>
              <option value="" disabled>Ürün seçin</option>
              {products.map((product) => (
                <optgroup key={product} label={product}>
                  {variants
                    .filter((variant) => variant.product === product)
                    .map((variant) => (
                      <option key={variant.id} value={variant.id}>
                        {product}, {variant.label} (satılabilir {variant.available})
                      </option>
                    ))}
                </optgroup>
              ))}
            </NativeSelect>
            <Input name="quantity" type="number" inputMode="numeric" min={1} max={withCost ? 10000 : 1000} defaultValue={1} required aria-label={`${index + 1}. ürünün adedi`} className="w-20" />
            {withCost ? (
              <Input name="unit_cost" inputMode="decimal" placeholder="Birim maliyet" required aria-label={`${index + 1}. ürünün KDV hariç birim maliyeti`} className="w-36 flex-1 sm:w-48 sm:flex-none" />
            ) : (
              <Input name="unit_price" inputMode="decimal" placeholder={priceHint(picked[row])} aria-label={`${index + 1}. ürünün KDV dahil satış fiyatı, boşsa liste fiyatı`} className="w-36 flex-1 sm:w-48 sm:flex-none" />
            )}
            {rows.length > 1 && (
              <Button variant="ghost" onClick={() => setRows(rows.filter((item) => item !== row))} aria-label={`${index + 1}. ürünü çıkar`} className="sm:w-16" type="button">
                Çıkar
              </Button>
            )}
          </li>
        ))}
      </ul>
      {rows.length < 50 && (
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setRows([...rows, Math.max(...rows) + 1])}>
          Ürün ekle
        </Button>
      )}
    </fieldset>
  );
}
