"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { VariantOption } from "@/lib/queries/products";

/** Sipariş satırları: ürün, adet ve satın almada birim maliyet. Satır eklenip çıkarılır. */
export function OrderLinesInput({ variants, withCost = false }: { variants: VariantOption[]; withCost?: boolean }) {
  const [rows, setRows] = useState([0]);
  const id = useId();
  const products = [...new Set(variants.map((variant) => variant.product))];

  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">Ürünler</legend>
      <ul className="grid gap-3">
        {rows.map((row, index) => (
          <li key={row} className="flex flex-wrap items-center gap-2 border-b pb-3 sm:flex-nowrap sm:border-0 sm:pb-0">
            <NativeSelect name="variant_id" required defaultValue="" aria-label={`${index + 1}. ürün`} className="w-full sm:flex-1" id={`${id}-${row}`}>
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
            {withCost && (
              <Input name="unit_cost" inputMode="decimal" placeholder="Birim maliyet" required aria-label={`${index + 1}. ürünün KDV hariç birim maliyeti`} className="w-36 flex-1 sm:flex-none" />
            )}
            {rows.length > 1 && (
              <Button variant="ghost" onClick={() => setRows(rows.filter((item) => item !== row))} aria-label={`${index + 1}. ürünü çıkar`} type="button">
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
