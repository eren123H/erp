import { csvResponse } from "@/lib/import/response";
import { sampleProducts } from "@/lib/import/samples";
import { requirePermission } from "@/lib/session";

export async function GET() {
  await requirePermission("products.edit");
  return csvResponse("ornek-urunler.csv", sampleProducts);
}
