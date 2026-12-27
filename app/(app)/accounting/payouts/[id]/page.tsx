import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DifferenceText, PayoutItems } from "@/components/payout-items";
import { Slip, SlipSection } from "@/components/slip";
import { dateTime, isZero, money } from "@/lib/format";
import { whoLabel } from "@/lib/labels";
import { recordId } from "@/lib/params";
import { getPayout, listPayoutItems } from "@/lib/queries/accounting";
import { requirePermission } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/accounting/payouts/[id]">): Promise<Metadata> {
  return { title: `Hakediş ${(await params).id}` };
}

export default async function PayoutPage({ params }: PageProps<"/accounting/payouts/[id]">) {
  await requirePermission("accounting.view");
  const id = recordId((await params).id);
  const [payout, items] = await Promise.all([getPayout(id), listPayoutItems(id)]);
  if (!payout) notFound();

  return (
    <Slip>
      <h1 className="text-2xl font-bold">Hakediş {payout.id}</h1>
      <p className="mt-1">
        {payout.channel}, {dateTime(payout.paid_at)}, {whoLabel(payout.person, payout.actor)},{" "}
        {payout.journal_entry_id
          ? <Link className="link" href={`/accounting/entries/${payout.journal_entry_id}`}>fiş {payout.journal_entry_id}</Link>
          : "tutar 0 olduğu için fişi yok"}
      </p>
      <dl className="mt-5 grid max-w-md grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-lg tabular-nums">
        <dt>Yatması gereken</dt>
        <dd className="text-right">{money(payout.expected_amount)}</dd>
        <dt>Yatan</dt>
        <dd className="text-right">{money(payout.paid_amount)}</dd>
        <dt>Fark</dt>
        <dd className="text-right"><DifferenceText difference={payout.difference} /></dd>
      </dl>
      {!isZero(payout.difference) && !payout.difference.startsWith("-") && (
        <p className="mt-3 border-l-4 border-destructive pl-3">Eksik tutar 120 Alıcılar hesabında açık duruyor. Kanala sorulmalı.</p>
      )}
      <SlipSection title={`İçindeki ${payout.item_count} kayıt`}>
        <PayoutItems items={items} expected={payout.expected_amount} />
      </SlipSection>
    </Slip>
  );
}
