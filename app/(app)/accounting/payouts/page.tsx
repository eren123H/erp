import type { Metadata } from "next";
import Link from "next/link";
import { InputField } from "@/components/field";
import { LimitNote } from "@/components/filters";
import { FormDialog } from "@/components/form-dialog";
import { Empty, PageHeader } from "@/components/page-header";
import { DifferenceText, PayoutItems } from "@/components/payout-items";
import { Sheet } from "@/components/slip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createPayout } from "@/lib/actions/accounting";
import { date, money, moneyInput } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listDueChannels, listDueItems, listPayouts } from "@/lib/queries/accounting";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Hakediş" };

export default async function PayoutsPage() {
  const viewer = await requirePermission("accounting.view");
  const canEdit = can(viewer, "accounting.edit");
  const [due, items, payouts] = await Promise.all([listDueChannels(), listDueItems(), listPayouts()]);

  return (
    <>
      <PageHeader title="Hakediş" description="Pazaryeri; komisyon, kargo ve stopajı kesip kalanı yatırır. Teslim edilen siparişler burada yatması gereken tutarı oluşturur." />

      <Sheet>
        <h2 className="text-lg font-bold">Yatması beklenenler</h2>
        {due.length === 0 && <Empty>Bekleyen ödeme yok. Sipariş teslim edilince burada görünür.</Empty>}
        {due.map((channel) => (
          <div key={channel.channel_id} className="border-b py-4 last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>
                <strong className="text-lg">{channel.channel}</strong>: {channel.item_count} kayıt için{" "}
                <strong className="tabular-nums">{money(channel.expected)} TL</strong>
              </p>
              {canEdit && (
                <FormDialog
                  action={createPayout}
                  trigger="Yatan parayı gir"
                  triggerVariant="default"
                  title={`Hakediş: ${channel.channel}`}
                  description={`Yatması gereken ${money(channel.expected)} TL. Bankaya gerçekte ne kadar yattıysa onu yazın; eksik kalan 120 Alıcılar hesabında açık kalır.`}
                  submit="Hakedişi kaydet"
                >
                  <input type="hidden" name="channel_id" value={channel.channel_id} />
                  <input type="hidden" name="expected" value={channel.expected} />
                  <InputField name="paid" label="Bankaya yatan tutar (TL)" inputMode="decimal" defaultValue={moneyInput(channel.expected)} required />
                </FormDialog>
              )}
            </div>
            <details className="mt-2">
              <summary className="link w-fit cursor-pointer py-1">Siparişleri göster</summary>
              <PayoutItems items={items.filter((item) => item.channel_id === channel.channel_id)} expected={channel.expected} />
            </details>
          </div>
        ))}
        {!canEdit && due.length > 0 && <p className="pt-3 text-muted-foreground">Yatan parayı Muhasebe rolü girer.</p>}
      </Sheet>

      <Sheet className="mt-5">
        <h2 className="mb-1 text-lg font-bold">Yatan hakedişler</h2>
        {payouts.length === 0 ? (
          <Empty>Henüz hakediş girilmedi.</Empty>
        ) : (
          <Table className="text-[0.9375rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Hakediş</TableHead>
                <TableHead className="max-sm:hidden">Tarih</TableHead>
                <TableHead>Kanal</TableHead>
                <TableHead className="num max-sm:hidden">Yatması gereken</TableHead>
                <TableHead className="num">Yatan</TableHead>
                <TableHead className="num">Fark</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payouts.map((payout) => (
                <TableRow key={payout.id}>
                  <TableCell><Link className="link font-semibold" href={`/accounting/payouts/${payout.id}`}>{payout.id}</Link></TableCell>
                  <TableCell className="max-sm:hidden">{date(payout.paid_at)}</TableCell>
                  <TableCell>{payout.channel}</TableCell>
                  <TableCell className="num max-sm:hidden">{money(payout.expected_amount)}</TableCell>
                  <TableCell className="num">{money(payout.paid_amount)}</TableCell>
                  <TableCell className="num"><DifferenceText difference={payout.difference} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <LimitNote rows={payouts} />
      </Sheet>
    </>
  );
}
