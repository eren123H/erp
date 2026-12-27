"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useState, useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult, FormAction } from "@/lib/actions/run";
import { Button } from "@/components/ui/button";

const PendingContext = createContext(false);

/** Kayıt sürerken penceresi kapatılan form artık görünmez; hatası bildirim olarak çıkar. */
const isOpen = (form: HTMLFormElement) => form.isConnected && !form.closest("[data-state=closed]");

/**
 * Sunucu işlemini çağıran form. Başarıyı bildirimle, hatayı formun içinde gösterir;
 * hata olunca kullanıcının yazdıkları formda kalır. Tek düğmelik işlemlerde yer olmadığı
 * için hata da bildirim olur.
 */
export function ActionForm({
  action,
  onDone,
  errorAsToast = false,
  children,
  ...props
}: Omit<React.ComponentProps<"form">, "action" | "onSubmit"> & {
  action: FormAction;
  onDone?: (result: ActionResult) => void;
  errorAsToast?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const router = useRouter();

  function showError(message: string, form: HTMLFormElement) {
    if (errorAsToast || !isOpen(form)) toast.error(message, { duration: 12_000, closeButton: true });
    else setError(message);
  }

  // Bildirim burada gösterilir, useEffect içinde değil: "Kargola"dan sonra düğme
  // ekrandan kalkar ve effect hiç çalışmaz.
  async function submit(form: HTMLFormElement) {
    let result: ActionResult;
    setError("");
    try {
      result = await action(null, new FormData(form));
    } catch {
      showError("Sunucuya ulaşılamadı. Sayfayı yenileyip tekrar deneyin.", form);
      return;
    }
    toast.dismiss();
    if (!result.ok) {
      showError(result.message, form);
      return;
    }
    toast.success(result.message);
    form.reset();
    if (isOpen(form)) onDone?.(result);
    if (result.href) router.push(result.href);
  }

  // method: JavaScript yüklenmeden Enter'a basılırsa formu tarayıcı kendisi gönderir. Varsayılanı GET'tir,
  // yazılanları (şifreyi de) adres satırına koyardı. POST'ta sayfa yalnızca yeniden açılır.
  return (
    <form
      method="post"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        if (!pending) startTransition(() => submit(form));
      }}
      {...props}
    >
      <PendingContext value={pending}>{children}</PendingContext>
      {error && (
        <p
          role="alert"
          ref={(element) => element?.scrollIntoView({ block: "nearest" })}
          className="border-l-4 border-destructive pl-3 font-medium text-destructive"
        >
          {error}
        </p>
      )}
    </form>
  );
}

export function SubmitButton({ children, pendingText = "Kaydediliyor…", ...props }: React.ComponentProps<typeof Button> & { pendingText?: string }) {
  const pending = useContext(PendingContext);
  return (
    <Button type="submit" disabled={pending} aria-busy={pending} {...props}>
      {pending ? pendingText : children}
    </Button>
  );
}

/** Tek düğmelik işlem: "Kargola", "Onayla" gibi. */
export function ActionButton({
  action,
  fields = {},
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "action"> & {
  action: FormAction;
  fields?: Record<string, string | number>;
}) {
  return (
    <ActionForm action={action} errorAsToast>
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <SubmitButton {...props}>{children}</SubmitButton>
    </ActionForm>
  );
}
