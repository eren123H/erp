import { cn } from "@/lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

export type Column<T> = { title: string; isNumber?: boolean; className?: string; cell: (row: T) => React.ReactNode };

/** Sütun listesinden tablo. Rol görmemeliyse sütun listeye hiç eklenmez. */
export function DataTable<T>({ rows, columns, rowKey }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => React.Key }) {
  return (
    <Table className="text-[0.9375rem]">
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead key={column.title} className={cn(column.isNumber && "num", column.className)}>{column.title}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={rowKey(row)}>
            {columns.map((column) => (
              <TableCell key={column.title} className={cn(column.isNumber && "num", column.className)}>{column.cell(row)}</TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
