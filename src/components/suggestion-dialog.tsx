// Dialog "Kirim saran" (Task 13.6). Bisa dibuka semua pengguna dari sidebar.
// Daftar saran hanya bisa dilihat admin di halaman Saran.
import { zodResolver } from "@hookform/resolvers/zod";
import {
  SUGGESTION_BODY_MAX,
  type SuggestionCreateInput,
  suggestionCreateSchema,
} from "@shared/schemas/suggestion";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { unwrap } from "@/lib/api-error";
import { queryKeys } from "@/lib/query-keys";
import { applyServerError, FormField } from "./form-field";

export function SuggestionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const form = useForm<SuggestionCreateInput>({
    resolver: zodResolver(suggestionCreateSchema),
    defaultValues: { title: "", body: "" },
  });
  const { register, handleSubmit, reset, setError, watch } = form;
  const errors = form.formState.errors;
  const bodyLength = watch("body").length;

  useEffect(() => {
    if (open) {
      reset({ title: "", body: "" });
    }
  }, [open, reset]);

  const mutation = useMutation({
    mutationFn: (values: SuggestionCreateInput) =>
      unwrap(api.api.suggestions.$post({ json: values })),
    onSuccess: async () => {
      toast.success("Terima kasih, saran terkirim ke admin.");
      await queryClient.invalidateQueries({
        queryKey: queryKeys.suggestions.all,
      });
      onOpenChange(false);
    },
    onError: (error) =>
      applyServerError(error, setError, ["title", "body"] as const),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Kirim saran</DialogTitle>
          <DialogDescription>
            Saran tentang aplikasi atau cara kerja tim. Saran dibaca oleh admin.
          </DialogDescription>
        </DialogHeader>
        <form
          id="suggestion-form"
          className="flex flex-col gap-4"
          onSubmit={handleSubmit((values) => mutation.mutate(values))}
        >
          <FormField
            id="suggestion-title"
            label="Judul"
            error={errors.title?.message}
          >
            <Input
              id="suggestion-title"
              placeholder="Contoh: Tambah ekspor laporan ke Excel"
              autoFocus
              {...register("title")}
            />
          </FormField>
          <FormField
            id="suggestion-body"
            label="Isi"
            error={errors.body?.message}
          >
            <Textarea
              id="suggestion-body"
              rows={6}
              placeholder="Jelaskan sarannya dan kenapa itu membantu."
              {...register("body")}
            />
          </FormField>
          <p className="-mt-2 text-right text-muted-foreground text-xs tabular-nums">
            {bodyLength}/{SUGGESTION_BODY_MAX}
          </p>
        </form>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            type="submit"
            form="suggestion-form"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Mengirim..." : "Kirim"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
