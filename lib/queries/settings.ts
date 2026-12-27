import "server-only";
import { query } from "../db";

export type ChannelTerms = {
  id: number;
  name: string;
  is_marketplace: boolean;
  commission_rate: string;
  withholding_rate: string;
  shipping_fee: string;
  service_vat_rate: string;
};

/** Kesinti oranlarıyla kanallar. Yalnızca settings.edit izni olan rol için çağrılır. */
export const listChannelTerms = () =>
  query<ChannelTerms>(
    `select id, name, is_marketplace, commission_rate, withholding_rate, shipping_fee, service_vat_rate
       from channels order by id`,
  );

export type Setup = { has_channel: boolean; has_product: boolean; has_order: boolean };

/** Yeni kurulumda neyin eksik olduğu. */
export const getSetup = async () =>
  (await query<Setup>(
    `select exists (select 1 from channels) as has_channel,
            exists (select 1 from product_variants) as has_product,
            exists (select 1 from sales_orders) as has_order`,
  ))[0];
