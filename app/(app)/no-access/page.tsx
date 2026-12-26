import type { Metadata } from "next";
import { Slip } from "@/components/slip";
import { roleLabels } from "@/lib/labels";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Yetki yok" };

export default async function NoAccessPage() {
  const role = await requireRole();
  return (
    <Slip>
      <h1 className="text-2xl font-bold">Bu ekran {roleLabels[role]} rolüne kapalı</h1>
      <p className="mt-2">Menünün altındaki “Değiştir” ile başka bir rol seçebilirsiniz.</p>
    </Slip>
  );
}
