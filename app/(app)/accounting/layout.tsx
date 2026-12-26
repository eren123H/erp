import { Nav } from "@/components/nav";
import { requirePermission } from "@/lib/session";

export default async function AccountingLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("accounting.view");
  return (
    <>
      <Nav
        label="Muhasebe"
        className="-mt-3 mb-6 border-b border-input"
        items={[
          { href: "/accounting", label: "Fişler" },
          { href: "/accounting/trial-balance", label: "Mizan" },
          { href: "/accounting/payouts", label: "Hakediş" },
        ]}
      />
      {children}
      <p className="mt-6 text-sm text-muted-foreground">
        Hesap planı ve fişler portföy için sadeleştirildi, mali müşavir kontrolünden geçmedi.
      </p>
    </>
  );
}
