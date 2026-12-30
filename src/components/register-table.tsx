import type { Ref } from "react";
import { Checkbox } from "@/components/ui/checkbox";

// Kolom sebelum data yang bisa digeser. Offset kiri dan scroll padding
// mengikuti lebar kolom terkunci pada @container/funnel di kedua daftar.
export const registerColumns = {
  select: "w-10 min-w-10 max-w-10",
  actions: "w-12 min-w-12 max-w-12 table-sticky md:sticky md:left-0 md:z-10",
  owners: "w-32 min-w-32 max-w-32 table-sticky md:sticky md:left-12 md:z-10",
  customer:
    "w-52 min-w-52 max-w-52 table-sticky @[48rem]/funnel:sticky @[48rem]/funnel:left-44 @[48rem]/funnel:z-10",
  product:
    "funnel-products w-48 min-w-48 max-w-48 table-sticky @[68rem]/funnel:sticky @[68rem]/funnel:left-96 @[68rem]/funnel:z-10 @[68rem]/funnel:border-r",
} as const;

export function PageCheckbox({
  id,
  ref,
  label,
  ids,
  selected,
  onChange,
}: {
  id?: string;
  ref?: Ref<HTMLButtonElement>;
  label: string;
  ids: readonly string[];
  selected: ReadonlySet<string>;
  onChange: (checked: boolean) => void;
}) {
  const count = ids.filter((id) => selected.has(id)).length;
  return (
    <Checkbox
      id={id}
      ref={ref}
      className="relative after:absolute after:-inset-2"
      aria-label={label}
      disabled={!ids.length}
      checked={
        count === 0 ? false : count === ids.length ? true : "indeterminate"
      }
      onCheckedChange={(checked) => onChange(checked === true)}
    />
  );
}
