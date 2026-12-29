import { zodResolver } from "@hookform/resolvers/zod";
import {
  AI_PROVIDER_KIND_LABELS,
  AI_PROVIDER_KINDS,
  type AiProviderKind,
  DEFAULT_BASE_URL,
} from "@shared/ai-provider";
import { aiProviderCreateSchema } from "@shared/schemas/ai-provider";
import type { AiProviderView } from "@shared/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormDialog } from "@/components/form-dialog";
import { applyServerError, FormField } from "@/components/form-field";
import { SaveLabel } from "@/components/save-label";
import { Button } from "@/components/ui/button";
import {
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";

type FormInput = z.input<typeof aiProviderCreateSchema>;
type FormOutput = z.output<typeof aiProviderCreateSchema>;

const FIELDS = ["name", "kind", "base_url", "api_key", "model"] as const;

/**
 * Mode ubah: API key boleh kosong (= tetap memakai key lama). Field lain
 * divalidasi ulang oleh server dengan `aiProviderUpdateSchema`.
 */
const editSchema = z.object({
  name: z.string().trim().min(1, { error: "Nama wajib diisi." }).max(60),
  kind: z.enum(AI_PROVIDER_KINDS),
  base_url: z.string().trim().max(300).nullable().optional(),
  api_key: z
    .string()
    .trim()
    .max(500)
    .refine((value) => value === "" || value.length >= 8, {
      error: "API key terlalu pendek.",
    }),
  model: z.string().trim().min(1, { error: "Model wajib diisi." }).max(200),
});

const BASE_URL_PLACEHOLDER: Record<AiProviderKind, string> = {
  openai_compatible: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
};

function defaultsFor(provider: AiProviderView | null): FormInput {
  return {
    name: provider?.name ?? "",
    kind: provider?.kind ?? "openai_compatible",
    base_url: provider?.base_url ?? "",
    api_key: "",
    model: provider?.model ?? "",
  };
}

/**
 * Tambah atau ubah provider AI. API key hanya dikirim saat diisi; server
 * menyimpannya terenkripsi dan tidak pernah mengirimnya kembali.
 */
export function AiProviderFormDialog({
  open,
  onOpenChange,
  provider,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` untuk provider baru. */
  provider: AiProviderView | null;
}) {
  const queryClient = useQueryClient();
  const schema: z.ZodType<FormOutput, FormInput> = provider
    ? editSchema
    : aiProviderCreateSchema;
  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(schema),
    defaultValues: defaultsFor(provider),
  });
  const { control, register, reset, handleSubmit, setError } = form;
  const errors = form.formState.errors;
  const baseUrl = useWatch({ control, name: "base_url" });
  const addressChanged =
    provider &&
    (baseUrl ?? "").trim().replace(/\/+$/, "") !== (provider.base_url ?? "");
  const kind = useWatch({ control, name: "kind" }) ?? "openai_compatible";

  useEffect(() => {
    if (open) reset(defaultsFor(provider));
  }, [open, provider, reset]);

  const mutation = useMutation({
    mutationFn: (values: FormOutput) => {
      const baseUrl = values.base_url ? values.base_url : null;
      if (provider) {
        return unwrap(
          api.api["ai-providers"][":id"].$patch({
            param: { id: provider.id },
            json: {
              name: values.name,
              base_url: baseUrl,
              model: values.model,
              api_key: values.api_key === "" ? undefined : values.api_key,
            },
          }),
        );
      }
      return unwrap(
        api.api["ai-providers"].$post({
          json: { ...values, base_url: baseUrl },
        }),
      );
    },
    onSuccess: async (saved) => {
      toast.success(
        provider
          ? `Provider ${saved.name} diperbarui.`
          : `Provider ${saved.name} ditambahkan.`,
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.aiProviders });
      onOpenChange(false);
    },
    onError: (error) => applyServerError(error, setError, FIELDS),
  });

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      dirty={form.formState.isDirty}
      pending={mutation.isPending}
      className="sm:max-w-lg"
    >
      <DialogHeader>
        <DialogTitle>
          {provider ? "Ubah provider AI" : "Tambah provider AI"}
        </DialogTitle>
        <DialogDescription>
          API key disimpan terenkripsi di server dan tidak ditampilkan lagi.
        </DialogDescription>
      </DialogHeader>
      <form
        id="ai-provider-form"
        className="flex flex-col gap-4"
        onSubmit={handleSubmit((values) => mutation.mutate(values))}
      >
        <FormField id="ap-kind" label="Jenis" error={errors.kind?.message}>
          <Controller
            control={control}
            name="kind"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={(next) => field.onChange(next as AiProviderKind)}
                disabled={provider !== null}
              >
                <SelectTrigger id="ap-kind" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {AI_PROVIDER_KINDS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {AI_PROVIDER_KIND_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </FormField>
        <FormField
          id="ap-name"
          label="Nama"
          error={errors.name?.message}
          hint="Nama untuk mengenali provider ini, mis. OpenAI kantor."
        >
          <Input id="ap-name" autoComplete="off" {...register("name")} />
        </FormField>
        <FormField
          id="ap-base-url"
          label="Base URL"
          error={errors.base_url?.message}
          hint={
            kind === "anthropic"
              ? `Kosongkan untuk memakai ${DEFAULT_BASE_URL.anthropic}.`
              : "Alamat API yang kompatibel dengan OpenAI, diakhiri /v1."
          }
        >
          <Input
            id="ap-base-url"
            type="url"
            inputMode="url"
            autoComplete="off"
            placeholder={BASE_URL_PLACEHOLDER[kind]}
            {...register("base_url")}
          />
        </FormField>
        <FormField
          id="ap-key"
          label="API Key"
          error={errors.api_key?.message}
          hint={
            addressChanged
              ? "Masukkan kembali API key untuk alamat provider yang baru."
              : provider
                ? `Tersimpan (${provider.api_key_hint}). Kosongkan untuk tetap memakai key ini.`
                : undefined
          }
        >
          <Input
            id="ap-key"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            {...register("api_key")}
          />
        </FormField>
        <FormField
          id="ap-model"
          label="Model"
          error={errors.model?.message}
          hint="Nama model persis seperti di dokumentasi provider. Pakai Tes koneksi untuk melihat daftar model."
        >
          <Input
            id="ap-model"
            autoComplete="off"
            spellCheck={false}
            {...register("model")}
          />
        </FormField>
      </form>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Batal
          </Button>
        </DialogClose>
        <Button
          aria-busy={mutation.isPending}
          type="submit"
          form="ai-provider-form"
          disabled={mutation.isPending}
        >
          <SaveLabel
            pending={mutation.isPending}
            saved={false}
            label="Simpan"
          />
        </Button>
      </DialogFooter>
    </FormDialog>
  );
}
