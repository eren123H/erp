import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionButton } from "@/components/action-form";
import { FilterLinks, hrefWith, Pager } from "@/components/filters";
import { Empty, PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { OrderStatusText } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createSampleOrder } from "@/lib/actions/sales";
import { dateTime, money } from "@/lib/format";
import { orderStatusLabels, type OrderStatus } from "@/lib/labels";
import { lastPage, pageNumber, param } from "@/lib/params";
import { can } from "@/lib/permissions";
import { countOrders, listChannels, listOrders } from "@/lib/queries/sales";
import { requireViewer } from "@/lib/session";
import { isDemo } from "@/lib/settings";

export const metadata: Metadata = { title: "Siparişler" };

export default async function OrdersPage({ searchParams }: PageProps<"/orders">) {
  const viewer = await requireViewer();
  const params = await searchParams;
  const status = param(params, "status");
  const channelId = param(params, "channel");
  const page = pageNumber(params);
  const [demo, channels, counts, { rows, total }] = await Promise.all([
    isDemo(),
    listChannels(),
    countOrders(channelId),
    listOrders({ status, channelId, page }),
  ]);
  if (page > lastPage(total)) redirect(hrefWith("/orders", { status, channel: channelId, page: lastPage(total) }));

  return (
    <>
      <PageHeader title="Siparişler" description={
          can(viewer, "accounting.view")
            ? "Sipariş numarasına dokununca o siparişin stokta, muhasebede ve kârda bıraktığı iz açılır."
            : "Sipariş numarasına dokununca ayrıntısı ve stokta bıraktığı iz açılır."
        }>
        {can(viewer, "orders.edit") && (
          <>
            {demo && <ActionButton action={createSampleOrder}>Örnek sipariş getir</ActionButton>}
            <Button asChild variant={demo ? "outline" : "default"}><Link href="/orders/new">Sipariş gir</Link></Button>
          </>
        )}
      </PageHeader>

      <Sheet>
        <div className="mb-4 grid gap-1 border-b pb-3">
          <FilterLinks
            label="Durum"
            options={[
              { label: "Hepsi", href: hrefWith("/orders", { channel: channelId }), active: !status },
              ...(Object.keys(orderStatusLabels) as OrderStatus[]).map((key) => ({
                label: orderStatusLabels[key],
                href: hrefWith("/orders", { status: key, channel: channelId }),
                active: status === key,
                count: counts[key] ?? 0,
              })),
            ]}
          />
          <FilterLinks
            label="Kanal"
            options={[
              { label: "Bütün kanallar", href: hrefWith("/orders", { status }), active: !channelId },
              ...channels.map((channel) => ({
                label: channel.name,
                href: hrefWith("/orders", { status, channel: channel.id }),
                active: channelId === String(channel.id),
              })),
            ]}
          />
        </div>

        {rows.length === 0 ? (
          <Empty>{status || channelId ? "Bu filtreye uyan sipariş yok." : "Henüz sipariş yok."}</Empty>
        ) : (
          <Table className="text-[0.9375rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Sipariş</TableHead>
                <TableHead>Durum</TableHead>
                <TableHead>Ürünler</TableHead>
                <TableHead className="num">Tutar (TL)</TableHead>
                <TableHead>Kanal</TableHead>
                {demo && <TableHead>Müşteri</TableHead>}
                <TableHead>Geldiği an</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((order) => (
                <TableRow key={order.id}>
                  <TableCell>
                    <Link href={`/orders/${order.id}`} className="link font-semibold tabular-nums">{order.id}</Link>
                  </TableCell>
                  <TableCell><OrderStatusText status={order.status} /></TableCell>
                  <TableCell className="min-w-44 whitespace-pre-line sm:min-w-64">{order.items}</TableCell>
                  <TableCell className="num">{money(order.gross)}</TableCell>
                  <TableCell>{order.channel}</TableCell>
                  {demo && <TableCell>{order.customer}, {order.city}</TableCell>}
                  <TableCell>{dateTime(order.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pager page={page} total={total} hrefFor={(next) => hrefWith("/orders", { status, channel: channelId, page: next })} />
      </Sheet>
    </>
  );
}
