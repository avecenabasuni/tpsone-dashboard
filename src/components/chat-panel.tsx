// Panel chat AI (kolom kanan, bukan modal). Dimuat lazy dari layout supaya
// Streamdown dan AI SDK tidak masuk bundle utama. Panel yang ditutup hanya
// disembunyikan supaya sesi useChat tetap hidup saat pindah halaman; refresh
// browser mengosongkannya (keputusan user 2026-11-26).
//
// Client hanya mengirim `thread_id` dan pesan terakhir. Riwayat disimpan dan
// dimuat server (design.md, Endpoint `/api/chat`), jadi setiap thread punya
// sesi `useChat` sendiri yang di-mount ulang lewat `key`.
import { useChat } from "@ai-sdk/react";
import type { ChartSpec } from "@shared/schemas/chart";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type ToolUIPart,
  type UIMessage,
} from "ai";
import {
  History,
  Loader2,
  MessageSquarePlus,
  RotateCcw,
  SendHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { type KeyboardEvent, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import { Suggestion, Suggestions } from "@/components/ai-elements/suggestion";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "@/components/ai-elements/tool";
import { ApprovalCard } from "@/components/approval-card";
import { ChatChart } from "@/components/chat-chart";
import { EmptyState } from "@/components/empty-state";
import { EvidenceSources } from "@/components/evidence-card";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage, toastApiError } from "@/lib/api-error";
import {
  chatErrorMessage,
  chatThreadQueryOptions,
  chatThreadsQueryOptions,
  deleteChatThread,
} from "@/lib/chat";
import { queryKeys } from "@/lib/query-keys";
import { tenantChatHeaders } from "@/lib/tenant-selection";
import { cn } from "@/lib/utils";

const MAX_INPUT_CHARS = 4000;

const SUGGESTIONS = [
  "Berapa close won bulan ini dan siapa paling banyak?",
  "Project mana yang perlu diupdate?",
  "Sertifikasi apa yang segera expired?",
];

const TOOL_LABELS: Record<string, string> = {
  search_projects: "Cari project",
  get_project: "Detail project",
  funnel_summary: "Ringkasan funnel",
  cert_summary: "Ringkasan sertifikasi",
  search_email: "Cari email",
  read_email: "Baca email",
  list_events: "Lihat kalender",
  add_stage: "Usulan stage",
  show_chart: "Grafik",
};

const threadDateFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

type ChatPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export default function ChatPanel({ open, onOpenChange }: ChatPanelProps) {
  const queryClient = useQueryClient();
  // Thread baru memakai UUID dari client (design.md, keputusan 2026-11-05).
  const [threadId, setThreadId] = useState<string>(() => crypto.randomUUID());
  const [isNew, setIsNew] = useState(true);

  const threads = useQuery({ ...chatThreadsQueryOptions, enabled: open });
  const detail = useQuery({
    ...chatThreadQueryOptions(threadId),
    enabled: open && !isNew,
  });

  function startNewThread() {
    setThreadId(crypto.randomUUID());
    setIsNew(true);
  }

  function openThread(id: string) {
    setThreadId(id);
    setIsNew(false);
  }

  const removeThread = useMutation({
    mutationFn: (id: string) => deleteChatThread(id),
    onSuccess: async (_data, id) => {
      queryClient.removeQueries({ queryKey: queryKeys.chat.thread(id) });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.chat.threads,
      });
      toast.success("Chat dihapus.");
      startNewThread();
    },
    onError: toastApiError,
  });

  async function handleTurnEnd() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.chat.threads }),
      queryClient.invalidateQueries({
        queryKey: queryKeys.chat.thread(threadId),
      }),
      // Tool Google bisa mendapati token mati (401) dan mengosongkannya di
      // server. Status dibaca ulang supaya banner reconnect langsung muncul.
      queryClient.invalidateQueries({ queryKey: queryKeys.google.status }),
    ]);
  }

  const savedThread = threads.data?.some((t) => t.id === threadId) ?? false;

  return (
    <aside
      aria-label="Asisten AI"
      className={cn(
        "flex-col bg-card",
        "fixed inset-0 z-50 lg:sticky lg:inset-auto lg:top-0 lg:z-auto lg:h-svh lg:w-96 lg:shrink-0",
        open ? "flex" : "hidden",
      )}
    >
      <div className="border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-muted-foreground" />
          <h2 className="font-semibold text-base">Asisten AI</h2>
          <div className="ml-auto flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Riwayat chat">
                  <History />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="max-h-80 w-72 overflow-y-auto"
              >
                <DropdownMenuLabel>Riwayat chat</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {threads.isPending ? (
                  <DropdownMenuItem disabled>Memuat...</DropdownMenuItem>
                ) : threads.isError ? (
                  <DropdownMenuItem disabled>
                    {errorMessage(threads.error)}
                  </DropdownMenuItem>
                ) : threads.data.length === 0 ? (
                  <div className="p-1">
                    <EmptyState
                      title="Belum ada chat."
                      description="Kirim pesan pertama untuk memulai."
                    />
                  </div>
                ) : (
                  threads.data.map((thread) => (
                    <DropdownMenuItem
                      key={thread.id}
                      onSelect={() => openThread(thread.id)}
                      className="flex flex-col items-start gap-0"
                    >
                      <span className="w-full truncate">{thread.title}</span>
                      <span className="text-muted-foreground text-xs">
                        {threadDateFormat.format(thread.updated_at)}
                      </span>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Chat baru"
              onClick={startNewThread}
            >
              <MessageSquarePlus />
            </Button>
            {savedThread ? (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Hapus chat ini"
                disabled={removeThread.isPending}
                onClick={() => removeThread.mutate(threadId)}
              >
                <Trash2 />
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Tutup panel AI"
              onClick={() => onOpenChange(false)}
            >
              <X />
            </Button>
          </div>
        </div>
        <p className="sr-only">
          Tanya data funnel, aktivitas, sertifikasi, email, dan kalender.
        </p>
      </div>

      {isNew ? (
        <ChatSession
          key={threadId}
          threadId={threadId}
          initialMessages={[]}
          onTurnEnd={handleTurnEnd}
        />
      ) : detail.isPending ? (
        <div className="flex flex-1 flex-col gap-3 p-4">
          <Skeleton className="h-12 w-3/4 self-end" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : detail.isError ? (
        <p className="p-4 text-destructive text-sm">
          {errorMessage(detail.error)}
        </p>
      ) : (
        <ChatSession
          key={threadId}
          threadId={threadId}
          initialMessages={detail.data.messages}
          onTurnEnd={handleTurnEnd}
        />
      )}
    </aside>
  );
}

function ChatSession({
  threadId,
  initialMessages,
  onTurnEnd,
}: {
  threadId: string;
  initialMessages: UIMessage[];
  onTurnEnd: () => void;
}) {
  const [input, setInput] = useState("");
  const queryClient = useQueryClient();
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        // Fungsi, dievaluasi per request (ai-sdk.dev/docs/ai-sdk-ui/transport,
        // "Dynamic Configuration"), jadi selalu membawa Pilihan_Tenant terkini.
        headers: tenantChatHeaders,
        // Giliran user: hanya pesan terakhir + id thread. Giliran approval
        // (pesan terakhir assistant): hanya keputusan approval. Server memuat
        // riwayat dan input tool sendiri (K12-2, K12-3).
        prepareSendMessagesRequest: ({ id, messages }) => {
          const last = messages[messages.length - 1];
          if (last?.role === "assistant") {
            const approvals = last.parts.flatMap((part) =>
              isToolPart(part) &&
              part.state === "approval-responded" &&
              !part.approval.isAutomatic
                ? [
                    {
                      approval_id: part.approval.id,
                      approved: part.approval.approved,
                      reason: part.approval.reason,
                    },
                  ]
                : [],
            );
            return {
              headers: tenantChatHeaders(),
              body: { thread_id: id, approvals },
            };
          }
          return {
            headers: tenantChatHeaders(),
            body: { thread_id: id, message: last },
          };
        },
      }),
    [],
  );
  const {
    messages,
    sendMessage,
    status,
    error,
    regenerate,
    stop,
    addToolApprovalResponse,
  } = useChat({
    id: threadId,
    messages: initialMessages,
    transport,
    // Setelah user menjawab semua usulan, lanjutkan giliran otomatis (K12-3).
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    onFinish: ({ messages: all }) => {
      // Stage yang tersimpan mengubah funnel dan laporan, jadi keduanya dibaca ulang.
      const last = all[all.length - 1];
      const saved = last?.parts.some(
        (part) =>
          isToolPart(part) &&
          part.type === "tool-add_stage" &&
          part.state === "output-available" &&
          isOkOutput(part.output),
      );
      if (saved) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.projects.all,
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
      }
      onTurnEnd();
    },
  });
  const busy = status === "submitted" || status === "streaming";

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    void sendMessage({ text: trimmed });
    setInput("");
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      submit(input);
    }
  }

  return (
    <>
      <Conversation className="min-h-0">
        <ConversationContent className="gap-6">
          {messages.length === 0 ? (
            <ConversationEmptyState>
              <div className="flex flex-col items-center gap-4">
                <Sparkles className="size-6 text-muted-foreground" />
                <div className="space-y-1">
                  <h3 className="font-medium text-sm">
                    Tanya apa saja soal tim
                  </h3>
                  <p className="text-muted-foreground text-sm">
                    AI membaca data dashboard, dan email serta kalender Anda
                    jika Google Workspace sudah terhubung.
                  </p>
                </div>
                <Suggestions className="justify-center">
                  {SUGGESTIONS.map((suggestion) => (
                    <Suggestion
                      key={suggestion}
                      suggestion={suggestion}
                      onClick={submit}
                      className="h-auto whitespace-normal py-1.5 text-left"
                    />
                  ))}
                </Suggestions>
              </div>
            </ConversationEmptyState>
          ) : (
            messages.map((message, index) => (
              <ChatMessage
                key={message.id}
                message={message}
                isLastMessage={index === messages.length - 1}
                busy={busy}
                onRespond={(approvalId, approved) =>
                  void addToolApprovalResponse({ id: approvalId, approved })
                }
              />
            ))
          )}
          {status === "submitted" ? (
            <div className="flex items-center gap-2 text-muted-foreground text-sm">
              <Loader2 className="size-4 animate-spin" />
              Sedang berpikir...
            </div>
          ) : null}
          {error ? (
            <div className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
              <p className="text-destructive">{chatErrorMessage(error)}</p>
              <div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void regenerate()}
                >
                  <RotateCcw />
                  Coba lagi
                </Button>
              </div>
            </div>
          ) : null}
        </ConversationContent>
        <ConversationScrollButton />
      </Conversation>

      <form
        className="flex items-end gap-2 border-t p-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit(input);
        }}
      >
        <Textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Tanya soal funnel, aktivitas, atau sertifikasi..."
          maxLength={MAX_INPUT_CHARS}
          rows={2}
          className="max-h-40 min-h-10 min-w-0 flex-1 resize-none"
          aria-label="Pesan untuk AI"
        />
        {busy ? (
          <Button
            type="button"
            size="icon"
            variant="outline"
            aria-label="Hentikan"
            onClick={() => void stop()}
          >
            <Square />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon"
            aria-label="Kirim"
            disabled={!input.trim()}
          >
            <SendHorizontal />
          </Button>
        )}
      </form>
    </>
  );
}

