import { roleLabels } from "@/lib/labels";
import { roles, type Role } from "@/lib/permissions";
import { InputField } from "./field";

const roleHints: Record<Role, string> = {
  admin: "Ayarlar, ürünler, kullanıcılar, maliyet ve kâr",
  sales: "Sipariş ve iade; maliyeti ve kârı görmez",
  warehouse: "Kargolama, mal kabul, sayım; maliyeti görmez",
  accounting: "Fişler, mizan, hakediş girişi, maliyet ve kâr",
};

/** Kişinin adı ve rolleri. İşi tek başına yürüten kişide Yönetici ile Muhasebe birlikte işaretlenir. */
export function UserFields({ name, roles: current = [] }: { name?: string; roles?: Role[] }) {
  return (
    <>
      <InputField name="name" label="Adı" defaultValue={name} required minLength={2} maxLength={60} />
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Rolleri</legend>
        {roles.map((role) => (
          <label key={role} className="flex cursor-pointer gap-3 border-b py-2.5 last:border-0">
            <input type="checkbox" name="roles" value={role} defaultChecked={current.includes(role)} className="mt-0.5 size-5 shrink-0 accent-primary" />
            <span>
              <span className="font-semibold">{roleLabels[role]}</span>
              <span className="block text-sm text-muted-foreground">{roleHints[role]}</span>
            </span>
          </label>
        ))}
        <p className="mt-1.5 text-sm text-muted-foreground">Birden çok rol seçilebilir. Hakedişi yalnızca Muhasebe rolü girer.</p>
      </fieldset>
    </>
  );
}
