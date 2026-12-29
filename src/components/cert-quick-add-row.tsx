import { todayJakarta } from "@shared/dates";
import {
  CERTIFICATION_ONLY_STATUSES,
  type CertificationKind,
  type CertificationStatus,
  ISSUER_MAX,
  KIND_LABELS,
  NAME_MAX,
  STATUS_LABELS,
  TRAINING_STATUSES,
} from "@shared/schemas/certification";
import type { MeResponse } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { IconAction } from "@/components/icon-action";
import { SaveLabel } from "@/components/save-label";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { toastApiError, unwrap } from "@/lib/api-error";
import { certificationIssuersQueryOptions } from "@/lib/certifications";
import { personnelQueryOptions } from "@/lib/master-data";
import { canAssignTo } from "@/lib/me";
import { queryKeys } from "@/lib/query-keys";

const STATUSES_FOR: Record<CertificationKind, readonly CertificationStatus[]> =
  {
    training: TRAINING_STATUSES,
    certification: CERTIFICATION_ONLY_STATUSES,
  };

/**
 * Baris "Tambah baris" di bawah tabel Sertifikasi (desktop): personel, tipe,
 * status, nama, penerbit, dan tanggal. Produk dan expiry diisi lewat sel
 * tabel atau dialog lengkap.
 */
export function CertQuickAddRow({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const issuerListId = useId();
  const [open, setOpen] = useState(false);
  const canPickPersonnel = me.permissions.manageTeamRecords;
  const personnel = useQuery({
    ...personnelQueryOptions(false),
    enabled: open && canPickPersonnel,
  });
  const issuers = useQuery({
    ...certificationIssuersQueryOptions,
    enabled: open,
  });
  const [personnelId, setPersonnelId] = useState(
    canPickPersonnel ? "" : me.actor.personnelId,
  );
  const [kind, setKind] = useState<CertificationKind>("training");
  const [status, setStatus] = useState<CertificationStatus>("planned");
  const [name, setName] = useState("");
  const [issuer, setIssuer] = useState("");
  const [date, setDate] = useState(todayJakarta());

  const ready =
    personnelId !== "" &&
    name.trim() !== "" &&
    issuer.trim() !== "" &&
    date !== "";

  const create = useMutation({
    mutationFn: () => {
      const base = {
        personnel_id: canPickPersonnel ? personnelId : undefined,
        name,
        issuer,
        date,
      };
      return unwrap(
        api.api.certifications.$post({
          json:
            kind === "training"
              ? {
                  ...base,
                  kind,
                  status: status as (typeof TRAINING_STATUSES)[number],
                }
              : {
                  ...base,
                  kind,
                  status:
                    status as (typeof CERTIFICATION_ONLY_STATUSES)[number],
                },
        }),
      );
    },
    onSuccess: async () => {
      toast.success(`${KIND_LABELS[kind]} ${name} dicatat.`);
      setName("");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.certifications.all,
      });
    },
    onError: toastApiError,
  });

  // Satu simpan per Enter/klik walau dipanggil dua kali sebelum re-render.
  const submitting = useRef(false);
  function submit() {
    if (!ready || submitting.current) return;
    submitting.current = true;
    create.mutate(undefined, {
      onSettled: () => {
        submitting.current = false;
      },
    });
  }

  if (!open) {
    return (
      <IconAction
        label="Tambah baris pelatihan atau sertifikasi"
        variant="ghost"
        className="mt-1 self-start text-muted-foreground"
        onClick={() => setOpen(true)}
      >
        <Plus />
      </IconAction>
    );
  }

  return (
    <form
      aria-label="Tambah pelatihan atau sertifikasi cepat"
      className="mt-2 flex flex-col gap-2 rounded-xl border border-dashed p-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] items-center gap-2">
        {canPickPersonnel ? (
          <Select value={personnelId} onValueChange={setPersonnelId}>
            <SelectTrigger className="h-9 w-full" aria-label="Anggota Tim">
              <SelectValue placeholder="Anggota tim" />
            </SelectTrigger>
            <SelectContent>
              {(personnel.data ?? [])
                .filter((person) => canAssignTo(me, person.id))
                .map((person) => (
                  <SelectItem key={person.id} value={person.id}>
                    {person.full_name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        ) : null}
        <Select
          value={kind}
          onValueChange={(next) => {
            const nextKind = next as CertificationKind;
            setKind(nextKind);
            // Status yang tidak berlaku untuk tipe baru kembali ke planned.
            if (!STATUSES_FOR[nextKind].includes(status)) setStatus("planned");
          }}
        >
          <SelectTrigger className="h-9 w-full" aria-label="Tipe">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(KIND_LABELS) as CertificationKind[]).map((value) => (
              <SelectItem key={value} value={value}>
                {KIND_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={status}
          onValueChange={(next) => setStatus(next as CertificationStatus)}
        >
          <SelectTrigger className="h-9 w-full" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES_FOR[kind].map((value) => (
              <SelectItem key={value} value={value}>
                {STATUS_LABELS[value]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          className="h-9"
          aria-label="Nama"
          placeholder="Nama pelatihan atau sertifikasi"
          maxLength={NAME_MAX}
          value={name}
          onChange={(event) => setName(event.currentTarget.value)}
        />
        <Input
          className="h-9"
          aria-label="Penerbit"
          placeholder="Penerbit"
          maxLength={ISSUER_MAX}
          list={issuerListId}
          value={issuer}
          onChange={(event) => setIssuer(event.currentTarget.value)}
        />
        <datalist id={issuerListId}>
          {(issuers.data ?? []).map((value) => (
            <option key={value} value={value} />
          ))}
        </datalist>
        <DateInput
          className="h-9"
          aria-label="Tanggal"
          value={date}
          onValueChange={setDate}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen(false)}
        >
          Tutup
        </Button>
        <Button
          aria-busy={create.isPending}
          type="submit"
          size="sm"
          disabled={!ready || create.isPending}
        >
          <SaveLabel
            pending={create.isPending}
            saved={false}
            label={
              kind === "training" ? "Simpan pelatihan" : "Simpan sertifikasi"
            }
          />
        </Button>
      </div>
    </form>
  );
}
