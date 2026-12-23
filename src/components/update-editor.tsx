import { todayJakarta } from "@shared/dates";
import { FUNNEL_STATUS_LABELS } from "@shared/funnel-status";
import {
  type DraftFields,
  type ProjectRecord,
  updateKinds,
} from "@shared/schemas/intelligence";
import { STAGES } from "@shared/stages";
import { useId, useState } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select";
import { Textarea } from "./ui/textarea";

const stageLabels = Object.fromEntries(
  STAGES.map((stage) => [stage.key, stage.label]),
);
export function displayValue(kind: DraftFields["kind"], value: string | null) {
  if (!value) return "Belum diisi";
  if (kind === "funnel_status")
    return (
      FUNNEL_STATUS_LABELS[value as keyof typeof FUNNEL_STATUS_LABELS] ?? value
    );
  if (kind === "stage") return stageLabels[value] ?? value;
  return value;
}

export function UpdateSelect({
  label,
  options,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  options: Record<string, string>;
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={label}
        className="w-full min-w-0 *:data-[slot=select-value]:truncate"
      >
        <SelectValue placeholder={placeholder ?? label} />
      </SelectTrigger>
      <SelectContent>
        {Object.entries(options).map(([key, name]) => (
          <SelectItem key={key} value={key}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function UpdateEditor({
  initial,
  records = [],
  pending,
  onSave,
  onCancel,
  fixedKind = false,
}: {
  initial?: DraftFields;
  records?: ProjectRecord[];
  pending: boolean;
  onSave: (data: DraftFields) => void;
  onCancel: () => void;
  fixedKind?: boolean;
}) {
  const prefix = useId();
  const [kind, setKind] = useState<DraftFields["kind"]>(
    initial?.kind ?? "update",
  );
  const [value, setValue] = useState(initial?.value ?? "");
  const [summary, setSummary] = useState(initial?.summary ?? "");
  const [assignee, setAssignee] = useState(initial?.assignee ?? "");
  const [deadline, setDeadline] = useState(initial?.deadline ?? "");
  const [time, setTime] = useState(initial?.deadline_time ?? "");
  const tracked = kind === "blocker" || kind === "action";
  const options =
    kind === "stage"
      ? stageLabels
      : kind === "funnel_status"
        ? FUNNEL_STATUS_LABELS
        : kind === "resolution"
          ? Object.fromEntries(
              records
                .filter(
                  (r) =>
                    r.status === "open" &&
                    (r.kind === "action" || r.kind === "blocker"),
                )
                .map((r) => [r.id, `${updateKinds[r.kind]} · ${r.summary}`]),
            )
          : null;
  const valid = !options || Object.hasOwn(options, value);

  return (
    <form
      className="grid min-w-0 gap-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending && valid && summary.trim())
          onSave({
            kind,
            summary: summary.trim(),
            assignee: tracked ? assignee.trim() || null : null,
            deadline: tracked ? deadline || null : null,
            deadline_time: tracked && deadline ? time || null : null,
            value: options || kind === "activity" ? value || null : null,
          });
      }}
    >
      {!fixedKind && (
        <UpdateSelect
          label="Jenis usulan"
          options={updateKinds}
          value={kind}
          onChange={(id) => {
            setKind(id as DraftFields["kind"]);
            setValue(id === "activity" ? todayJakarta() : "");
          }}
        />
      )}
      {options && (
        <UpdateSelect
          label={
            kind === "resolution"
              ? "Selesaikan tindak lanjut atau kendala"
              : updateKinds[kind]
          }
          options={options}
          value={valid ? value : ""}
          onChange={setValue}
          placeholder={
            Object.keys(options).length
              ? "Pilih tujuan"
              : "Tidak ada item terbuka"
          }
        />
      )}
      {kind === "activity" && (
        <label className="grid gap-1" htmlFor={`${prefix}-date`}>
          Tanggal aktivitas
          <Input
            id={`${prefix}-date`}
            required
            type="date"
            max={todayJakarta()}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      )}
      <Textarea
        required
        aria-label="Ringkasan update"
        placeholder="Ringkasan update"
        maxLength={2000}
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
      />
      {tracked && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid min-w-0 gap-1" htmlFor={`${prefix}-assignee`}>
            Penanggung jawab
            <Input
              id={`${prefix}-assignee`}
              value={assignee}
              maxLength={120}
              onChange={(e) => setAssignee(e.target.value)}
            />
          </label>
          <label className="grid min-w-0 gap-1" htmlFor={`${prefix}-deadline`}>
            Tenggat
            <Input
              id={`${prefix}-deadline`}
              type="date"
              value={deadline}
              onChange={(e) => {
                setDeadline(e.target.value);
                if (!e.target.value) setTime("");
              }}
            />
          </label>
          <label className="grid min-w-0 gap-1" htmlFor={prefix + "-time"}>
            Jam tenggat (WIB)
            <Input
              id={prefix + "-time"}
              type="time"
              disabled={!deadline}
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          type="submit"
          disabled={pending || !valid || !summary.trim()}
        >
          {pending
            ? "Menyimpan..."
            : initial
              ? "Simpan perubahan"
              : "Ajukan untuk ditinjau"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={pending}
          onClick={onCancel}
        >
          Batal
        </Button>
      </div>
    </form>
  );
}
