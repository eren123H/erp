"use client";

import { useState } from "react";
import { InputField, SelectField } from "./field";
import { money, percent } from "@/lib/format";
import type { ChannelTerms } from "@/lib/queries/settings";

/**
 * Siparişin kanalı. terms yalnızca yöneticiye gelir: pazaryeri bu siparişte farklı kesinti
 * yaptıysa (kampanya, ağır kargo) buraya yazılır, boş kutuda kanaldaki oran geçerlidir.
 */
export function OrderChannelInput({ channels, terms, children }: {
  channels: { id: number; name: string }[];
  terms?: ChannelTerms[];
  children: React.ReactNode;
}) {
  const [channelId, setChannelId] = useState(String(channels[0]?.id ?? ""));
  const [isOpen, setIsOpen] = useState(false);
  const selected = terms?.find((channel) => String(channel.id) === channelId);
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField name="channel_id" label="Kanal" required value={channelId} onChange={(event) => { setChannelId(event.target.value); setIsOpen(false); }}>
          {channels.map((channel) => (
            <option key={channel.id} value={channel.id}>{channel.name}</option>
          ))}
        </SelectField>
        {children}
      </div>
      {selected && (
        <details open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
          <summary className="link w-fit cursor-pointer text-sm">Bu siparişin kesintisi farklı</summary>
          {/* Kutular yalnızca açıkken vardır: bölüm kapanınca ya da kanal değişince yazılan değer siparişe gitmez. */}
          {isOpen && (
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <InputField name="commission_rate" label="Komisyon (%)" inputMode="decimal" placeholder={`Kanaldaki: ${percent(selected.commission_rate)}`} />
              <InputField name="shipping_fee" label="Kargo bedeli (TL)" inputMode="decimal" placeholder={`Kanaldaki: ${money(selected.shipping_fee)}`} hint="İade gelirse dönüş kargosu da bu tutardan hesaplanır." />
            </div>
          )}
        </details>
      )}
    </div>
  );
}
