"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { FormAction } from "@/lib/actions/run";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ActionForm, SubmitButton } from "./action-form";

/**
 * Düğmeye basınca açılan küçük form. Kayıt başarılı olunca kendiliğinden kapanır. Yanıtta geçici şifre
 * varsa kapanmaz, onu gösterir: şifre saklanmadığı için bir daha görülemez.
 */
export function FormDialog({
  action,
  trigger,
  triggerVariant = "outline",
  triggerSize = "default",
  title,
  description,
  submit,
  submitVariant = "default",
  children,
}: {
  action: FormAction;
  trigger: string;
  triggerVariant?: React.ComponentProps<typeof Button>["variant"];
  triggerSize?: React.ComponentProps<typeof Button>["size"];
  title: string;
  description?: string;
  submit: string;
  submitVariant?: React.ComponentProps<typeof Button>["variant"];
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  function change(isOpen: boolean) {
    setOpen(isOpen);
    if (isOpen) setPassword("");
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} size={triggerSize}>
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" {...(!description && { "aria-describedby": undefined })}>
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{password ? "Geçici şifre" : title}</DialogTitle>
          {password ? (
            <DialogDescription>Kişiye siz iletin. Bu pencere kapanınca bir daha gösterilmez; 24 saat geçerlidir.</DialogDescription>
          ) : (
            description && <DialogDescription>{description}</DialogDescription>
          )}
        </DialogHeader>
        {password ? (
          <TemporaryPassword password={password} onClose={() => change(false)} />
        ) : (
          <ActionForm
            action={action}
            onDone={(result) => (result.temporaryPassword ? setPassword(result.temporaryPassword) : change(false))}
            className="grid gap-4"
          >
            {children}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => change(false)}>
                Kapat
              </Button>
              <SubmitButton variant={submitVariant}>{submit}</SubmitButton>
            </div>
          </ActionForm>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TemporaryPassword({ password, onClose }: { password: string; onClose: () => void }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      toast.success("Şifre kopyalandı.");
    } catch {
      toast.error("Kopyalanamadı. Şifreyi seçip elle kopyalayın.");
    }
  }
  return (
    <div className="grid gap-4">
      <output className="select-all border-2 border-primary px-3 py-4 text-center text-xl font-bold tracking-wide break-all">{password}</output>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={copy}>Kopyala</Button>
        <Button type="button" onClick={onClose}>Tamam</Button>
      </div>
    </div>
  );
}
