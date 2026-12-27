import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Slip } from "@/components/slip";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { dateTime, isZero, money } from "@/lib/format";
import { journalKindLabels, whoLabel } from "@/lib/labels";
import { recordId } from "@/lib/params";
import { getEntry, listEntryLines, type EntryDetail } from "@/lib/queries/accounting";
import { requirePermission } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/accounting/entries/[id]">): Promise<Metadata> {
  return { title: `Fiş ${(await params).id}` };
}

export default async function EntryPage({ params }: PageProps<"/accounting/entries/[id]">) {
  await requirePermission("accounting.view");
  const id = recordId((await params).id);
  const [entry, lines] = await Promise.all([getEntry(id), listEntryLines(id)]);
  if (!entry) notFound();
  const source = entrySource(entry);

  return (
    <Slip>
      <h1 className="text-2xl font-bold">Fiş {entry.id}: {journalKindLabels[entry.kind]}</h1>
      <p className="mt-1">
        {dateTime(entry.occurred_at)}, {whoLabel(entry.person, entry.actor)}
        {source && <>, <Link href={source.href} className="link">{source.label}</Link></>}
      </p>
      <p className="text-muted-foreground">{entry.description}</p>
      <Table className="mt-5 text-[0.9375rem]">
        <TableHeader>
          <TableRow>
            <TableHead>Hesap</TableHead>
            <TableHead className="num">Borç</TableHead>
            <TableHead className="num">Alacak</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.code}>
              <TableCell className="whitespace-normal"><span className="mr-2 tabular-nums">{line.code}</span>{line.name}</TableCell>
              <TableCell className="num">{isZero(line.debit) ? "" : money(line.debit)}</TableCell>
              <TableCell className="num">{isZero(line.credit) ? "" : money(line.credit)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
        <TableFooter className="border-t-2 border-foreground bg-transparent">
          <TableRow className="font-bold hover:bg-transparent">
            <TableCell>Toplam</TableCell>
            <TableCell className="num">{money(entry.total)}</TableCell>
            {/* Veritabanı dengesiz fişi kabul etmez: alacak toplamı borç toplamıdır. */}
            <TableCell className="num">{money(entry.total)}</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    </Slip>
  );
}

/** Fişi doğuran kayda giden bağlantı. */
function entrySource(entry: EntryDetail): { href: string; label: string } | undefined {
  if (entry.sales_order_id) return { href: `/orders/${entry.sales_order_id}`, label: `sipariş ${entry.sales_order_id}` };
  if (entry.payout_id) return { href: `/accounting/payouts/${entry.payout_id}`, label: `hakediş ${entry.payout_id}` };
  if (entry.purchase_order_id) return { href: `/purchasing/${entry.purchase_order_id}`, label: `satın alma ${entry.purchase_order_id}` };
  if (entry.movement_id) return { href: `/products/${entry.product_id}?variant=${entry.variant_id}&movement=${entry.movement_id}#m-${entry.movement_id}`, label: "stok hareketi" };
}
