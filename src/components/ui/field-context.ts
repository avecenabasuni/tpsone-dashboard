import { createContext, useContext } from "react";

type FieldInfo = {
  id?: string;
  descriptionId?: string;
  invalid: boolean;
  required?: boolean;
};

export const FieldContext = createContext<FieldInfo | null>(null);

// A field can contain auxiliary controls. Only describe the labelled control.
export function useFieldAttributes(props: {
  id?: string;
  "aria-describedby"?: string;
}) {
  const field = useContext(FieldContext);
  if (!field?.id || field.id !== props.id) return {};
  const describedBy = [props["aria-describedby"], field.descriptionId]
    .filter(Boolean)
    .join(" ");
  return {
    "aria-describedby": describedBy || undefined,
    ...(field.invalid && { "aria-invalid": true }),
    ...(field.required && { "aria-required": true }),
  };
}
