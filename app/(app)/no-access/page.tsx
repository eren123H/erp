import type { Metadata } from "next";
import { Slip } from "@/components/slip";
import { roleLabels } from "@/lib/labels";
import { requireViewer } from "@/lib/session";

export const metadata: Metadata = { title: "Yetki yok" };

export default async function NoAccessPage() {
  const viewer = await requireViewer();
  const roles = viewer.roles.map((role) => roleLabels[role]).join(" ve ");
  return (
    <Slip>
      <h1 className="text-2xl font-bold">Bu ekran {roles} {viewer.roles.length > 1 ? "rollerine" : "rolüne"} kapalı</h1>
      <p className="mt-2">
        {viewer.isDemo ? "Menünün altındaki “Değiştir” ile başka bir rol seçebilirsiniz."
          : viewer.roles.includes("admin") ? "Kendinize Ayarlar, Kullanıcılar ekranından rol ekleyebilirsiniz. Bekleyenler listesi bu kurulumda herkese kapalıdır."
          : "Bu ekranla işiniz varsa yöneticiden rol isteyin."}
      </p>
    </Slip>
  );
}
