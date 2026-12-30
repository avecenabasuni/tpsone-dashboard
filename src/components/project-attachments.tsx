// Lampiran deal: unggah (klik atau seret file), unduh, dan hapus.

import {
  ATTACHMENT_ACCEPT,
  ATTACHMENT_MAX_BYTES,
  extensionOf,
  formatFileSize,
} from "@shared/attachments";
import type { ProjectAttachmentView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Paperclip,
  Trash2,
  Upload,
} from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { apiErrorToastMessage, toastApiError } from "@/lib/api-error";
import {
  activityDateFormat,
  deleteAttachment,
  downloadAttachment,
  projectAttachmentsKey,
  projectAttachmentsQueryOptions,
  uploadAttachment,
} from "@/lib/project-activity";
import { cn } from "@/lib/utils";

function FileIcon({ name }: { name: string }) {
  const ext = extensionOf(name);
  const Icon =
    ext === "png" || ext === "jpg" || ext === "jpeg"
      ? FileImage
      : ext === "xlsx" || ext === "csv"
        ? FileSpreadsheet
        : FileText;
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-raised">
      <Icon aria-hidden className="size-4 text-muted-foreground" />
    </span>
  );
}

/** Cek ringan di browser supaya galat jelas sebelum unggah (server tetap memvalidasi). */
function precheck(file: File): string | null {
  if (!extensionOf(file.name)) {
    return `${file.name}: tipe file tidak didukung.`;
  }
  if (file.size > ATTACHMENT_MAX_BYTES) {
    return `${file.name}: ukuran lebih dari 10 MB.`;
  }
  return null;
}

function AttachmentRow({
  projectId,
  attachment,
}: {
  projectId: string;
  attachment: ProjectAttachmentView;
}) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteAttachment(projectId, attachment.id),
    onSuccess: async () => {
      setConfirming(false);
      toast.success(`${attachment.file_name} dihapus.`);
      await queryClient.invalidateQueries({
        queryKey: projectAttachmentsKey(projectId),
      });
    },
    onError: toastApiError,
  });

  return (
    <li className="flex items-center gap-1">
      <div className="radar-action-row relative -ml-2 flex min-w-0 flex-1 items-center gap-3 p-2">
        <FileIcon name={attachment.file_name} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span
            className="font-medium text-sm [overflow-wrap:anywhere]"
            title={attachment.file_name}
          >
            {attachment.file_name}
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground text-xs [overflow-wrap:anywhere]">
            <span>{formatFileSize(attachment.size)}</span>
            <span>{attachment.uploader.full_name}</span>
            <span>{activityDateFormat.format(attachment.created_at)}</span>
          </span>
        </div>
        <IconAction
          variant="ghost"
          size="icon-sm"
          className="static! after:absolute after:inset-0 after:rounded-xl"
          label={`Unduh ${attachment.file_name}`}
          disabled={downloading}
          onClick={async () => {
            setDownloading(true);
            try {
              await downloadAttachment(projectId, attachment);
            } catch (error) {
              toastApiError(error);
            } finally {
              setDownloading(false);
            }
          }}
        >
          {downloading ? (
            <Loader2 className="motion-safe:animate-spin" />
          ) : (
            <Download />
          )}
        </IconAction>
      </div>
      {attachment.can_delete ? (
        <IconAction
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-destructive"
          label={`Hapus ${attachment.file_name}`}
          onClick={() => setConfirming(true)}
        >
          <Trash2 />
        </IconAction>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Hapus lampiran?"
        description={`${attachment.file_name} akan dihapus dari deal ini dan tidak bisa diunduh lagi.`}
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </li>
  );
}

export function ProjectAttachments({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(projectAttachmentsQueryOptions(projectId));
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);

  const [problems, setProblems] = useState<string[]>([]);

  async function upload(files: FileList | File[]) {
    const list = [...files];
    if (list.length === 0) return;
    const failures: string[] = [];
    setProblems([]);
    let ok = 0;
    for (const file of list) {
      const problem = precheck(file);
      if (problem) {
        failures.push(problem);
        continue;
      }
      setUploading((prev) => [...prev, file.name]);
      try {
        await uploadAttachment(projectId, file);
        ok += 1;
      } catch (error) {
        failures.push(`${file.name}: ${apiErrorToastMessage(error)}`);
      } finally {
        setUploading((prev) => prev.filter((name) => name !== file.name));
      }
    }
    if (failures.length) {
      setProblems([...new Set(failures)]);
      const options = {
        duration: 8000,
        description: "Periksa rincian di bagian Lampiran.",
      };
      if (ok)
        toast.warning(
          `${ok} lampiran diunggah. ${failures.length} bermasalah.`,
          options,
        );
      else toast.error(`${failures.length} lampiran bermasalah.`, options);
    } else {
      toast.success(
        ok === 1 ? "Lampiran diunggah." : `${ok} lampiran diunggah.`,
      );
    }
    if (ok > 0) {
      await queryClient.invalidateQueries({
        queryKey: projectAttachmentsKey(projectId),
      });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          void upload(event.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center gap-2 rounded-2xl border border-dashed p-6 text-center text-sm transition-[background-color,border-color] duration-200 ease-enterprise hover:bg-raised/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          dragging && "border-ring bg-raised",
        )}
      >
        <span className="flex size-10 items-center justify-center rounded-lg bg-brand-gradient text-white">
          <Upload aria-hidden className="size-4" />
        </span>
        <span className="font-medium">
          Seret file ke sini atau klik untuk memilih
        </span>
        <span className="text-muted-foreground text-xs">
          PDF, Word, Excel, PowerPoint, PNG/JPG, CSV, TXT. Maks. 10 MB per file.
        </span>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = event.target.files;
          if (files) void upload(files);
          event.target.value = "";
        }}
      />
      {problems.length > 0 && (
        <ul className="space-y-1 text-sm text-destructive [overflow-wrap:anywhere]">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      )}
      {uploading.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-live="polite">
          {uploading.map((name) => (
            <li
              key={name}
              className="flex items-center gap-3 rounded-2xl bg-raised/60 p-2.5 text-sm"
            >
              <Loader2 className="size-4 motion-safe:animate-spin text-muted-foreground" />
              <span className="truncate">Mengunggah {name}…</span>
            </li>
          ))}
        </ul>
      ) : null}
      {query.isPending ? (
        <LoadingBlock label="Memuat lampiran project…" className="gap-2">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </LoadingBlock>
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <p className="flex items-center gap-2 text-muted-foreground text-sm">
          <Paperclip aria-hidden className="size-4 shrink-0" />
          Belum ada lampiran. Simpan proposal, PO, atau dokumen deal di sini.
        </p>
      ) : (
        <ul className="flex flex-col gap-1" aria-label="Lampiran">
          {query.data.items.map((attachment) => (
            <AttachmentRow
              key={attachment.id}
              projectId={projectId}
              attachment={attachment}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
