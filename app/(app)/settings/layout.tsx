import { Nav } from "@/components/nav";
import { requirePermission } from "@/lib/session";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  await requirePermission("settings.edit");
  return (
    <>
      <Nav
        label="Ayarlar"
        className="-mt-3 mb-6 border-b border-input"
        items={[
          { href: "/settings", label: "Kanallar" },
          { href: "/settings/suppliers", label: "Tedarikçiler" },
        ]}
      />
      {children}
    </>
  );
}
