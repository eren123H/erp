import Link from "next/link";
import type { VariantStock } from "@/lib/queries/products";
import { cn } from "@/lib/utils";

const isLow = (variant: VariantStock) => variant.available <= variant.reorder_level;

/** Raf etiketleri: her beden bir kutu, büyük rakam satılabilir adet. Sarı azaldı, siyah bitti demek. */
export function SizeGrid({ productId, variants, selected }: { productId: number; variants: VariantStock[]; selected?: number }) {
  const colors = [...new Set(variants.map((variant) => variant.color))];
  return (
    <div className="grid gap-5">
      {colors.map((color) => (
        <div key={color}>
          <h3 className="mb-2 font-bold">{color}</h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))]">
            {variants
              .filter((variant) => variant.color === color)
              .map((variant) => {
                const isOut = variant.available <= 0;
                return (
                  <li key={variant.id}>
                    <Link
                      href={`/products/${productId}?variant=${variant.id}`}
                      scroll={false}
                      aria-current={variant.id === selected ? "true" : undefined}
                      className={cn(
                        "block h-full border-2 border-foreground px-0.5 pt-1.5 pb-2 text-center tabular-nums",
                        isLow(variant) && !isOut && "bg-label",
                        isOut && "bg-foreground text-card",
                        // Seçili kutu mavi çerçeve, klavye odağı bunun dışında ayrı bir çizgi.
                        variant.id === selected && "border-primary ring-2 ring-primary focus-visible:outline-offset-4",
                      )}
                    >
                      <span className="block text-sm font-semibold">{variant.size}</span>
                      <span className="block text-3xl leading-tight font-extrabold">{variant.available}</span>
                      <span className="block min-h-4 text-xs leading-tight">
                        {variant.waiting ? `${variant.waiting} bekleyen` : isOut ? "bitti" : isLow(variant) ? "azaldı" : ""}
                      </span>
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </div>
  );
}