function isToolPart(part: UIMessage["parts"][number]): part is ToolUIPart {
  return part.type.startsWith("tool-");
}

/** Spesifikasi grafik dari output `show_chart` yang berhasil. */
function chartOf(output: unknown): ChartSpec | null {
  if (typeof output !== "object" || output === null) return null;
  const value = output as { ok?: unknown; chart?: unknown };
  return value.ok === true && typeof value.chart === "object" && value.chart
    ? (value.chart as ChartSpec)
    : null;
}

/** Output `add_stage` yang berhasil menyimpan (`ok: true`). */
function isOkOutput(output: unknown): boolean {
  return (
    typeof output === "object" &&
    output !== null &&
    (output as { ok?: unknown }).ok === true
  );
}

/** Provider yang menjawab (metadata dari server, lihat failover di worker/ai). */
function AnsweredBy({ metadata }: { metadata: unknown }) {
  const names =
    typeof metadata === "object" && metadata !== null
      ? (metadata as { answered_by?: unknown }).answered_by
      : undefined;
  if (!Array.isArray(names) || names.length === 0) return null;
  const labels = names.filter((n): n is string => typeof n === "string");
  if (labels.length === 0) return null;
  return (
    <p className="mt-1 text-muted-foreground text-xs">
      Dijawab oleh {labels.join(", ")}
    </p>
  );
}

