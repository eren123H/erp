import type { Metadata } from "next";
import { ActionButton } from "@/components/action-form";
import { DataTable } from "@/components/data-table";
import { InputField } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { PageHeader } from "@/components/page-header";
import { Sheet } from "@/components/slip";
import { UserFields } from "@/components/user-fields";
import { createUser, resetPassword, setUserActive, updateUser } from "@/lib/actions/users";
import { dateTime } from "@/lib/format";
import { roleLabels } from "@/lib/labels";
import { listUsers, type User } from "@/lib/queries/users";
import { requirePermission } from "@/lib/session";

export const metadata: Metadata = { title: "Kullanıcılar" };

function state(user: User): string {
  if (!user.is_active) return "Kapalı";
  if (user.is_password_expired) return "Geçici şifresinin süresi doldu";
  if (user.password_expires_at) return `Geçici şifre, ${dateTime(user.password_expires_at)} tarihine kadar`;
  return "Açık";
}

const roleNames = (user: User) => user.roles.map((role) => roleLabels[role]).join(", ");

export default async function UsersPage() {
  const viewer = await requirePermission("users.edit");
  const users = await listUsers();

  return (
    <>
      <PageHeader title="Kullanıcılar" description="Siteye girebilen kişiler. Hesap silinmez, kapatılır; yaptığı işlerde adı görünmeye devam eder.">
        <FormDialog
          action={createUser} trigger="Kullanıcı ekle" triggerVariant="default" title="Kullanıcı ekle" submit="Kullanıcıyı ekle"
          description="Kaydedince size bir geçici şifre gösterilir. Kişi ilk girişte kendi şifresini belirler."
        >
          <InputField name="username" label="Kullanıcı adı" hint="Girişte yazılır, sonradan değişmez. Boşluksuz, örnek: ayse.k" autoCapitalize="none" spellCheck={false} required minLength={3} maxLength={30} />
          <UserFields />
        </FormDialog>
      </PageHeader>

      <Sheet>
        <DataTable
          rows={users}
          rowKey={(user) => user.id}
          columns={[
            {
              title: "Kişi", className: "whitespace-normal",
              cell: (user) => (
                <>
                  <span className="font-semibold">{user.name}</span>
                  <div className="text-sm text-muted-foreground">{user.username}</div>
                  {/* Telefonda düğmelere yer kalsın diye rolü ve durumu burada yazar. */}
                  <div className="mt-1 text-sm sm:hidden">{roleNames(user)}<br />{state(user)}</div>
                </>
              ),
            },
            { title: "Rolleri", className: "whitespace-normal max-sm:hidden", cell: roleNames },
            { title: "Durum", className: "whitespace-normal max-sm:hidden", cell: state },
            {
              title: "", className: "text-right",
              cell: (user) => (
                <div className="flex justify-end gap-2 max-sm:flex-col max-sm:items-end">
                  <FormDialog action={updateUser} trigger="Düzenle" triggerSize="sm" title={`${user.name}, ad ve roller`} submit="Kaydet">
                    <input type="hidden" name="id" value={user.id} />
                    <UserFields name={user.name} roles={user.roles} />
                  </FormDialog>
                  {/* Kendi şifresini menüden değiştirir, kendi hesabını yanlışlıkla kapatmasın. */}
                  {user.is_active && user.id !== viewer.userId && (
                    <>
                      <FormDialog
                        action={resetPassword} trigger="Şifre sıfırla" triggerSize="sm" title={`${user.name} için yeni geçici şifre`} submit="Şifreyi sıfırla"
                        description="Eski şifresi hemen geçersiz olur, açık bütün oturumları kapanır. Size 24 saat geçerli bir geçici şifre gösterilir."
                      >
                        <input type="hidden" name="id" value={user.id} />
                      </FormDialog>
                      <FormDialog
                        action={setUserActive} trigger="Hesabı kapat" triggerSize="sm" title={`${user.name} hesabını kapat`} submit="Hesabı kapat" submitVariant="destructive"
                        description="Açık oturumları hemen kapanır ve bir daha giremez. Yaptığı işlerdeki adı kalır, hesabı sonra yeniden açabilirsiniz."
                      >
                        <input type="hidden" name="id" value={user.id} />
                        <input type="hidden" name="active" value="0" />
                      </FormDialog>
                    </>
                  )}
                  {!user.is_active && <ActionButton action={setUserActive} fields={{ id: user.id, active: "1" }} size="sm" variant="outline">Yeniden aç</ActionButton>}
                </div>
              ),
            },
          ]}
        />
      </Sheet>
    </>
  );
}
