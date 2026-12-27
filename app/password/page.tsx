import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { InputField } from "@/components/field";
import { PasswordForm } from "@/components/password-form";
import { Slip } from "@/components/slip";
import { Button } from "@/components/ui/button";
import { changePassword, signOut } from "@/lib/actions/session";
import { sessionMessages } from "@/lib/actions/run";
import { getAccount } from "@/lib/session";

export const metadata: Metadata = { title: "Şifre değiştir" };

/** Geçici şifreyle giren kendi şifresini burada belirler; öbür ekranlar o zamana kadar kapalıdır. */
export default async function PasswordPage() {
  const account = await getAccount();
  if (!account) redirect("/");

  return (
    <main className="px-3 py-8 sm:py-16">
      <Slip className="max-w-md">
        <h1 className="text-2xl font-bold">{account.must_change_password ? "Kendi şifrenizi belirleyin" : "Şifremi değiştir"}</h1>
        {account.is_password_expired ? (
          <p className="mt-3">{sessionMessages.expired}</p>
        ) : (
          <>
            <p className="mt-2 text-muted-foreground">
              {account.must_change_password && "Size verilen şifre geçici. "}
              En az 15 karakter; üç dört kelimelik, yalnızca sizin aklınıza gelecek bir cümle yazın. Büyük harf ya da rakam şart değil.
            </p>
            <PasswordForm action={changePassword} submit="Şifremi değiştir">
              {/* Şifre yöneticisi yeni şifreyi doğru hesaba kaydetsin. */}
              <input type="hidden" name="username" autoComplete="username" value={account.username} readOnly />
              <InputField name="current" label={account.must_change_password ? "Size verilen şifre" : "Şu anki şifreniz"} type="password" autoComplete="current-password" required />
              <InputField name="next" label="Yeni şifre" type="password" autoComplete="new-password" minLength={15} maxLength={200} required />
              <InputField name="again" label="Yeni şifre, bir daha" type="password" autoComplete="new-password" required />
            </PasswordForm>
          </>
        )}
        <div className="mt-6 flex items-center justify-between gap-4 border-t pt-4">
          {account.must_change_password ? <span /> : <Link href="/dashboard" className="link">Panele dön</Link>}
          <form action={signOut}><Button type="submit" variant="ghost">Çıkış</Button></form>
        </div>
      </Slip>
    </main>
  );
}
