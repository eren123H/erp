import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";

function Field({
  id,
  label,
  hint,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

type FieldProps = { label: string; hint?: string; className?: string };

export function InputField({ label, hint, className, ...props }: FieldProps & React.ComponentProps<typeof Input>) {
  const id = useId();
  return (
    <Field id={id} label={label} hint={hint} className={className}>
      <Input id={id} autoComplete="off" {...props} />
    </Field>
  );
}

export function SelectField({ label, hint, className, ...props }: FieldProps & React.ComponentProps<typeof NativeSelect>) {
  const id = useId();
  return (
    <Field id={id} label={label} hint={hint} className={className}>
      <NativeSelect id={id} className="w-full" {...props} />
    </Field>
  );
}
