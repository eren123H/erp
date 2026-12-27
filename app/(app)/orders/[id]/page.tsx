import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-form";
import { FormDialog } from "@/components/form-dialog";
import { EntryTable, BankTable, ProfitTable, ReceivableTraceTable, StockTraceTable } from "@/components/order-trace";
import { ReturnDialog } from "@/components/return-dialog";
import { Slip, SlipSection } from "@/components/slip";
import { OrderStamp } from "@/components/status";
import { approveOrder, cancelOrder, completeOrder, shipOrder } from "@/lib/actions/sales";
import { dateTime, isNegative, isZero, money, percent } from "@/lib/format";
import { returnReasonLabels, whoLabel, type OrderStatus } from "@/lib/labels";
import { recordId } from "@/lib/params";
import { listOrderSteps, type OrderStep } from "@/lib/queries/changes";
import { can, type Viewer } from "@/lib/permissions";
import { listOrderEntryLines } from "@/lib/queries/accounting";
import {
  getOrder, getOrderBank, getOrderProfit, listOrderLines, listOrderReturns,
  traceReceivable, traceReservations, traceStock, type Order, type OrderLine, type OrderReturn,
} from "@/lib/queries/sales";
import { requireViewer } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/orders/[id]">): Promise<Metadata> {
  return { title: `Sipariş ${(await params).id}` };
}

export default async function OrderPage({ params }: PageProps<"/orders/[id]">) {
  const viewer = await requireViewer();
  const id = recordId((await params).id);
  const order = await getOrder(id);
  if (!order) notFound();

  // Rolün göremeyeceği bilgi hiç sorgulanmaz, dolayısıyla tarayıcıya da gitmez.
  const showCost = can(viewer, "cost.view");
  const showEntries = can(viewer, "accounting.view");
  const isShipped = order.shipped_at !== null;
  const [lines, returns, steps, stock, reservations, receivable, entries, profit, bank] = await Promise.all([
    listOrderLines(id),
    listOrderReturns(id),
    listOrderSteps(id),
    traceStock(id),
    traceReservations(id),
    isShipped && showEntries ? traceReceivable(id) : [],
    isShipped && showEntries ? listOrderEntryLines(id) : [],
    isShipped && showCost ? getOrderProfit(id) : undefined,
    isShipped && showCost ? getOrderBank(id) : undefined,
  ]);

  return (
    <Slip>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Sipariş {order.id}</h1>
          <p className="mt-1">{order.channel}{order.customer && `, ${order.customer} (${order.city})`}</p>
        </div>
        <OrderStamp status={order.status} />
      </div>

      <ul className="mt-5 border-y">
        {lines.map((line) => (
          <li key={line.id} className="flex flex-wrap justify-between gap-x-6 border-b py-2.5 last:border-0">
            <span>
              {line.quantity} × <Link className="link" href={`/products/${line.product_id}?variant=${line.variant_id}`}>{line.label}</Link>
            </span>
            <span className="ml-auto tabular-nums">{money(line.gross)} TL</span>
          </li>
        ))}
        {lines.length > 1 && (
          <li className="flex justify-between py-2.5 font-bold"><span>Toplam</span><span className="tabular-nums">{money(order.gross)} TL</span></li>
        )}
      </ul>
      <p className="mt-1.5 text-sm text-muted-foreground">
        KDV dahil. {vatNote(lines)}
      </p>

      <Actions order={order} lines={lines} viewer={viewer} />

      {(stock.length > 0 || reservations.length > 0) && (
        <SlipSection title="Stok">
          <StockTraceTable lines={lines} stock={stock} reservations={reservations} />
        </SlipSection>
      )}
      {receivable.length > 0 && (
        <SlipSection title={`Alacak: ${order.channel}`}>
          <ReceivableTraceTable rows={receivable} />
        </SlipSection>
      )}
      {(profit || bank) && (
        <div className="grid gap-x-10 sm:grid-cols-2">
          {profit && (
            <SlipSection title="Kâr (KDV hariç)">
              <ProfitTable profit={profit} />
              {isNegative(profit.profit) && returns.length > 0 && (
                <p className="mt-1.5 text-sm text-muted-foreground">İadede komisyon geri döner, gidiş ve dönüş kargosu gider kalır.</p>
              )}
              {returns.some((item) => item.items.some((line) => line.is_damaged)) && (
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Hasarlı dönen ürünün maliyeti bu kâra dahil değildir. 689 hesabında ve <Link href="/reports/returns" className="link">İadeler raporunda</Link> görünür.
                </p>
              )}
            </SlipSection>
          )}
          {bank && (
            <SlipSection title="Banka (KDV dahil)">
              <BankTable bank={bank} />
              {!isZero(bank.withholding) && (
                <p className="mt-1.5 text-sm text-muted-foreground">Stopaj gider değil, peşin ödenen vergidir. Bu yüzden kârdan düşülmez.</p>
              )}
            </SlipSection>
          )}
        </div>
      )}
      {entries.length > 0 && (
        <SlipSection title="Muhasebe fişleri">
          <EntryTable lines={entries} />
        </SlipSection>
      )}

      {!isShipped && order.status !== "cancelled" && (
        <p className="mt-8 border-l-4 border-label pl-3">
          {showEntries
            ? "Kargolanınca stok düşer, satış fişleri yazılır ve değişen her rakam burada önceki haliyle görünür."
            : "Kargolanınca stok düşer; eldeki adet burada önceki haliyle görünür."}
        </p>
      )}
      {isShipped && !showEntries && (
        <p className="mt-8 text-sm text-muted-foreground">Alacak, kâr ve muhasebe fişleri Yönetici ve Muhasebe rollerinde görünür.</p>
      )}

      <Timeline order={order} returns={returns} steps={steps} />
    </Slip>
  );
}

