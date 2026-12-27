import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-form";
import { BarList, CostSplit, MetricStrip, Panel, WorkList, type WorkRow } from "@/components/dashboard";
import { ChannelDonut, Legend, SizeBars, Swatch, TrendCard } from "@/components/dashboard-charts";
import { DataTable, type Column } from "@/components/data-table";
import { hrefWith } from "@/components/filters";
import { Empty, PageHeader } from "@/components/page-header";
import { SetupSteps } from "@/components/setup-steps";
import { Slip } from "@/components/slip";
import { OrderStatusText } from "@/components/status";
import { createSampleOrder } from "@/lib/actions/sales";
import { channelColor } from "@/lib/chart";
import { dayName, isNegative, isZero, money, percent, wholeMoney } from "@/lib/format";
import { returnReasonLabels } from "@/lib/labels";
import { param, type SearchParams } from "@/lib/params";
import { can } from "@/lib/permissions";
import { listDueChannels, type DueChannel } from "@/lib/queries/accounting";
import {
  getBalances, getCostSplit, getOpenWork, getTopReturned, lensFor, listBuckets, listChannelShares, listIncoming, listLowShelf,
  listMetrics, listRecentOrders, listReturnReasons, listShoeSizes, listTopProducts, listWaiting, parsePeriod, periods,
  type Balances, type ChannelShare, type IncomingOrder, type LowVariant, type OpenWork, type Period, type RecentOrder,
  type TopProduct, type WaitingVariant,
} from "@/lib/queries/dashboard";
import { getSetup } from "@/lib/queries/settings";
import { requireViewer } from "@/lib/session";
import { isDemo } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Panel" };

/** Rolün göremediği iş, sorgudan hiç gelmediği için listeye de girmez. */
function workRows(work: OpenWork, due: DueChannel[] | null): WorkRow[] {
  const row = (key: string, count: number | undefined, text: string, href: string): WorkRow[] =>
    count === undefined ? [] : [{ key, value: String(count), text, href, isDone: count === 0 }];
  return [
    ...row("approve", work.to_approve, "sipariş onay bekliyor", "/orders?status=new"),
    ...row("ship", work.to_ship, "sipariş kargolanacak", "/orders?status=approved"),
    ...row("notify", work.to_notify, "müşterinin beklediği ürün geldi", "/waitlist"),
    ...row("order", work.to_order, "beden tedarikçiden istenecek", "/reports/stock-value"),
    ...row("incoming", work.incoming, "adet mal yolda", "/purchasing"),
    ...(due?.length
      ? due.map((channel) => ({ key: `due-${channel.channel_id}`, value: wholeMoney(channel.expected), text: `TL hakediş, ${channel.channel}`, href: "/accounting/payouts", isDone: false }))
      : work.payout_due === undefined ? [] : [{ key: "due", value: wholeMoney(work.payout_due), text: "TL bekleyen hakediş", href: "/accounting/payouts", isDone: isZero(work.payout_due) }]),
  ];
}

