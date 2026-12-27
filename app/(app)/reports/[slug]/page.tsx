import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DataTable } from "@/components/data-table";
import { Empty, PageHeader } from "@/components/page-header";
import { DifferenceText } from "@/components/payout-items";
import { Sheet } from "@/components/slip";
import { date, isNegative, money, percent } from "@/lib/format";
import { returnReasonLabels } from "@/lib/labels";
import { can } from "@/lib/permissions";
import {
  getStockTotal, getViewSql, listChannelProfit, listPayoutCheck, listReturns, listStock, listVariantSales,
  reports, reportsFor, type ReportSlug,
} from "@/lib/queries/reports";
import { requireViewer } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/reports/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  return { title: reportsFor(await requireViewer()).find((report) => report.slug === slug)?.title ?? "Rapor" };
}

const tables: Record<ReportSlug, (props: { showCost: boolean; showIncoming: boolean }) => Promise<React.ReactNode>> = {
  "channel-profit": ChannelProfitTable,
  "variant-sales": VariantSalesTable,
  returns: ReturnsTable,
  "stock-value": StockTable,
  "payout-check": PayoutCheckTable,
};

export default async function ReportPage({ params }: PageProps<"/reports/[slug]">) {
  const viewer = await requireViewer();
  const { slug } = await params;
  if (!reports.some((report) => report.slug === slug)) notFound();
  const report = reportsFor(viewer).find((report) => report.slug === slug);
  if (!report) redirect("/no-access");

  const Content = tables[report.slug];
  const sql = await getViewSql(report.view);

  return (
    <>
      <p className="mb-2"><Link href="/reports" className="link">Bütün raporlar</Link></p>
      <PageHeader title={report.title} description={report.question} />
      <Sheet>
        <Content showCost={can(viewer, "cost.view")} showIncoming={can(viewer, "purchasing.view")} />
        <details className="mt-4 border-t pt-3">
          <summary className="link w-fit cursor-pointer py-1 font-semibold">SQL’i göster</summary>
          <pre className="mt-2 overflow-x-auto bg-muted p-4 font-mono text-[0.8125rem] leading-relaxed" tabIndex={0}>{sql}</pre>
        </details>
      </Sheet>
    </>
  );
}

async function ChannelProfitTable() {
  const rows = await listChannelProfit();
  if (rows.length === 0) return <Empty>Henüz kargolanan sipariş yok.</Empty>;
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.channel}
      columns={[
        { title: "Kanal", cell: (row) => <strong>{row.channel}</strong> },
        { title: "Sipariş", isNumber: true, cell: (row) => row.orders },
        { title: "Net satış", isNumber: true, cell: (row) => money(row.net_sales) },
        { title: "Ürün maliyeti", isNumber: true, cell: (row) => money(row.product_cost) },
        { title: "Komisyon", isNumber: true, cell: (row) => money(row.commission) },
        { title: "Kargo", isNumber: true, cell: (row) => money(row.shipping) },
        { title: "Kâr", isNumber: true, cell: (row) => <strong className={isNegative(row.profit) ? "text-destructive" : undefined}>{money(row.profit)}</strong> },
        { title: "Kâr / net satış", isNumber: true, cell: (row) => percent(row.margin_percent) },
        { title: "Sipariş başına kâr", isNumber: true, cell: (row) => <strong>{money(row.profit_per_order)}</strong> },
      ]}
    />
  );
}

const variantLink = (row: { product_id: number; variant_id: number; product: string; color: string; size: string }) => (
  <Link className="link" href={`/products/${row.product_id}?variant=${row.variant_id}`}>{row.product}, {row.color}, {row.size}</Link>
);

async function VariantSalesTable() {
  return (
    <DataTable
      rows={await listVariantSales()}
      rowKey={(row) => row.variant_id}
      columns={[
        { title: "Varyant", cell: variantLink },
        { title: "Son 30 günde satılan", isNumber: true, cell: (row) => <strong>{row.sold_30_days}</strong> },
        { title: "Toplam satılan", isNumber: true, cell: (row) => row.sold_total },
        { title: "Satılabilir", isNumber: true, cell: (row) => row.available },
        {
          title: "Bu hızla kaç gün yeter",
          isNumber: true,
          cell: (row) =>
            row.available <= 0 ? <span className="bg-foreground px-1.5 text-card">Bitti</span>
              : row.days_left === null ? <span className="text-muted-foreground">Satılmıyor</span>
              : row.days_left <= 14 ? <span className="bg-label px-1.5">{row.days_left} gün</span>
              : `${row.days_left} gün`,
        },
        { title: "Son satış", cell: (row) => (row.last_sold_at ? date(row.last_sold_at) : "Hiç satılmadı") },
      ]}
    />
  );
}

