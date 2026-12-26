"use client";

import { useState } from "react";
import type { FormAction } from "@/lib/actions/run";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ActionForm, SubmitButton } from "./action-form";

/** Düğmeye basınca açılan küçük form. Kayıt başarılı olunca kendiliğinden kapanır. */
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
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={triggerVariant} size={triggerSize}>
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" {...(!description && { "aria-describedby": undefined })}>
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <ActionForm action={action} onDone={() => setOpen(false)} className="grid gap-4">
          {children}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Kapat
            </Button>
            <SubmitButton variant={submitVariant}>{submit}</SubmitButton>
          </div>
        </ActionForm>
      </DialogContent>
    </Dialog>
  );
}