function vatNote(lines: OrderLine[]) {
  const rates = [...new Set(lines.map((line) => line.vat_rate))].map(percent);
  return `KDV oranı ${rates.join(" ve ")}, satış anındaki haliyle.`;
}

function Actions({ order, lines, viewer }: { order: Order; lines: OrderLine[]; viewer: Viewer }) {
  const canEdit = can(viewer, "orders.edit");
  const canShip = can(viewer, "orders.ship");
  const id = { id: order.id };
  const missing = order.status === "new" ? lines.filter((line) => line.available < line.quantity) : [];
  const buttons = [
    order.status === "new" && canEdit && <ActionButton key="approve" action={approveOrder} fields={id} size="lg">Onayla</ActionButton>,
    order.status === "approved" && canShip && <ActionButton key="ship" action={shipOrder} fields={id} size="lg">Kargola</ActionButton>,
    order.status === "shipped" && canEdit && <ActionButton key="complete" action={completeOrder} fields={id} size="lg">Teslim edildi</ActionButton>,
    (order.status === "shipped" || order.status === "completed") && can(viewer, "returns.create") && (
      <ReturnDialog key="return" orderId={order.id} lines={lines} />
    ),
    (order.status === "new" || order.status === "approved") && canEdit && (
      <FormDialog
        key="cancel"
        action={cancelOrder}
        trigger="İptal et"
        triggerVariant="ghost"
        title={`Sipariş ${order.id} iptal edilsin mi?`}
        description={order.status === "approved" ? "Ayrılan ürünler yeniden satılabilir olur. İptal geri alınamaz." : "İptal geri alınamaz."}
        submit="Siparişi iptal et"
        submitVariant="destructive"
      >
        <input type="hidden" name="id" value={order.id} />
      </FormDialog>
    ),
  ].filter(Boolean);

  return (
    <>
      {missing.length > 0 && (
        <p className="mt-5 border-l-4 border-destructive pl-3">
          Bu sipariş şu an onaylanamaz. {missing.map((line) => `${line.label}: satılabilir ${Math.max(line.available, 0)}, istenen ${line.quantity}.`).join(" ")}{" "}
          Mal kabul yapılınca ya da ürün sayfasından açılış stoku girilince onaylanabilir.
        </p>
      )}
      {buttons.length > 0 && <div className="mt-5 flex flex-wrap items-center gap-2">{buttons}</div>}
      {order.status === "new" && !canEdit && <p className="mt-5 text-muted-foreground">Satış ya da Yönetici onayı bekleniyor.</p>}
      {order.status === "approved" && !canShip && <p className="mt-5 text-muted-foreground">Kargolamayı Depo ya da Yönetici yapar.</p>}
    </>
  );
}

function Timeline({ order, returns, steps: done }: { order: Order; returns: OrderReturn[]; steps: OrderStep[] }) {
  /** Adımı yapan. Demo verisinde ve eski siparişlerde bilinmez, yazılmaz. */
  const by = (status: OrderStatus) => {
    const step = done.find((step) => step.status === status);
    return step ? ` (${whoLabel(step.person, step.role)})` : "";
  };
  const steps = [
    { key: "created", at: order.created_at, label: `Sipariş geldi (${whoLabel(order.person, order.actor)})` },
    { key: "approved", at: order.approved_at, label: `Onaylandı${by("approved")}` },
    { key: "shipped", at: order.shipped_at, label: `Kargolandı${by("shipped")}` },
    { key: "completed", at: order.completed_at, label: `Teslim edildi${by("completed")}` },
    { key: "cancelled", at: order.cancelled_at, label: `İptal edildi${by("cancelled")}` },
    ...returns.map((item) => ({
      key: `return-${item.id}`,
      at: item.received_at,
      label: `İade: ${item.items.map((line) => `${line.quantity} × ${line.label}${line.is_damaged ? " (hasarlı)" : ""}`).join("; ")}. ${returnReasonLabels[item.reason]} (${whoLabel(item.person, item.actor)}).`,
    })),
  ]
    .filter((step): step is { key: string; at: Date; label: string } => step.at !== null)
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  return (
    <SlipSection title="Ne zaman ne oldu">
      <ol>
        {steps.map((step) => (
          <li key={step.key} className="flex gap-4 border-b py-2 last:border-0">
            <time dateTime={step.at.toISOString()} className="w-28 shrink-0 text-muted-foreground tabular-nums">{dateTime(step.at)}</time>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
    </SlipSection>
  );
}
