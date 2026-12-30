import { ProfileName } from "@/components/member-profile";
import { PanelAvatar } from "@/components/panel-patterns";
// Komentar deal dengan mention. Di kotak tulis, mention tampil sebagai
// "@Nama"; saat dikirim diubah jadi token `@{id}` yang divalidasi server.

import { COMMENT_MAX, MENTION_TOKEN } from "@shared/schemas/project-comment";
import type { PersonnelView, ProjectCommentView } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { IconAction } from "@/components/icon-action";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LoadingBlock, Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toastApiError } from "@/lib/api-error";
import { personnelQueryOptions } from "@/lib/master-data";
import {
  activityDateFormat,
  createComment,
  deleteComment,
  projectCommentsKey,
  projectCommentsQueryOptions,
  updateComment,
} from "@/lib/project-activity";
import { cn } from "@/lib/utils";

type Mention = { id: string; name: string };

const tokenPattern = () => new RegExp(MENTION_TOKEN.source, "g");
const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "@Nama" yang masih ada di teks diganti token `@{id}`. */
function encode(text: string, mentions: Mention[]): string {
  let out = text;
  // Nama terpanjang dulu supaya "@Rina Sari" tidak terpotong oleh "@Rina".
  for (const mention of [...mentions].sort(
    (a, b) => b.name.length - a.name.length,
  )) {
    out = out.replace(
      new RegExp(`@${escapeRegExp(mention.name)}`, "g"),
      `@{${mention.id}}`,
    );
  }
  return out.trim();
}

/** Token `@{id}` dari server kembali jadi "@Nama" untuk diedit. */
function decode(comment: ProjectCommentView): {
  text: string;
  mentions: Mention[];
} {
  const mentions = comment.mentions.map((m) => ({
    id: m.id,
    name: m.full_name,
  }));
  const text = comment.body.replace(tokenPattern(), (token, id: string) => {
    const mention = mentions.find((m) => m.id === id);
    return mention ? `@${mention.name}` : token;
  });
  return { text, mentions };
}

function CommentBody({ comment }: { comment: ProjectCommentView }) {
  const parts: (string | { id: string; name: string })[] = [];
  let last = 0;
  for (const match of comment.body.matchAll(tokenPattern())) {
    const index = match.index ?? 0;
    if (index > last) parts.push(comment.body.slice(last, index));
    const id = match[1] ?? "";
    const name =
      comment.mentions.find((m) => m.id === id)?.full_name ?? "pengguna";
    parts.push({ id, name });
    last = index + match[0].length;
  }
  if (last < comment.body.length) parts.push(comment.body.slice(last));
  return (
    <p className="whitespace-pre-wrap break-words text-sm">
      {parts.map((part, index) =>
        typeof part === "string" ? (
          part
        ) : (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: urutan potongan teks tetap selama komentar sama.
            key={`${part.id}-${index}`}
            className="rounded-md bg-activity/8 px-1 font-medium text-activity"
          >
            {comment.mentions.some((m) => m.id === part.id) ? (
              <ProfileName person={{ id: part.id, full_name: part.name }}>
                @{part.name}
              </ProfileName>
            ) : (
              "@pengguna"
            )}
          </span>
        ),
      )}
    </p>
  );
}

