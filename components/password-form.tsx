"use client";

import type { FormAction } from "@/lib/actions/run";
import { ActionForm, SubmitButton } from "./action-form";

/** Giriş ve şifre değiştirme formu. */
export function PasswordForm({ action, submit, pendingText, children }: {
  action: FormAction;
  submit: string;
  pendingText?: string;
  children: React.ReactNode;
}) {
  return (
    <ActionForm action={action} className="mt-6 grid gap-4">
      {children}
      <SubmitButton size="lg" pendingText={pendingText}>{submit}</SubmitButton>
    </ActionForm>
  );
}
