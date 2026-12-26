import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { can } from "@/lib/permissions";
import { reportsFor } from "@/lib/queries/reports";
import { requireRole } from "@/lib/session";

export const metadata: Metadata = { title: "Raporlar" };

export default async function ReportsPage() {
  const role = await requireRole();

  return (
    <>
      <PageHeader title="Raporlar" description="Her rapor veritabanında duran bir SQL görünümüdür. Raporu açınca sorgusunu da okuyabilirsiniz." />
      <Sheet>
        <ul>
          {reportsFor(role).map((report) => (
            <li key={report.slug} className="border-b py-4 last:border-0">
              <h2 className="text-lg font-bold"><Link href={`/reports/${report.slug}`} className="link">{report.title}</Link></h2>
              <p>{report.question}</p>
            </li>
          ))}
        </ul>
        {!can(role, "cost.view") && (
          <p className="border-t py-3 text-sm text-muted-foreground">
            Kâr ve hakediş raporlarını, bir de maliyet ve stok değeri tutarlarını Yönetici ve Muhasebe rolleri görür.
          </p>
        )}
      </Sheet>
    </>
  );
}
