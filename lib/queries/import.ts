import "server-only";
import { query } from "../db";
import type { CountableVariant } from "../import/counts";
import type { KnownProduct, KnownVariant } from "../import/products";

export const listKnownProducts = () => query<KnownProduct>("select name, category, price, vat_rate from products order by id");

/** Dosyadaki satırların karşılaştırıldığı kayıtlı varyantlar. Maliyet yoktur. */
export const listCountableVariants = () =>
  query<CountableVariant & KnownVariant>(
    `select v.id, p.name, v.color, v.size, v.barcode, v.sku, v.reorder_level, s.on_hand, s.reserved,
            exists (select 1 from active_movements m where m.variant_id = v.id) as has_movement
       from product_variants v
       join products p on p.id = v.product_id
       join variant_stock s on s.variant_id = v.id
      order by v.id`,
  );
