import type { TenantRef } from "@shared/types";
import { FormField } from "@/components/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * Field_Tenant: pilih Tenant tujuan data baru. Hanya dipakai di form tambah
 * dan hanya ditampilkan saat Pilihan_Tenant lebih dari satu.
 */
export function TenantField({
  id,
  value,
  options,
  onChange,
  className,
  required,
}: {
  id: string;
  value: string | null;
  options: TenantRef[];
  onChange: (tenantId: string) => void;
  className?: string;
  required?: boolean;
}) {
  return (
    <FormField id={id} label="Tim" className={className} required={required}>
      <Select value={value ?? ""} onValueChange={onChange}>
        <SelectTrigger id={id} aria-required={required} className="w-full">
          <SelectValue placeholder="Pilih tim" />
        </SelectTrigger>
        <SelectContent>
          {options.map((tenant) => (
            <SelectItem key={tenant.id} value={tenant.id}>
              {tenant.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}
