import "server-only";
import { query, queryOne } from "../db";
import { compareSizes } from "../format";
import type { MovementType } from "../labels";
import { listLimit } from "../params";
import type { Role } from "../permissions";
import { personOf } from "./changes";

export type VariantStock = {
  id: number;
  product_id: number;
  color: string;
  size: string;
  barcode: string | null;
  sku: string | null;
  reorder_level: number;
  on_hand: number;
  reserved: number;
  available: number;
  /** Bekleyen kişi sayısı. Bekleyenleri göremeyen rol için hiç sorgulanmaz. */
  waiting?: number;
};

export type ProductRow = {
  id: number;
  name: string;
  category: string;
  price: string;
  vat_rate: string;
  variants: VariantStock[];
};

const variantSql = (withWaiting = false) => `
  select v.id, v.product_id, v.color, v.size, v.barcode, v.sku, v.reorder_level, s.on_hand, s.reserved, s.available
         ${withWaiting ? `, (select count(*)::integer from waitlist_entries w
           where w.variant_id = v.id and w.status = 'waiting') as waiting` : ""}
    from product_variants v join variant_stock s on s.variant_id = v.id`;

/** Renkler eklenme sırasıyla, bedenler raftaki sırayla. */
function sortVariants(variants: VariantStock[]): VariantStock[] {
  const colors = [...new Set(variants.map((variant) => variant.color))];
  return variants.sort((a, b) => colors.indexOf(a.color) - colors.indexOf(b.color) || compareSizes(a.size, b.size));
}

export async function listProducts(): Promise<ProductRow[]> {
  const [products, variants] = await Promise.all([
    query<Omit<ProductRow, "variants">>("select id, name, category, price, vat_rate from products order by id"),
    query<VariantStock>(`${variantSql()} order by v.id`),
  ]);
  return products.map((product) => ({
    ...product,
    variants: sortVariants(variants.filter((variant) => variant.product_id === product.id)),
  }));
}

export async function getProduct(id: number, withWaiting: boolean): Promise<ProductRow | undefined> {
  const product = await queryOne<Omit<ProductRow, "variants">>(
    "select id, name, category, price, vat_rate from products where id = $1",
    [id],
  );
  if (!product) return undefined;
  const variants = await query<VariantStock>(`${variantSql(withWaiting)} where v.product_id = $1 order by v.id`, [id]);
  return { ...product, variants: sortVariants(variants) };
}

/** Maliyet yalnızca cost.view izni olan rol için çağrılır. */
export function getVariantCost(variantId: number) {
  return queryOne<{ average_cost: string | null; stock_value: string }>(
    "select average_cost, stock_value from variant_stock where variant_id = $1",
    [variantId],
  );
}

export type Movement = {
  id: number;
  type: MovementType;
  quantity: number;
  on_hand_after: number;
  note: string | null;
  actor: Role | "system";
  person: string | null;
  occurred_at: Date;
  sales_order_id: number | null;
  /** Satın almayı göremeyen rol için hiç sorgulanmaz. */
  purchase_order_id?: number | null;
  is_reversible: boolean;
  /** Geri alınmamış, bir başkasını da geri almayan hareket. */
  is_active: boolean;
  reversed_by: number | null;
};

export function listMovements(variantId: number, withPurchase: boolean) {
  return query<Movement>(
    `select m.id, m.type, m.quantity, m.on_hand_after, m.note, m.actor, ${personOf("m")}, m.occurred_at,
            sl.sales_order_id, r.id as reversed_by, ${withPurchase ? "gr.purchase_order_id," : ""}
            m.reverses_id is null and r.id is null as is_active,
            m.reverses_id is null and r.id is null and (
              m.type in ('count', 'damage') and m.return_line_id is null
              -- Açılış, üstünde başka geçerli hareket yokken geri alınır.
              or m.type = 'opening' and not exists (
                   select 1 from active_movements a where a.variant_id = m.variant_id and a.id <> m.id)
            ) as is_reversible
       from movement_history m
       left join sales_order_lines sl on sl.id = m.sales_order_line_id
       left join goods_receipt_lines gl on gl.id = m.goods_receipt_line_id
       left join goods_receipts gr on gr.id = gl.goods_receipt_id
       left join stock_movements r on r.reverses_id = m.id
      where m.variant_id = $1
      order by m.id desc limit $2`,
    [variantId, listLimit],
  );
}

export type VariantOption = { id: number; label: string; product: string; price: string; available: number };

/** Sipariş formlarındaki ürün listesi. */
export async function listVariantOptions(): Promise<VariantOption[]> {
  return (await listProducts()).flatMap((product) =>
    product.variants.map((variant) => ({
      id: variant.id,
      product: product.name,
      price: product.price,
      label: `${variant.color}, ${variant.size}`,
      available: variant.available,
    })),
  );
}
