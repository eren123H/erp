import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { isZero, money } from "@/lib/format";
import { getTrialBalanceCheck, listTrialBalance } from "@/lib/queries/accounting";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Mizan" };

const orBlank = (value: string) => (isZero(value) ? "" : money(value));

export default async function TrialBalancePage() {
  await requirePermission("accounting.view");
  const [rows, check] = await Promise.all([listTrialBalance(), getTrialBalanceCheck()]);
  if (!check) return null;

  return (
    <>
      <PageHeader title="Mizan" description="Bütün hesapların toplamı. Borç ve alacak sütunları eşit değilse bir yerde hata vardır." />
      <Sheet>
        <ul className="mb-4 grid gap-1.5">
          <Check ok={check.is_balanced} text={check.is_balanced ? `Borç ve alacak eşit: ${money(check.debit)} TL` : `Borç ${money(check.debit)}, alacak ${money(check.credit)}. Eşit değil.`} />
          <Check
            ok={check.is_stock_matching}
            text={check.is_stock_matching
              ? `153 Ticari Mallar, depodaki malın değeriyle tutuyor: ${money(check.stock_value)} TL`
              : `153 Ticari Mallar ${money(check.goods_balance)}, depodaki mal ${money(check.stock_value)}. Tutmuyor.`}
          />
        </ul>
        <Table className="text-[0.9375rem]">
          <TableHeader>
            <TableRow>
              <TableHead>Hesap</TableHead>
              <TableHead className="num">Borç</TableHead>
              <TableHead className="num">Alacak</TableHead>
              <TableHead className="num">Borç kalanı</TableHead>
              <TableHead className="num">Alacak kalanı</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.code}>
                <TableCell className="min-w-36 whitespace-normal"><span className="mr-2 tabular-nums">{row.code}</span>{row.name}</TableCell>
                <TableCell className="num">{orBlank(row.debit)}</TableCell>
                <TableCell className="num">{orBlank(row.credit)}</TableCell>
                <TableCell className="num">{orBlank(row.debit_balance)}</TableCell>
                <TableCell className="num">{orBlank(row.credit_balance)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter className="border-t-2 border-foreground bg-transparent">
            <TableRow className="font-bold hover:bg-transparent">
              <TableCell>Toplam</TableCell>
              <TableCell className="num">{money(check.debit)}</TableCell>
              <TableCell className="num">{money(check.credit)}</TableCell>
              <TableCell className="num">{money(check.debit_balance)}</TableCell>
              <TableCell className="num">{money(check.credit_balance)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
      </Sheet>
    </>
  );
}

const Check = ({ ok, text }: { ok: boolean; text: string }) => (
  <li className={ok ? "border-l-4 border-primary pl-3" : "border-l-4 border-destructive pl-3 font-bold text-destructive"}>{text}</li>
);
