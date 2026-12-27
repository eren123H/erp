import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Slip, SlipSection } from "@/components/slip";
import { PurchaseStamp } from "@/components/status";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { receiveGoods } from "@/lib/actions/purchasing";
import { date, dateTime, money } from "@/lib/format";
import { whoLabel } from "@/lib/labels";
import { recordId } from "@/lib/params";
import { can } from "@/lib/permissions";
import { getPurchaseOrder, listPurchaseOrderLines, listReceipts } from "@/lib/queries/purchasing";
import { listReadyForPurchaseOrder } from "@/lib/queries/sales";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: PageProps<"/purchasing/[id]">): Promise<Metadata> {
  return { title: `Satın alma ${(await params).id}` };
}

export default async function PurchaseOrderPage({ params }: PageProps<"/purchasing/[id]">) {
  const viewer = await requirePermission("purchasing.view");
  const id = recordId((await params).id);
  const order = await getPurchaseOrder(id);
  if (!order) notFound();
  // Bekleyenleri göremeyen rol için bu bilgi hiç sorgulanmaz.
  const showWaiting = can(viewer, "waitlist.view");
  const [lines, receipts, ready] = await Promise.all([
    listPurchaseOrderLines(id, showWaiting),
    listReceipts(id),
    showWaiting ? listReadyForPurchaseOrder(id) : [],
  ]);

  const showCost = can(viewer, "cost.view");
  const showEntry = can(viewer, "accounting.view");
  const canReceive = can(viewer, "purchasing.receive") && order.remaining > 0;
  const waitingNext = lines.reduce((sum, line) => sum + (line.waiting_next ?? 0), 0);

  // Mal kabulde telefonda yer, "şimdi gelen" kutusuna kalsın.
  const hideOnPhone = canReceive && "max-sm:hidden";
  const table = (
    <Table className="text-[0.9375rem]">
      <TableHeader>
        <TableRow>
          <TableHead>Ürün</TableHead>
          <TableHead className={cn("num", hideOnPhone)}>Sipariş</TableHead>
          <TableHead className={cn("num", hideOnPhone)}>Gelen</TableHead>
          <TableHead className="num">Açık kalan</TableHead>
          {canReceive && <TableHead className="num">Şimdi gelen</TableHead>}
          {showCost && <TableHead className="num">Birim maliyet</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {lines.map((line) => (
          <TableRow key={line.id}>
            <TableCell className="whitespace-normal">
              <Link href={`/products/${line.product_id}?variant=${line.variant_id}`} className="link">{line.label}</Link>
              {line.remaining > 0 && Boolean(line.waiting) && (
                <span className="block text-sm text-muted-foreground">Bekleyen {line.waiting} kişi var</span>
              )}
            </TableCell>
            <TableCell className={cn("num", hideOnPhone)}>{line.quantity}</TableCell>
            <TableCell className={cn("num", hideOnPhone)}>{line.received}</TableCell>
            <TableCell className="num font-semibold">{line.remaining}</TableCell>
            {canReceive && (
              <TableCell className="num">
                {line.remaining > 0 && (
                  <Input
                    // Mal gelince kalan adet değişir; kutu yeni kalanla baştan açılsın.
                    key={line.remaining}
                    name={`received-${line.id}`}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={line.remaining}
                    defaultValue={line.remaining}
                    aria-label={`${line.label}, şimdi gelen adet`}
                    className="ml-auto w-16 text-right"
                  />
                )}
              </TableCell>
            )}
            {showCost && <TableCell className="num">{money(line.unit_cost)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );

  return (
    <Slip>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Satın alma {order.id}</h1>
          <p>{order.supplier}, {date(order.ordered_at)}</p>
        </div>
        <PurchaseStamp status={order.status} />
      </div>

      {ready.length > 0 && (
        <section className="mt-6 bg-label px-4 py-3">
          <h2 className="font-bold">Bekleyen {ready.length} kişinin ürünü geldi</h2>
          <ol className="mt-1 list-decimal pl-5">
            {ready.map((entry) => (
              <li key={entry.id}>
                {entry.customer}, {entry.quantity} × {entry.label}, {date(entry.created_at)} tarihinden beri
              </li>
            ))}
          </ol>
          <p className="mt-2"><Link href="/waitlist" className="font-semibold underline underline-offset-3">Bekleyenler listesini aç</Link></p>
        </section>
      )}

      <SlipSection title="Ürünler">
        {canReceive ? (
          <ActionForm action={receiveGoods} className="grid gap-4 *:min-w-0">
            <input type="hidden" name="id" value={order.id} />
            {table}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <SubmitButton size="lg">Mal kabul yap</SubmitButton>
              <p className="text-sm text-muted-foreground">
                Eksik geldiyse adedi düşürün, kalanı açık kalır.
                {waitingNext > 0 && ` Hepsi geldiyse bekleyen ${waitingNext} kişi haber verileceklere çıkar.`}
              </p>
            </div>
          </ActionForm>
        ) : (
          table
        )}
        {showCost && (
          <p className="mt-3 text-right">KDV hariç toplam <strong className="tabular-nums">{money(order.net_total)} TL</strong></p>
        )}
      </SlipSection>

      <SlipSection title="Mal kabuller">
        {receipts.length === 0 ? (
          <p className="text-muted-foreground">Henüz mal gelmedi.</p>
        ) : (
          <ul>
            {receipts.map((receipt) => (
              <li key={receipt.id} className="border-b py-2.5 last:border-0">
                <p className="font-semibold">
                  {dateTime(receipt.received_at)}, {whoLabel(receipt.person, receipt.actor)}
                  {showEntry && (
                    <>, <Link href={`/accounting/entries/${receipt.journal_entry_id}`} className="link">fiş {receipt.journal_entry_id}</Link></>
                  )}
                </p>
                <ul>
                  {receipt.items.map((item) => (
                    <li key={item.label}>{item.quantity} adet {item.label}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </SlipSection>
    </Slip>
  );
}