function PeriodLinks({ period }: { period: Period }) {
  return (
    <nav aria-label="Dönem" className="flex rounded-sm bg-card p-1 text-[0.9375rem] font-medium">
      {(Object.keys(periods) as Period[]).map((key) => (
        <Link
          key={key}
          href={hrefWith("/dashboard", { days: key === "30" ? "" : key })}
          scroll={false}
          aria-current={key === period ? "true" : undefined}
          className={cn("rounded-sm px-3 py-1", key === period ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground")}
        >
          {periods[key].label}
        </Link>
      ))}
    </nav>
  );
}

const variantLink = (row: { product_id: number; variant_id: number; product: string; color: string; size: string }) => (
  <Link href={`/products/${row.product_id}?variant=${row.variant_id}`} className="link whitespace-normal">
    {row.product}, {row.color}, {row.size}
  </Link>
);

const channelColumns = (rows: ChannelShare[]): Column<ChannelShare>[] => [
  { title: "Kanal", cell: (row) => <span className="flex items-center gap-1.5"><Swatch color={channelColor(rows.indexOf(row))} />{row.channel}</span> },
  rows[0]?.net_sales === undefined
    ? { title: "Sipariş", isNumber: true, cell: (row) => row.orders }
    : { title: "Satış (TL)", isNumber: true, cell: (row) => wholeMoney(row.net_sales!) },
  rows[0]?.margin === undefined
    ? { title: "Pay", isNumber: true, cell: (row) => `%${Math.round(row.share)}` }
    : { title: "Kâr oranı", isNumber: true, cell: (row) => <span className={cn("font-semibold", row.margin && isNegative(row.margin) && "text-destructive")}>{percent(row.margin ?? null)}</span> },
];

const productColumns = (rows: TopProduct[]): Column<TopProduct>[] => [
  {
    title: "Ürün",
    cell: (row) => (
      <>
        <Link href={`/products/${row.product_id}`} className="link whitespace-normal">{row.product}</Link>
        <div aria-hidden="true" className="mt-1 h-1.5 rounded-sm bg-muted"><div className="h-full rounded-sm bg-chart-1" style={{ width: `${row.share}%` }} /></div>
      </>
    ),
  },
  { title: "Satılan", isNumber: true, cell: (row) => <strong>{row.sold}</strong> },
  { title: "İade", isNumber: true, cell: (row) => row.returned || <span className="text-muted-foreground">0</span> },
  ...(rows[0]?.net_sales === undefined ? [] : [{ title: "Net satış (TL)", isNumber: true, className: "hidden @min-[19.5rem]/panel:table-cell", cell: (row: TopProduct) => wholeMoney(row.net_sales!) }]),
  { title: "Satılabilir", isNumber: true, cell: (row) => row.available },
];

const orderColumns = (withCustomer: boolean): Column<RecentOrder>[] => [
  { title: "No", cell: (row) => <Link href={`/orders/${row.id}`} className="link tabular-nums">{row.id}</Link> },
  ...(withCustomer ? [{
    title: "Müşteri",
    cell: (row: RecentOrder) => <>{row.customer}<div className="text-[0.8125rem] text-muted-foreground @sm/panel:hidden">{row.channel}</div></>,
  }] : []),
  // Dar kutuda kanal müşterinin altına iner.
  { title: "Kanal", className: withCustomer ? "hidden @sm/panel:table-cell" : undefined, cell: (row) => row.channel },
  { title: "Durum", cell: (row) => <OrderStatusText status={row.status} /> },
  { title: "Tutar (TL)", isNumber: true, cell: (row) => money(row.gross) },
];

const lowColumns = (withIncoming: boolean): Column<LowVariant>[] => [
  { title: "Ürün", cell: variantLink },
  {
    title: "Satılabilir",
    isNumber: true,
    cell: (row) => (row.available <= 0
      ? <span className="bg-foreground px-1.5 font-semibold text-card">Bitti</span>
      : <span className="bg-label px-1.5 font-semibold">{row.available}</span>),
  },
  withIncoming
    ? { title: "Yolda", isNumber: true, cell: (row) => row.incoming || <span className="text-muted-foreground">0</span> }
    : { title: "Sınır", isNumber: true, cell: (row) => row.reorder_level },
];

const waitingColumns: Column<WaitingVariant>[] = [
  {
    title: "Ürün",
    cell: (row) => (
      <>
        {variantLink(row)}
        <div className={row.is_ready ? "font-semibold text-good" : "text-muted-foreground"}>{row.is_ready ? "Geldi, haber verin" : "Henüz gelmedi"}</div>
      </>
    ),
  },
  { title: "Bekleyen", isNumber: true, cell: (row) => `${row.people} kişi` },
];

const incomingColumns: Column<IncomingOrder>[] = [
  { title: "Tedarikçi", cell: (row) => <Link href={`/purchasing/${row.id}`} className="link whitespace-normal">{row.supplier}</Link> },
  { title: "İstenen", isNumber: true, cell: (row) => row.ordered },
  { title: "Yolda", isNumber: true, cell: (row) => <strong>{row.remaining}</strong> },
];

function BalanceList({ balances }: { balances: Balances }) {
  const rows: { label: string; value: string; href: string; isPart?: boolean }[] = [
    { label: "Bankada", value: balances.bank, href: "/accounting/trial-balance" },
    { label: "Kanallardan alacak", value: balances.receivable, href: "/accounting/payouts" },
    { label: "yatması beklenen", value: balances.payout_due, href: "/accounting/payouts", isPart: true },
    { label: "Depodaki mal", value: balances.stock_value, href: "/reports/stock-value" },
    { label: "30 gündür satılmayan", value: balances.idle_stock, href: "/reports/variant-sales", isPart: true },
    { label: "Satıcılara borç", value: balances.supplier_debt, href: "/accounting/trial-balance" },
  ];
  return (
    <dl className="-my-1 flex flex-1 flex-col">
      {rows.map(({ label, value, href, isPart }, index) => (
        <div key={label} className={cn("flex flex-1 items-center justify-between gap-3 py-1.5", index > 0 && !isPart && "border-t", isPart && "pl-3 text-[0.8125rem] text-muted-foreground")}>
          <dt>{label}</dt>
          <dd className="num"><Link href={href} className={cn("hover:underline", !isPart && "font-semibold")}>{money(value)}</Link></dd>
        </div>
      ))}
    </dl>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const viewer = await requireViewer();
  const setup = await getSetup();
  if (!setup.has_order) {
    return (
      <Slip>
        <h1 className="text-2xl font-bold">Üç adımda kurulum</h1>
        <p className="mt-1 mb-3 text-muted-foreground">Sipariş girilince panel burada açılır.</p>
        <SetupSteps setup={setup} viewer={viewer} />
      </Slip>
    );
  }

  const period = parsePeriod(param(await searchParams, "days"));
  const lens = lensFor(viewer);
  const canSeeIncoming = can(viewer, "purchasing.view");
  const canSeeAccounting = can(viewer, "accounting.view");
  // Son kutu role göre: muhasebeyi görene para, satışa bekleyen müşteri, depoya yoldaki mal. Gerçek kurulumda
  // bekleyen listesi kapalıdır; satışa yerine yoldaki mal çıkmaz, onu görme izni yoktur.
  const lastPanel = canSeeAccounting ? "money" : can(viewer, "waitlist.edit") ? "waiting" : canSeeIncoming ? "incoming" : null;

  const [demo, metrics, buckets, costs, channels, work, due, products, sizes, reasons, topReturned, orders, shelf, balances, waiting, incoming] =
    await Promise.all([
      isDemo(),
      listMetrics(period, lens),
      listBuckets(period, lens),
      can(viewer, "cost.view") ? getCostSplit(period) : [],
      listChannelShares(period, lens),
      getOpenWork(viewer),
      can(viewer, "accounting.edit") ? listDueChannels() : null,
      listTopProducts(period, lens),
      listShoeSizes(period),
      listReturnReasons(period),
      getTopReturned(period),
      listRecentOrders(),
      listLowShelf(canSeeIncoming),
      lastPanel === "money" ? getBalances() : null,
      lastPanel === "waiting" ? listWaiting() : null,
      lastPanel === "incoming" ? listIncoming() : null,
    ]);

  const { label } = periods[period];
  const hasChange = metrics.some((metric) => metric.change !== null);
  const total = metrics.find((metric) => metric.key === (lens === "units" ? "orders" : "net_sales"))!.value ?? "0";

  return (
    <div data-wide className="@container">
      <PageHeader
        title="Panel"
        description={`${dayName(new Date())}. Rakamlar son ${label} için${hasChange ? `, oklar önceki ${label} ile karşılaştırır` : ""}.`}
      >
        <PeriodLinks period={period} />
        {demo && can(viewer, "orders.edit") && <ActionButton action={createSampleOrder}>Örnek sipariş getir</ActionButton>}
      </PageHeader>

      <div className="grid gap-3 @2xl:grid-cols-2 @min-[60rem]:grid-cols-12 @min-[60rem]:gap-4 *:min-w-0">
        <div className="@2xl:col-span-2 @min-[60rem]:col-span-12"><MetricStrip metrics={metrics} buckets={buckets} /></div>

        <Panel title="Bekleyen işler" note="şu an" className="@2xl:col-span-2 @min-[60rem]:col-span-3">
          <WorkList rows={workRows(work, due)} />
        </Panel>

        <TrendCard buckets={buckets} lens={lens} className="@2xl:col-span-2 @min-[60rem]:col-span-5 @min-[70rem]:col-span-6">
          <CostSplit parts={costs} />
        </TrendCard>

        <Panel title="Kanallar" href={lens === "profit" ? "/reports/channel-profit" : undefined} linkText="Rapor" className="@min-[60rem]:col-span-4 @min-[70rem]:col-span-3">
          {channels.every((row) => row.share === 0) ? (
            <Empty>{lens === "units" ? "Bu dönemde kargolanan sipariş yok." : "Bu dönemde net satış yok."}</Empty>
          ) : (
            <>
              <ChannelDonut channels={channels} center={lens === "units" ? total : wholeMoney(total)} unit={lens === "units" ? "sipariş" : "TL satış"} />
              <div className="mt-auto pt-2"><DataTable rows={channels} rowKey={(row) => row.channel_id} columns={channelColumns(channels)} /></div>
            </>
          )}
        </Panel>

        <Panel title="En çok satanlar" href="/reports/variant-sales" linkText="Rapor" className="@min-[60rem]:col-span-5">
          {products.length === 0
            ? <Empty>Bu dönemde satış yok.</Empty>
            : <DataTable rows={products} rowKey={(row) => row.product_id} columns={productColumns(products)} />}
        </Panel>

        <Panel title="Ayakkabı numaraları" className="@min-[60rem]:col-span-4">
          <Legend items={[{ label: "Satılan", color: "var(--chart-1)" }, { label: "Şu an satılabilir", color: "var(--chart-rest)" }]} />
          {sizes.length === 0 ? <Empty>Kayıtlı ayakkabı yok.</Empty> : <SizeBars sizes={sizes} />}
        </Panel>

        <Panel title="Neden iade geliyor?" href="/reports/returns" linkText="Rapor" className="@min-[60rem]:col-span-3">
          {reasons.length === 0
            ? <Empty>Bu dönemde iade gelmedi.</Empty>
            : <BarList color="var(--chart-3)" rows={reasons.map((row) => ({ key: row.reason, label: returnReasonLabels[row.reason], value: `${row.units} adet`, share: row.share }))} />}
          {topReturned && (
            <p className="mt-3 border-t pt-2.5 text-pretty">
              En çok <Link href={`/products/${topReturned.product_id}`} className="link">{topReturned.product}</Link> geri geldi, {topReturned.units} adet.
            </p>
          )}
        </Panel>

        <Panel title="Son siparişler" href="/orders" className="@min-[60rem]:col-span-5">
          {orders.length === 0
            ? <Empty>Henüz sipariş yok.</Empty>
            : <DataTable rows={orders} rowKey={(row) => row.id} columns={orderColumns(demo)} />}
        </Panel>

        <Panel title="Azalan bedenler" note="şu an" href="/reports/stock-value" linkText={`Hepsi (${shelf.total})`} className={lastPanel ? "@min-[60rem]:col-span-4" : "@min-[60rem]:col-span-7"}>
          {shelf.rows.length === 0
            ? <Empty>Sınırın altına inen beden yok.</Empty>
            : <DataTable rows={shelf.rows} rowKey={(row) => row.variant_id} columns={lowColumns(canSeeIncoming)} />}
        </Panel>

        {balances && (
          <Panel title="Para durumu" note="şu an, TL" className="@2xl:col-span-2 @min-[60rem]:col-span-3"><BalanceList balances={balances} /></Panel>
        )}
        {waiting && (
          <Panel title="Bekleyen müşteriler" href="/waitlist" linkText={`Hepsi (${waiting.total})`} className="@2xl:col-span-2 @min-[60rem]:col-span-3">
            {waiting.rows.length === 0
              ? <Empty>Bekleyen müşteri yok.</Empty>
              : <DataTable rows={waiting.rows} rowKey={(row) => row.variant_id} columns={waitingColumns} />}
          </Panel>
        )}
        {incoming && (
          <Panel title="Yoldaki mal" note="şu an" href="/purchasing" className="@2xl:col-span-2 @min-[60rem]:col-span-3">
            {incoming.length === 0
              ? <Empty>Tedarikçiden beklenen mal yok.</Empty>
              : <DataTable rows={incoming} rowKey={(row) => row.id} columns={incomingColumns} />}
          </Panel>
        )}
      </div>
    </div>
  );
}