type ChatMessageProps = {
  message: UIMessage;
  isLastMessage: boolean;
  busy: boolean;
  onRespond: (approvalId: string, approved: boolean) => void;
};

function ChatMessage({
  message,
  isLastMessage,
  busy,
  onRespond,
}: ChatMessageProps) {
  return (
    <Message from={message.role}>
      <MessageContent className="[overflow-wrap:anywhere]">
        {message.parts.map((part, index) => {
          const key = `${message.id}-${index}`;
          if (part.type === "text") {
            return message.role === "assistant" ? (
              <MessageResponse key={key}>{part.text}</MessageResponse>
            ) : (
              <p key={key} className="whitespace-pre-wrap">
                {part.text}
              </p>
            );
          }
          if (isToolPart(part) && part.type === "tool-show_chart") {
            const chart = chartOf(part.output);
            if (part.state === "output-available" && chart) {
              return <ChatChart key={key} spec={chart} />;
            }
            if (
              part.state === "input-streaming" ||
              part.state === "input-available"
            ) {
              return (
                <Skeleton
                  key={key}
                  className="h-64 w-full rounded-2xl"
                  aria-label="Menyiapkan grafik"
                />
              );
            }
            // Gagal (ok:false atau error): tampil sebagai kartu tool biasa.
          }
          if (isToolPart(part) && part.type === "tool-add_stage") {
            return (
              <ApprovalCard
                key={key}
                part={part}
                isLastMessage={isLastMessage}
                busy={busy}
                onRespond={(approved) =>
                  part.approval && onRespond(part.approval.id, approved)
                }
              />
            );
          }
          if (isToolPart(part)) {
            const name = part.type.slice("tool-".length);
            return (
              <Tool key={key} className="mb-0">
                <ToolHeader
                  type={part.type}
                  state={part.state}
                  title={TOOL_LABELS[name] ?? name}
                />
                <ToolContent>
                  <ToolInput input={part.input} />
                  <ToolOutput output={part.output} errorText={part.errorText} />
                </ToolContent>
              </Tool>
            );
          }
          return null;
        })}
        {message.role === "assistant" ? (
          <EvidenceSources message={message} />
        ) : null}
        {message.role === "assistant" ? (
          <AnsweredBy metadata={message.metadata} />
        ) : null}
      </MessageContent>
    </Message>
  );
}
