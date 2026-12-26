import Link from "next/link";
import { Nav, type NavItem } from "@/components/nav";
import { signOut } from "@/lib/actions/session";
import { roleLabels } from "@/lib/labels";
import { can } from "@/lib/permissions";
import { requireRole } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const role = await requireRole();
  const items: NavItem[] = [
    { href: "/orders", label: "Siparişler" },
    { href: "/products", label: "Ürünler" },
    ...(can(role, "purchasing.view") ? [{ href: "/purchasing", label: "Satın alma" }] : []),
    ...(can(role, "waitlist.view") ? [{ href: "/waitlist", label: "Bekleyenler" }] : []),
    ...(can(role, "accounting.view") ? [{ href: "/accounting", label: "Muhasebe" }] : []),
    { href: "/reports", label: "Raporlar" },
  ];

  return (
    <>
      <header className="border-b-2 border-foreground bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 px-4 sm:px-6">
          <Link href="/orders" className="py-2.5 text-lg font-extrabold">
            Dokuzuncu Kulvar
          </Link>
          <Nav items={items} label="Ana menü" className="order-last w-full lg:order-none lg:w-auto lg:flex-1" />
          <form action={signOut} className="ml-auto flex items-center gap-3 text-sm">
            <span>
              Rol: <strong>{roleLabels[role]}</strong>
            </span>
            <button type="submit" className="link cursor-pointer py-2">
              Değiştir
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-3 py-6 sm:px-6 sm:py-8">{children}</main>
    </>
  );
}
