import Link from "next/link";
import { isNegative, isZero, money, signed, signedMoney } from "@/lib/format";
import { journalKindLabels, movementLabels } from "@/lib/labels";
import type { OrderEntryLine } from "@/lib/queries/accounting";
import type { BankAmounts, OrderLine, Profit, ReceivableTrace, ReservationTrace, StockTrace } from "@/lib/queries/sales";
import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "./ui/table";

const eventLabels = { approved: "Onay", shipped: "Kargo", cancelled: "İptal" };

/** Önce, değişim, sonra. Her satır kendi kaydına götürür. */
function ChangeTable({ caption, children, hasNames = true }: { caption: string; children: React.ReactNode; hasNames?: boolean }) {
  return (
    <Table className="text-[0.9375rem] sm:table-fixed max-sm:[&_:is(td,th)]:px-1">
      <caption className="sr-only">{caption}</caption>
      <TableHeader>
        <TableRow>
          <TableHead className={cn("sm:w-[24%]", !hasNames && "max-sm:hidden")}><span className="sr-only">Kalem</span></TableHead>
          <TableHead className="num">Önce</TableHead>
          <TableHead className="num">Değişim</TableHead>
          <TableHead className="num">Sonra</TableHead>
          <TableHead className="sm:w-[26%]">Kaynak</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>{children}</TableBody>
    </Table>
  );
}

function ChangeRow({ name, isNameRedundant = false, before, change, after, isMinus, source }: {
  name: string;
  /** Başlık zaten aynı şeyi söylüyorsa ad telefonda gizlenir, rakamlara yer kalır. */
  isNameRedundant?: boolean;
  before: string | number;
  change: string;
  after: string | number;
  isMinus: boolean;
  source: React.ReactNode;
}) {
  return (
    <TableRow>
      <TableCell className={cn(isNameRedundant && "max-sm:hidden")}>{name}</TableCell>
      <TableCell className="num text-muted-foreground">{before}</TableCell>
      <TableCell className={cn("num font-bold", isMinus ? "text-destructive" : "text-primary")}>{change}</TableCell>
      <TableCell className="num font-bold">{after}</TableCell>
      <TableCell className="whitespace-normal">{source}</TableCell>
    </TableRow>
  );
}

export function StockTraceTable({ lines, stock, reservations }: { lines: OrderLine[]; stock: StockTrace[]; reservations: ReservationTrace[] }) {
  return (
    <div className="grid gap-5">
      {lines.map((line) => (
        <div key={line.id}>
          {lines.length > 1 && <h3 className="font-semibold">{line.label}</h3>}
          <ChangeTable caption={`${line.label}, stok değişiklikleri`}>
            {stock.filter((move) => move.variant_id === line.variant_id).map((move) => (
              <ChangeRow
                key={move.id}
                name="Eldeki"
                before={move.before}
                change={signed(move.change)}
                after={move.after}
                isMinus={move.change < 0}
                source={
                  <Link className="link" href={`/products/${line.product_id}?variant=${line.variant_id}&movement=${move.id}#m-${move.id}`}>
                    {movementLabels[move.type]}
                  </Link>
                }
              />
            ))}
            {reservations.filter((move) => move.variant_id === line.variant_id).map((move) => (
              <ChangeRow
                key={move.event}
                name="Ayrılan"
                before={move.before}
                change={signed(move.change)}
                after={move.after}
                isMinus={move.change < 0}
                source={eventLabels[move.event]}
              />
            ))}
          </ChangeTable>
        </div>
      ))}
    </div>
  );
}

export function ReceivableTraceTable({ rows }: { rows: ReceivableTrace[] }) {
  return (
    <ChangeTable caption="Bu siparişin alacağı" hasNames={false}>
      {rows.map((row) => {
        const label = journalKindLabels[row.kind];
        return (
          <ChangeRow
            key={row.payout_id ? `payout-${row.payout_id}` : row.journal_entry_id}
            name="Alacak"
            isNameRedundant
            before={money(row.before)}
            change={signedMoney(row.change)}
            after={money(row.after)}
            isMinus={isNegative(row.change)}
            source={
              <Link className="link" href={row.payout_id ? `/accounting/payouts/${row.payout_id}` : `/accounting/entries/${row.journal_entry_id}`}>
                {label}
              </Link>
            }
          />
        );
      })}
    </ChangeTable>
  );
}

/** Fişler tek tabloda, her fiş kendi başlığının altında. */
export function EntryTable({ lines }: { lines: OrderEntryLine[] }) {
  const entries = [...new Set(lines.map((line) => line.journal_entry_id))];
  return (
    <Table className="text-[0.9375rem]">
      <TableHeader>
        <TableRow>
          <TableHead>Fiş ve hesap</TableHead>
          <TableHead className="num">Borç</TableHead>
          <TableHead className="num">Alacak</TableHead>
        </TableRow>
      </TableHeader>
      {entries.map((entry) => {
        const own = lines.filter((line) => line.journal_entry_id === entry);
        return (
          <TableBody key={entry} className="border-b">
            <TableRow className="border-0">
              <TableHead colSpan={3} scope="rowgroup" className="h-auto pt-3 pb-0">
                <Link className="link" href={`/accounting/entries/${entry}`}>{journalKindLabels[own[0].kind]}, fiş {entry}</Link>
              </TableHead>
            </TableRow>
            {own.map((line) => (
              <TableRow key={line.code} className="border-0">
                <TableCell className="py-1 whitespace-normal">
                  <span className="mr-2 tabular-nums">{line.code}</span>
                  {line.name}
                </TableCell>
                <TableCell className="num py-1">{isZero(line.debit) ? "" : money(line.debit)}</TableCell>
                <TableCell className="num py-1">{isZero(line.credit) ? "" : money(line.credit)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        );
      })}
    </Table>
  );
}

function Breakdown({ rows, total }: { rows: [label: string, value: string][]; total: [label: string, value: string] }) {
  return (
    <Table className="text-[0.9375rem]">
      <TableBody>
        {rows.map(([label, value]) => (
          <TableRow key={label}>
            <TableCell className="whitespace-normal">{label}</TableCell>
            <TableCell className="num">{value}</TableCell>
          </TableRow>
        ))}
      </TableBody>
      <TableFooter className="border-t-2 border-foreground bg-transparent">
        <TableRow className="hover:bg-transparent">
          <TableCell className="text-lg font-bold">{total[0]}</TableCell>
          <TableCell className={cn("num text-lg font-bold", isNegative(total[1]) && "text-destructive")}>{money(total[1])}</TableCell>
        </TableRow>
      </TableFooter>
    </Table>
  );
}

/** Giderler eksi işaretiyle yazılır; değer veritabanından artı gelir. */
const minus = (value: string) => (isZero(value) ? money(value) : isNegative(value) ? money(value.slice(1)) : money(`-${value}`));

export const ProfitTable = ({ profit }: { profit: Profit }) => (
  <Breakdown
    rows={[
      ["Net satış", money(profit.net_sales)],
      ["Ürün maliyeti", minus(profit.product_cost)],
      ["Komisyon", minus(profit.commission)],
      ["Kargo", minus(profit.shipping)],
    ]}
    total={["Kâr", profit.profit]}
  />
);

export const BankTable = ({ bank }: { bank: BankAmounts }) => (
  <Breakdown
    rows={[
      ["Satış", money(bank.gross)],
      ["Komisyon", minus(bank.commission)],
      ["Kargo", minus(bank.shipping)],
      ["Stopaj", minus(bank.withholding)],
    ]}
    total={["Bankaya kalan", bank.payable]}
  />
);