async function ReturnsTable({ showCost }: { showCost: boolean }) {
  const rows = await listReturns(showCost);
  if (rows.length === 0) return <Empty>Henüz iade yok.</Empty>;
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => `${row.product_id}-${row.reason}`}
      columns={[
        { title: "Ürün", cell: (row) => <Link className="link" href={`/products/${row.product_id}`}>{row.product}</Link> },
        { title: "Neden", cell: (row) => returnReasonLabels[row.reason] },
        { title: "Satılan", isNumber: true, cell: (row) => row.sold_units },
        { title: "İade", isNumber: true, cell: (row) => <strong>{row.returned_units}</strong> },
        { title: "Oran", isNumber: true, cell: (row) => percent(row.return_percent) },
        ...(showCost
          ? [
              { title: "Boşa giden kargo", isNumber: true, cell: (row: (typeof rows)[number]) => money(row.shipping_cost ?? null) },
              { title: "Hasar", isNumber: true, cell: (row: (typeof rows)[number]) => money(row.damage_cost ?? null) },
              { title: "Toplam maliyet", isNumber: true, cell: (row: (typeof rows)[number]) => <strong>{money(row.total_cost ?? null)}</strong> },
            ]
          : []),
      ]}
    />
  );
}

async function StockTable({ showCost, showIncoming }: { showCost: boolean; showIncoming: boolean }) {
  const [rows, total] = await Promise.all([
    listStock({ cost: showCost, incoming: showIncoming }),
    showCost ? getStockTotal() : undefined,
  ]);
  const toOrder = rows.filter((row) => row.should_order).length;
  const low = rows.filter((row) => row.is_low).length;
  return (
    <>
      <p className="mb-3">
        {total && <>Depodaki malın değeri <strong className="tabular-nums">{money(total.value)} TL</strong>. </>}
        {!showIncoming ? `${low} varyant kritik sınırda ya da altında.`
          : toOrder > 0 ? `${toOrder} varyant için tedarikçiye sipariş vermek gerekiyor; yolda olanlar hesaba katıldı.`
          : "Sipariş vermek gereken varyant yok."}
      </p>
      <DataTable
        rows={rows}
        rowKey={(row) => row.variant_id}
        columns={[
          { title: "Varyant", cell: variantLink },
          {
            title: "Durum",
            cell: (row) =>
              row.should_order ? <span className="bg-label px-1.5 font-semibold">Sipariş ver</span>
                : row.is_low && showIncoming ? `${row.available <= 0 ? "Bitti" : "Azaldı"}, mal yolda`
                : row.is_low ? <span className="bg-label px-1.5 font-semibold">{row.available <= 0 ? "Bitti" : "Azaldı"}</span>
                : <span className="text-muted-foreground">Yeterli</span>,
          },
          { title: "Eldeki", isNumber: true, cell: (row) => row.on_hand },
          { title: "Ayrılan", isNumber: true, cell: (row) => row.reserved },
          { title: "Satılabilir", isNumber: true, cell: (row) => <strong>{row.available}</strong> },
          ...(showIncoming ? [{ title: "Yolda", isNumber: true, cell: (row: (typeof rows)[number]) => row.incoming }] : []),
          { title: "Kritik sınır", isNumber: true, cell: (row) => row.reorder_level },
          ...(showCost
            ? [
                { title: "Ortalama maliyet", isNumber: true, cell: (row: (typeof rows)[number]) => money(row.average_cost ?? null) },
                { title: "Değeri", isNumber: true, cell: (row: (typeof rows)[number]) => money(row.stock_value ?? null) },
              ]
            : []),
        ]}
      />
    </>
  );
}

async function PayoutCheckTable() {
  const rows = await listPayoutCheck();
  if (rows.length === 0) return <Empty>Henüz hakediş girilmedi.</Empty>;
  return (
    <DataTable
      rows={rows}
      rowKey={(row) => row.payout_id}
      columns={[
        { title: "Hakediş", cell: (row) => <Link className="link font-semibold" href={`/accounting/payouts/${row.payout_id}`}>{row.payout_id}</Link> },
        { title: "Tarih", cell: (row) => date(row.paid_at) },
        { title: "Kanal", cell: (row) => row.channel },
        { title: "Sipariş", isNumber: true, cell: (row) => row.orders },
        { title: "İade", isNumber: true, cell: (row) => row.returns },
        { title: "Satış", isNumber: true, cell: (row) => money(row.gross) },
        { title: "Komisyon ve kargo", isNumber: true, cell: (row) => money(row.fees) },
        { title: "Stopaj", isNumber: true, cell: (row) => money(row.withholding) },
        { title: "Yatması gereken", isNumber: true, cell: (row) => money(row.expected_amount) },
        { title: "Yatan", isNumber: true, cell: (row) => money(row.paid_amount) },
        { title: "Fark", isNumber: true, cell: (row) => <DifferenceText difference={row.difference} /> },
      ]}
    />
  );
}
