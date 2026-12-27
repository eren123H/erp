import { dateTime, money, percent } from "@/lib/format";
import { whoLabel } from "@/lib/labels";
import type { Change } from "@/lib/queries/changes";
import { DataTable } from "./data-table";
import { LimitNote } from "./filters";
import { Empty } from "./page-header";

const tl = (value: string) => `${money(value)} TL`;
const plain = (value: string) => value;

/** Defterdeki sütunların ekrandaki adı ve yazılışı. */
const fields: Record<string, [label: string, format: (value: string) => string]> = {
  created: ["Eklendi", plain],
  name: ["Ad", plain],
  category: ["Kategori", plain],
  price: ["Satış fiyatı", tl],
  vat_rate: ["KDV", percent],
  is_marketplace: ["Tür", (value) => (value === "true" ? "Pazaryeri" : "Kendi sitemiz")],
  commission_rate: ["Komisyon", percent],
  withholding_rate: ["Stopaj", percent],
  shipping_fee: ["Kargo", tl],
  service_vat_rate: ["Hizmet KDV'si", percent],
};

/** Kim, ne zaman, neyi neden neye çevirdi. withRecord: birkaç kaydın değişiklikleri bir aradaysa adları da yazılır. */
export function ChangeList({ changes, withRecord = false }: { changes: Change[]; withRecord?: boolean }) {
  if (changes.length === 0) return <Empty>Kayıtlı değişiklik yok.</Empty>;
  const show = (field: string, value: string | null) => (value === null ? "" : fields[field][1](value));
  return (
    <>
      <DataTable
        rows={changes}
        rowKey={(change) => change.id}
        columns={[
          { title: "Tarih", cell: (change) => dateTime(change.changed_at) },
          {
            title: "Ne değişti",
            className: "whitespace-normal",
            cell: (change) => (
              <>
                {withRecord && `${change.record}: `}{fields[change.field][0]}
                {/* Telefonda öteki sütunlar sığmaz, bilgisi buraya iner. */}
                <span className="block text-muted-foreground sm:hidden">
                  {change.new_value !== null && `${show(change.field, change.old_value)} yerine ${show(change.field, change.new_value)}, `}
                  {whoLabel(change.person, change.role)}
                </span>
              </>
            ),
          },
          { title: "Önce", isNumber: true, className: "max-sm:hidden", cell: (change) => <span className="text-muted-foreground">{show(change.field, change.old_value)}</span> },
          { title: "Sonra", isNumber: true, className: "font-semibold max-sm:hidden", cell: (change) => show(change.field, change.new_value) },
          { title: "Kim", className: "max-sm:hidden", cell: (change) => whoLabel(change.person, change.role) },
        ]}
      />
      <LimitNote rows={changes} />
    </>
  );
}
