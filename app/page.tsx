import { redirect } from "next/navigation";
import { Slip } from "@/components/slip";
import { Button } from "@/components/ui/button";
import { signIn } from "@/lib/actions/session";
import { roleLabels } from "@/lib/labels";
import { roles, type Role } from "@/lib/permissions";
import { getRole } from "@/lib/session";
import { canPickRole, isDemo } from "@/lib/settings";

const roleDescriptions: Record<Role, string> = {
  admin: "Hakediş girişi dışında her şeyi yapar, maliyeti ve kârı görür. İlk kez bakıyorsanız bunu seçin.",
  sales: "Sipariş girer ve onaylar, bekleyen müşterileri yönetir. Maliyeti ve kârı görmez.",
  warehouse: "Mal kabul yapar, kargolar, sayım ve hasar girer. Muhasebeyi görmez.",
  accounting: "Fişleri ve mizanı görür, pazaryerinden yatan parayı kaydeder.",
};

export default async function SignInPage() {
  if (await getRole()) redirect("/dashboard");
  if (!(await canPickRole())) return <SignInClosed />;

  return (
    <main className="px-3 py-8 sm:py-16">
      <Slip>
        <h1 className="text-3xl font-extrabold sm:text-4xl">Dokuzuncu Kulvar</h1>
        <p className="mt-3 max-w-[60ch] text-lg">
          Spor giyim ve ayakkabı satan bir e-ticaret firmasının ERP’si. Bir siparişi kargolayın; stokta, muhasebede ve
          kârda neyin değiştiğini tek ekranda görün.
        </p>

        <h2 className="mt-8 mb-1 font-bold text-primary">Hangi rolle bakmak istersiniz?</h2>
        <form action={signIn}>
          <ul>
            {roles.map((role) => (
              <li key={role} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b py-4 last:border-0">
                <div className="min-w-0 flex-1 basis-72">
                  <h3 className="text-lg font-bold">{roleLabels[role]}</h3>
                  <p className="text-muted-foreground">{roleDescriptions[role]}</p>
                </div>
                <Button name="role" value={role} size="lg" variant={role === "admin" ? "default" : "outline"}>
                  {roleLabels[role]} olarak gir
                </Button>
              </li>
            ))}
          </ul>
        </form>

        <p className="mt-6 text-sm text-muted-foreground">
          {(await isDemo())
            ? "Portföy projesidir. Firma, müşteri ve rakamlar uydurmadır. Şifre yoktur, veriler her gece baştan kurulur."
            : "Bu bilgisayardaki deneme kurulumu. Girdiğiniz kayıtlar silinmez, yayınlanan sitede bu ekran kapalıdır."}
        </p>
      </Slip>
    </main>
  );
}

/** Demo olmayan kurulum. Şifreli giriş Aşama 7'de gelecek; o zamana kadar içeri kimse alınmaz. */
function SignInClosed() {
  return (
    <main className="px-3 py-8 sm:py-16">
      <Slip>
        <h1 className="text-2xl font-bold">Giriş kapalı</h1>
        <p className="mt-2 max-w-[60ch]">
          Şifresiz rol seçimi yalnızca demoda açıktır. Bu veritabanı demo değil, şifreli giriş de henüz eklenmedi.
        </p>
      </Slip>
    </main>
  );
}
