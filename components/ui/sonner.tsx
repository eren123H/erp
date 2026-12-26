"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = (props: ToasterProps) => (
  <Sonner
    theme="light"
    position="bottom-center"
    richColors
    containerAriaLabel="Bildirimler"
    style={
      {
        "--normal-bg": "var(--foreground)",
        "--normal-text": "var(--card)",
        "--normal-border": "var(--foreground)",
        "--success-bg": "var(--foreground)",
        "--success-text": "var(--card)",
        "--success-border": "var(--foreground)",
        "--error-bg": "var(--destructive)",
        "--error-text": "var(--card)",
        "--error-border": "var(--destructive)",
        "--border-radius": "var(--radius)",
      } as React.CSSProperties
    }
    toastOptions={{ closeButtonAriaLabel: "Bildirimi kapat", style: { fontFamily: "inherit", fontSize: "0.9375rem" } }}
    {...props}
  />
)

export { Toaster }