function Composer({
  initial,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
  autoFocus = false,
}: {
  initial?: { text: string; mentions: Mention[] };
  submitLabel: string;
  pending: boolean;
  onSubmit: (body: string) => Promise<unknown>;
  onCancel?: () => void;
  autoFocus?: boolean;
}) {
  const people = useQuery(personnelQueryOptions(false));
  const [text, setText] = useState(initial?.text ?? "");
  const [mentions, setMentions] = useState<Mention[]>(initial?.mentions ?? []);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  const candidates: PersonnelView[] =
    query === null
      ? []
      : (people.data ?? [])
          .filter((p) =>
            `${p.full_name} ${p.short_name}`
              .toLowerCase()
              .includes(query.toLowerCase()),
          )
          .slice(0, 6);
  const open = query !== null && candidates.length > 0;

  function detect(value: string, caret: number) {
    const match = /@([^\s@]{0,30})$/.exec(value.slice(0, caret));
    setQuery(match ? (match[1] ?? "") : null);
    setActive(0);
  }

  function pick(person: PersonnelView) {
    const el = ref.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([^\s@]{0,30})$/, "");
    const inserted = `@${person.full_name} `;
    const next = before + inserted + text.slice(caret);
    setText(next);
    setMentions((prev) =>
      prev.some((m) => m.id === person.id)
        ? prev
        : [...prev, { id: person.id, name: person.full_name }],
    );
    setQuery(null);
    requestAnimationFrame(() => {
      const position = before.length + inserted.length;
      el?.focus();
      el?.setSelectionRange(position, position);
    });
  }

  async function submit() {
    const body = encode(text, mentions);
    if (!body || pending) return;
    try {
      await onSubmit(body);
      setText("");
      setMentions([]);
    } catch {
      // Pesan galat sudah ditampilkan pemanggil; teks tetap supaya tidak hilang.
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((i) => (i + 1) % candidates.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((i) => (i - 1 + candidates.length) % candidates.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const person = candidates[active];
        if (person) {
          event.preventDefault();
          pick(person);
          return;
        }
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setQuery(null);
        return;
      }
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
  }

  const remaining = COMMENT_MAX - text.length;
  return (
    <div className="relative flex flex-col gap-2">
      <Textarea
        ref={ref}
        autoFocus={autoFocus}
        value={text}
        rows={3}
        maxLength={COMMENT_MAX}
        placeholder="Tulis komentar. Ketik @ untuk menyebut orang."
        aria-label="Komentar"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open ? `${listId}-${candidates[active]?.id}` : undefined
        }
        onChange={(event) => {
          setText(event.target.value);
          detect(event.target.value, event.target.selectionStart);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        className="resize-y"
      />
      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label="Pilih orang"
          className="absolute top-full right-0 left-0 z-30 mt-1 flex flex-col overflow-hidden rounded-xl glass-popup bg-popover p-1 shadow-soft ring-1 ring-border"
        >
          {candidates.map((person, index) => (
            <div
              key={person.id}
              id={`${listId}-${person.id}`}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(person);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm",
                index === active && "bg-raised",
              )}
            >
              <PanelAvatar name={person.full_name} className="size-6" />
              <span className="min-w-0 flex-1 truncate">
                {person.full_name}
              </span>
              <span className="text-muted-foreground text-xs">
                {person.short_name}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "text-muted-foreground text-xs tabular-nums",
            remaining < 100 && "text-negative",
          )}
        >
          {remaining < 200
            ? `${remaining} karakter tersisa`
            : "Ctrl+Enter untuk kirim"}
        </span>
        <div className="flex gap-2">
          {onCancel ? (
            <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
              Batal
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={!text.trim() || pending}
            onClick={() => void submit()}
          >
            {pending ? <Loader2 className="motion-safe:animate-spin" /> : null}
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

function CommentItem({
  projectId,
  comment,
}: {
  projectId: string;
  comment: ProjectCommentView;
}) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: projectCommentsKey(projectId) });
  const update = useMutation({
    mutationFn: (body: string) =>
      updateComment(projectId, comment.id, { body }),
    onSuccess: async () => {
      setEditing(false);
      toast.success("Komentar diperbarui.");
      await refresh();
    },
    onError: toastApiError,
  });
  const remove = useMutation({
    mutationFn: () => deleteComment(projectId, comment.id),
    onSuccess: async () => {
      setConfirming(false);
      toast.success("Komentar dihapus.");
      await refresh();
    },
    onError: toastApiError,
  });

  return (
    <li className="flex gap-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <div className="radar-action-row panel-person-action relative -ml-2 flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5">
            <PanelAvatar name={comment.author.full_name} />
            <span className="min-w-0 font-semibold text-sm [overflow-wrap:anywhere]">
              <ProfileName person={comment.author} />
            </span>
            <time
              className="text-muted-foreground text-xs tabular-nums"
              dateTime={new Date(comment.created_at).toISOString()}
            >
              {activityDateFormat.format(comment.created_at)}
            </time>
            {comment.edited && (
              <span className="text-muted-foreground text-xs">(diedit)</span>
            )}
          </div>
          {(comment.can_edit || comment.can_delete) && !editing ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconAction
                  variant="ghost"
                  className="size-7 shrink-0"
                  label={`Aksi komentar ${comment.author.full_name}`}
                >
                  <MoreHorizontal />
                </IconAction>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {comment.can_edit ? (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil />
                    Edit
                  </DropdownMenuItem>
                ) : null}
                {comment.can_delete ? (
                  <DropdownMenuItem
                    className="text-destructive focus:text-destructive"
                    onSelect={() => setConfirming(true)}
                  >
                    <Trash2 />
                    Hapus
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
        {editing ? (
          <Composer
            autoFocus
            initial={decode(comment)}
            submitLabel="Simpan"
            pending={update.isPending}
            onSubmit={(body) => update.mutateAsync(body)}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <CommentBody comment={comment} />
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Hapus komentar?"
        description="Komentar ini akan hilang dari deal untuk semua orang."
        confirmLabel="Hapus"
        destructive
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </li>
  );
}

export function ProjectComments({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(projectCommentsQueryOptions(projectId));
  const create = useMutation({
    mutationFn: (body: string) => createComment(projectId, { body }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: projectCommentsKey(projectId),
      });
    },
    onError: toastApiError,
  });

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {query.isPending ? (
        <LoadingBlock label="Memuat komentar project…" className="gap-3">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </LoadingBlock>
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.items.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Belum ada komentar. Tulis catatan atau pertanyaan. Gunakan @ untuk
          menyebut rekan.
        </p>
      ) : (
        <ol className="flex flex-col gap-4" aria-label="Komentar">
          {query.data.items.map((comment) => (
            <CommentItem
              key={comment.id}
              projectId={projectId}
              comment={comment}
            />
          ))}
        </ol>
      )}
      <Composer
        submitLabel="Kirim"
        pending={create.isPending}
        onSubmit={(body) => create.mutateAsync(body)}
      />
    </div>
  );
}
