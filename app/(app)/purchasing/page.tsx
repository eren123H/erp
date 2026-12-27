import type { Metadata } from "next";
import Link from "next/link";
import { LimitNote } from "@/components/filters";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { PurchaseStatusText } from "@/components/status";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { date, money } from "@/lib/format";
import { can } from "@/lib/permissions";
import { listPurchaseOrders } from "@/lib/queries/purchasing";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Satın alma" };

export default async function PurchasingPage() {
  const viewer = await requirePermission("purchasing.view");
  const showCost = can(viewer, "cost.view");
  const orders = await listPurchaseOrders();
  const remaining = orders[0]?.open_total ?? 0;

  return (
    <>
      <PageHeader title="Satın alma" description={remaining ? `Tedarikçilerden ${remaining} adet ürün bekleniyor.` : "Beklenen mal yok."}>
        {can(viewer, "purchasing.edit") && (
          <Button asChild><Link href="/purchasing/new">Tedarikçiye sipariş ver</Link></Button>
        )}
      </PageHeader>
      <Sheet>
        <Table className="text-[0.9375rem]">
          <TableHeader>
            <TableRow>
              <TableHead>Sipariş</TableHead>
              <TableHead className="max-sm:hidden">Tarih</TableHead>
              <TableHead>Tedarikçi</TableHead>
              <TableHead className="num max-sm:hidden">Sipariş edilen</TableHead>
              <TableHead className="num max-sm:hidden">Gelen</TableHead>
              <TableHead className="num">Açık kalan</TableHead>
              {showCost && <TableHead className="num max-sm:hidden">Tutar (KDV hariç)</TableHead>}
              <TableHead>Durum</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((order) => (
              <TableRow key={order.id}>
                <TableCell><Link href={`/purchasing/${order.id}`} className="link font-semibold">{order.id}</Link></TableCell>
                <TableCell className="max-sm:hidden">{date(order.ordered_at)}</TableCell>
                <TableCell className="whitespace-normal">{order.supplier}</TableCell>
                <TableCell className="num max-sm:hidden">{order.ordered}</TableCell>
                <TableCell className="num max-sm:hidden">{order.received}</TableCell>
                <TableCell className="num font-semibold">{order.remaining}</TableCell>
                {showCost && <TableCell className="num max-sm:hidden">{money(order.net_total)}</TableCell>}
                <TableCell className="whitespace-normal"><PurchaseStatusText status={order.status} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <LimitNote rows={orders} />
      </Sheet>
    </>
  );
}
