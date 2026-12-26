import { InputField, SelectField } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { registerReturn } from "@/lib/actions/sales";
import { returnReasonLabels } from "@/lib/labels";
import type { OrderLine } from "@/lib/queries/sales";

export function ReturnDialog({ orderId, lines }: { orderId: number; lines: OrderLine[] }) {
  return (
    <FormDialog
      action={registerReturn}
      trigger="İade al"
      title={`İade: sipariş ${orderId}`}
      description="Sağlam gelenler rafa döner. Hasarlılar önce iade olarak girer, hemen ardından hasar olarak stoktan düşer."
      submit="İadeyi kaydet"
    >
      <input type="hidden" name="id" value={orderId} />
      {lines.filter((line) => line.returnable > 0).map((line) => (
        <fieldset key={line.id}>
          <legend className="mb-1.5 font-semibold">{line.label}</legend>
          <p className="mb-2 text-sm text-muted-foreground">En fazla {line.returnable} adet iade alınabilir.</p>
          <div className="grid grid-cols-2 gap-4">
            <InputField name={`good-${line.id}`} label="Sağlam" type="number" inputMode="numeric" min={0} max={line.returnable} defaultValue={0} />
            <InputField name={`damaged-${line.id}`} label="Hasarlı" type="number" inputMode="numeric" min={0} max={line.returnable} defaultValue={0} />
          </div>
        </fieldset>
      ))}
      <SelectField name="reason" label="Neden geri geldi?" required>
        {Object.entries(returnReasonLabels).map(([value, label]) => (
          <option key={value} value={value}>{label}</option>
        ))}
      </SelectField>
    </FormDialog>
  );
}
