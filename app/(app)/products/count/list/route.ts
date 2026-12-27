import { csvResponse } from "@/lib/import/response";
import { countList } from "@/lib/import/samples";
import { listCountableVariants } from "@/lib/queries/import";
import { requirePermission } from "@/lib/session";

/** Bütün varyantlar, "Sayılan adet" sütunu boş. */
export async function GET() {
  await requirePermission("stock.adjust");
  return csvResponse("sayim-listesi.csv", countList(await listCountableVariants()));
}
