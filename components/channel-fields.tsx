"use client";

import { useState } from "react";
import { InputField, SelectField } from "./field";
import { moneyInput, rateInput } from "@/lib/format";
import type { ChannelTerms } from "@/lib/queries/settings";

/** Kanal ekleme ve düzenleme formlarının ortak alanları. Stopaj yalnızca pazaryerinde sorulur. */
export function ChannelFields({ channel }: { channel?: ChannelTerms }) {
  const [kind, setKind] = useState(channel?.is_marketplace === false ? "own" : "marketplace");
  const isMarketplace = kind === "marketplace";
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField name="name" label="Kanal adı" defaultValue={channel?.name} required minLength={2} maxLength={40} />
        <SelectField name="kind" label="Tür" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="marketplace">Pazaryeri</option>
          <option value="own">Kendi sitemiz</option>
        </SelectField>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <InputField
          name="commission_rate"
          label="Komisyon (%)"
          hint={isMarketplace ? "Satış fiyatı üzerinden, KDV dahil." : "Sanal POS'un kestiği pay. Yoksa 0."}
          inputMode="decimal"
          defaultValue={channel && rateInput(channel.commission_rate)}
          placeholder="18"
          required
        />
        <InputField
          name="shipping_fee"
          label="Kargo bedeli (TL)"
          hint="Sipariş başına, KDV dahil."
          inputMode="decimal"
          defaultValue={channel && moneyInput(channel.shipping_fee)}
          placeholder="96,00"
          required
        />
        {isMarketplace ? (
          <InputField
            name="withholding_rate"
            label="Stopaj (%)"
            hint="Pazaryerinin sizin adınıza yatırdığı peşin vergi."
            inputMode="decimal"
            defaultValue={rateInput(channel?.withholding_rate ?? "1")}
            required
          />
        ) : (
          <input type="hidden" name="withholding_rate" value="0" />
        )}
        <InputField
          name="service_vat_rate"
          label="Hizmet KDV'si (%)"
          hint="Komisyon ve kargonun içindeki KDV."
          inputMode="decimal"
          defaultValue={rateInput(channel?.service_vat_rate ?? "20")}
          required
        />
      </div>
    </>
  );
}
