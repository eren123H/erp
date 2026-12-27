import { Nav } from "@/components/nav";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requirePermission("settings.edit");
  return (
    <>
      <Nav
        label="Ayarlar"
        className="-mt-3 mb-6 border-b border-input"
        items={[
          { href: "/settings", label: "Kanallar" },
          { href: "/settings/suppliers", label: "Tedarikçiler" },
          ...(can(viewer, "users.edit") ? [{ href: "/settings/users", label: "Kullanıcılar" }] : []),
        ]}
      />
      {children}
    </>
  );
}
