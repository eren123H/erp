import { redirect } from "next/navigation";
import { PasswordForm } from "@/components/password-form";
import { InputField } from "@/components/field";
import { Slip } from "@/components/slip";
import { Button } from "@/components/ui/button";
import { enterDemo, signIn } from "@/lib/actions/session";
import { roleLabels } from "@/lib/labels";
import { roles, type Role } from "@/lib/permissions";
import { hasUsers } from "@/lib/queries/users";
import { getAccount, getViewer } from "@/lib/session";
import { isDemo } from "@/lib/settings";

const roleDescriptions: Record<Role, string> = {
  admin: "Hakediş girişi dışında her şeyi yapar, maliyeti ve kârı görür. İlk kez bakıyorsanız bunu seçin.",
  sales: "Sipariş girer ve onaylar, bekleyen müşterileri yönetir. Maliyeti ve kârı görmez.",
  warehouse: "Mal kabul yapar, kargolar, sayım ve hasar girer. Muhasebeyi görmez.",
  accounting: "Fişleri ve mizanı görür, pazaryerinden yatan parayı kaydeder.",
};

export default async function SignInPage() {
  if (await getViewer()) redirect("/dashboard");
  if (await getAccount()) redirect("/password");
  return <main className="px-3 py-8 sm:py-16">{(await isDemo()) ? <RolePicker /> : <SignIn />}</main>;
}

function RolePicker() {
  return (
    <Slip>
      <h1 className="text-3xl font-extrabold sm:text-4xl">Dokuzuncu Kulvar</h1>
      <p className="mt-3 max-w-[60ch] text-lg">
        Spor giyim ve ayakkabı satan bir e-ticaret firmasının ERP’si. Bir siparişi kargolayın; stokta, muhasebede ve
        kârda neyin değiştiğini tek ekranda görün.
      </p>

      <h2 className="mt-8 mb-1 font-bold text-primary">Hangi rolle bakmak istersiniz?</h2>
      <form action={enterDemo}>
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
        Portföy projesidir. Firma, müşteri ve rakamlar uydurmadır. Şifre yoktur, veriler her gece baştan kurulur.
      </p>
    </Slip>
  );
}

/** Gerçek kurulum. Dışarıdan üye olunmaz; hesabı yönetici açar, ilk yönetici terminalden açılır. */
async function SignIn() {
  const isReady = await hasUsers();
  return (
    <Slip className="max-w-md">
      <h1 className="text-3xl font-extrabold">Dokuzuncu Kulvar</h1>
      {isReady ? (
        <>
          <PasswordForm action={signIn} submit="Gir" pendingText="Giriş yapılıyor…">
            <InputField name="username" label="Kullanıcı adı" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={60} />
            <InputField name="password" label="Şifre" type="password" autoComplete="current-password" required />
          </PasswordForm>
          <p className="mt-6 text-sm text-muted-foreground">Şifrenizi unuttuysanız yöneticiniz size geçici bir şifre verebilir.</p>
        </>
      ) : (
        <>
          <p className="mt-3">Bu kurulumda henüz kullanıcı yok. İlk yöneticiyi, programın kurulu olduğu bilgisayarda terminalden açın:</p>
          <pre className="mt-3 overflow-x-auto bg-muted px-3 py-2 text-sm">npm run user:admin</pre>
          <p className="mt-3 text-sm text-muted-foreground">
            Programı <code>npm run dev:local -- --empty</code> ile açtıysanız komutun sonuna <code>-- --empty</code> ekleyin.
          </p>
        </>
      )}
    </Slip>
  );
}
