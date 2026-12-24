// Panel "RADAR AI" (kolom kanan, bukan modal). Dimuat lazy dari layout supaya
// Streamdown dan AI SDK tidak masuk bundle utama. Panel yang ditutup hanya
// disembunyikan supaya sesi useChat tetap hidup saat pindah halaman; refresh
// browser mengosongkannya (keputusan user 2026-11-26).
//
// Client hanya mengirim `thread_id` dan pesan terakhir (plus `context`
// halaman). Riwayat disimpan dan dimuat server (design.md, Endpoint
// `/api/chat`), jadi setiap thread punya sesi `useChat` sendiri yang
// di-mount ulang lewat `key`.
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
  Check,
  History,
  MessageSquarePlus,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import type { StickToBottomContext } from "use-stick-to-bottom";
import { AgentSteps } from "@/components/ai/agent-steps";
import { ChatComposer } from "@/components/ai/chat-composer";
import { ChatEmptyState } from "@/components/ai/chat-empty-state";
import { ChatNavigateProvider } from "@/components/ai/deal-link";
import { type PageContext, usePageContext } from "@/components/ai/page-context";
import { ReceiptRow } from "@/components/ai/receipt-row";
import { planOf, StepPlan } from "@/components/ai/step-plan";
import {
  APPROVAL_TOOLS,
  AUTO_WRITE_TOOLS,
  isToolPart,
  parseOutcome,
  toolNameOf,
} from "@/components/ai/tool-meta";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message";
import { ActionCard } from "@/components/approval-card";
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
import { dealIdsOf, readableAnswer } from "@/lib/ai-text";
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

const threadDateFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

type PanelCommand = { id: number; text: string };

type ChatPanelProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Prompt dari command bar di header. `id` baru = prompt baru. */
  pendingPrompt?: { id: number; text: string } | null;
  /** Dipanggil begitu prompt diambil panel, supaya induk bisa mengosongkannya. */
  onPromptConsumed?: () => void;
};

export default function ChatPanel({
  open,
  onOpenChange,
  pendingPrompt,
  onPromptConsumed,
}: ChatPanelProps) {
  const queryClient = useQueryClient();
  // Thread baru memakai UUID dari client (design.md, keputusan 2026-11-05).
  const [threadId, setThreadId] = useState<string>(() => crypto.randomUUID());
  const [isNew, setIsNew] = useState(true);
  const [command, setCommand] = useState<PanelCommand | null>(null);

  const pageContext = usePageContext();
  // Dibaca saat request dikirim, bukan saat transport dibuat.
  const contextRef = useRef<PageContext>(pageContext);
  contextRef.current = pageContext;

  const threads = useQuery({ ...chatThreadsQueryOptions, enabled: open });
  const detail = useQuery({
    ...chatThreadQueryOptions(threadId),
    enabled: open && !isNew,
  });

  const takePrompt = useEffectEvent((prompt: PanelCommand) => {
    onOpenChange(true);
    setCommand(prompt);
    onPromptConsumed?.();
  });
  const lastPromptId = useRef<number | null>(null);
  const promptId = pendingPrompt?.id;
  const promptText = pendingPrompt?.text;
  useEffect(() => {
    if (promptId === undefined || promptText === undefined) return;
    if (lastPromptId.current === promptId) return;
    lastPromptId.current = promptId;
    takePrompt({ id: promptId, text: promptText.trim() });
  }, [promptId, promptText]);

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

  // Layar penuh di mobile menutupi halaman, jadi tutup setelah pindah ke deal.
  function handleNavigate() {
    if (!window.matchMedia("(min-width: 1024px)").matches) {
      onOpenChange(false);
    }
  }

  const savedThread = threads.data?.some((t) => t.id === threadId) ?? false;

  const sessionProps = {
    contextRef,
    pageContext,
    command,
    onCommandHandled: (id: number) =>
      setCommand((current) => (current?.id === id ? null : current)),
    onTurnEnd: handleTurnEnd,
  };

  return (
    <aside
      aria-label="RADAR AI"
      className={cn(
        "flex-col bg-card",
        "fixed inset-0 z-50 lg:sticky lg:inset-auto lg:top-0 lg:z-auto lg:h-svh lg:w-96 lg:shrink-0 lg:border-l",
        open ? "flex" : "hidden",
      )}
    >
      <header className="border-b px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-gradient text-white shadow-[0_8px_22px_-10px_var(--brand-shadow)]"
          >
            <Sparkles className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-semibold text-base leading-5">
              RADAR AI
            </h2>
            <p className="line-clamp-2 text-muted-foreground text-xs leading-4">
              Agen · baca &amp; jalankan aksi dengan persetujuan
            </p>
          </div>
          <div className="flex shrink-0 items-center">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Riwayat chat"
                >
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
              className="size-9"
              aria-label="Chat baru"
              onClick={startNewThread}
            >
              <MessageSquarePlus />
            </Button>
            {savedThread ? (
              <Button
                variant="ghost"
                size="icon"
                className="size-9"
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
              className="size-9"
              aria-label="Tutup panel AI"
              onClick={() => onOpenChange(false)}
            >
              <X />
            </Button>
          </div>
        </div>
        <p className="sr-only">
          Agen AI yang membaca data funnel, aktivitas, sertifikasi, email, dan
          kalender, lalu menyiapkan atau menjalankan aksi. Perubahan deal selalu
          menunggu persetujuan Anda.
        </p>
      </header>

      <ChatNavigateProvider value={handleNavigate}>
        {isNew ? (
          <ChatSession
            key={threadId}
            threadId={threadId}
            initialMessages={[]}
            {...sessionProps}
          />
        ) : detail.isPending ? (
          <div className="flex flex-1 flex-col gap-3 p-4" aria-busy="true">
            <span className="sr-only">Memuat chat…</span>
            <Skeleton className="h-12 w-3/4 self-end" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-10 w-2/3" />
          </div>
        ) : detail.isError ? (
          <div className="flex flex-1 flex-col items-start gap-3 p-4">
            <p className="text-destructive text-sm">
              {errorMessage(detail.error)}
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void detail.refetch()}
            >
              <RotateCcw />
              Coba lagi
            </Button>
          </div>
        ) : (
          <ChatSession
            key={threadId}
            threadId={threadId}
            initialMessages={detail.data.messages}
            {...sessionProps}
          />
        )}
      </ChatNavigateProvider>
    </aside>
  );
}

type ChatSessionProps = {
  threadId: string;
  initialMessages: UIMessage[];
  contextRef: RefObject<PageContext>;
  pageContext: PageContext;
  command: PanelCommand | null;
  onCommandHandled: (id: number) => void;
  onTurnEnd: () => void;
};

function ChatSession({
  threadId,
  initialMessages,
  contextRef,
  pageContext,
  command,
  onCommandHandled,
  onTurnEnd,
}: ChatSessionProps) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<StickToBottomContext>(null);
  const queryClient = useQueryClient();
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        // Fungsi, dievaluasi per request (ai-sdk.dev/docs/ai-sdk-ui/transport,
        // "Dynamic Configuration"), jadi selalu membawa Pilihan_Tenant terkini.
        headers: tenantChatHeaders,
        // Giliran user: hanya pesan terakhir + id thread + konteks halaman.
        // Giliran approval (pesan terakhir assistant): hanya keputusan
        // approval. Server memuat riwayat dan input tool sendiri (K12-2, K12-3).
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
            body: { thread_id: id, message: last, context: contextRef.current },
          };
        },
      }),
    [contextRef],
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
      // Aksi tulis yang tersimpan mengubah funnel, aktivitas, dan laporan,
      // jadi semuanya dibaca ulang.
      const last = all[all.length - 1];
      const saved = last?.parts.some(
        (part) =>
          isToolPart(part) &&
          (APPROVAL_TOOLS.has(toolNameOf(part)) ||
            AUTO_WRITE_TOOLS.has(toolNameOf(part))) &&
          part.state === "output-available" &&
          parseOutcome(part.output)?.ok === true,
      );
      if (saved) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.projects.all,
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.activities.all,
        });
        void queryClient.invalidateQueries({ queryKey: queryKeys.reports.all });
      }
      onTurnEnd();
    },
  });
  const busy = status === "submitted" || status === "streaming";
  const dealIds = useMemo(() => dealIdsOf(messages), [messages]);

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    void sendMessage({ text: trimmed });
    setInput("");
    void scrollRef.current?.scrollToBottom();
  }

  function draft(text: string) {
    setInput(text);
    textareaRef.current?.focus();
  }

  // Prompt dari command bar: kirim sekali; teks kosong hanya memfokuskan input.
  // Saat AI masih menjawab, teks dimasukkan ke kolom pesan supaya tidak hilang.
  const handledCommand = useRef<number | null>(null);
  const runCommand = useEffectEvent((next: PanelCommand) => {
    if (next.text && !busy) {
      submit(next.text);
    } else if (next.text) {
      setInput((current) => current || next.text);
    }
    textareaRef.current?.focus();
    onCommandHandled(next.id);
  });
  useEffect(() => {
    if (command === null || handledCommand.current === command.id) return;
    handledCommand.current = command.id;
    runCommand(command);
  }, [command]);

  return (
    <>
      <Conversation className="min-h-0" contextRef={scrollRef}>
        <ConversationContent className="gap-5">
          {messages.length === 0 ? (
            <ChatEmptyState
              context={pageContext}
              onSend={submit}
              onDraft={draft}
            />
          ) : (
            messages.map((message, index) => (
              <ChatMessage
                key={message.id}
                message={message}
                dealIds={dealIds}
                onDraft={draft}
                isLastMessage={index === messages.length - 1}
                busy={busy}
                onRespond={(approvalId, approved) =>
                  void addToolApprovalResponse({ id: approvalId, approved })
                }
              />
            ))
          )}
          {status === "submitted" ? (
            <div
              role="status"
              className="flex items-center gap-2 text-muted-foreground text-sm"
            >
              <Sparkles className="size-4 text-brand motion-safe:animate-pulse" />
              <span className="motion-safe:animate-pulse">
                AI sedang bekerja…
              </span>
            </div>
          ) : null}
          {error ? (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm"
            >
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

      <ChatComposer
        value={input}
        onChange={setInput}
        onSubmit={() => submit(input)}
        onStop={() => void stop()}
        busy={busy}
        textareaRef={textareaRef}
      />
    </>
  );
}

/** Spesifikasi grafik dari output `show_chart` yang berhasil. */
function chartOf(output: unknown): ChartSpec | null {
  if (typeof output !== "object" || output === null) return null;
  const value = output as { ok?: unknown; chart?: unknown };
  return value.ok === true && typeof value.chart === "object" && value.chart
    ? (value.chart as ChartSpec)
    : null;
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

type ToolKind =
  | "chart"
  | "chart-pending"
  | "plan"
  | "plan-pending"
  | "action"
  | "receipt"
  | "step";

/**
 * Tool tulis (dan tool apa pun yang meminta persetujuan) jadi kartu aksi;
 * tool otomatis yang selesai jadi receipt; sisanya langkah di timeline.
 */
function classifyTool(part: ToolUIPart): ToolKind {
  const name = toolNameOf(part);
  if (name === "show_chart" || name === "show_steps") {
    const kind = name === "show_chart" ? "chart" : "plan";
    const shown = kind === "chart" ? chartOf : planOf;
    if (part.state === "output-available" && shown(part.output)) return kind;
    if (part.state === "input-streaming" || part.state === "input-available") {
      return `${kind}-pending`;
    }
    return "step";
  }
  if (
    APPROVAL_TOOLS.has(name) ||
    part.state === "approval-requested" ||
    part.state === "approval-responded" ||
    part.state === "output-denied"
  ) {
    return "action";
  }
  if (
    AUTO_WRITE_TOOLS.has(name) &&
    (part.state === "output-available" || part.state === "output-error")
  ) {
    return "receipt";
  }
  return "step";
}

type ChatMessageProps = {
  message: UIMessage;
  /** Id deal di percakapan ini, yang tidak perlu tampil di jawaban. */
  dealIds: ReadonlySet<string>;
  /** Mengisi kolom pesan. */
  onDraft: (text: string) => void;
  isLastMessage: boolean;
  busy: boolean;
  onRespond: (approvalId: string, approved: boolean) => void;
};

function ChatMessage({
  message,
  dealIds,
  onDraft,
  isLastMessage,
  busy,
  onRespond,
}: ChatMessageProps) {
  const nodes: ReactNode[] = [];
  const tidy = (text: string) => readableAnswer(text, dealIds);
  let steps: { key: string; part: ToolUIPart }[] = [];
  const flushSteps = () => {
    const first = steps[0];
    if (!first) return;
    nodes.push(
      <AgentSteps
        key={`steps-${first.key}`}
        parts={steps}
        label="Langkah AI"
        active={isLastMessage && busy}
      />,
    );
    steps = [];
  };

  const pending: ToolUIPart[] = [];

  message.parts.forEach((part, index) => {
    const key = `${message.id}-${index}`;
    if (part.type === "text") {
      flushSteps();
      nodes.push(
        message.role === "assistant" ? (
          <MessageResponse key={key}>{tidy(part.text)}</MessageResponse>
        ) : (
          <p key={key} className="whitespace-pre-wrap">
            {part.text}
          </p>
        ),
      );
      return;
    }
    if (!isToolPart(part)) return;

    const kind = classifyTool(part);
    if (kind === "step") {
      steps.push({ key, part });
      return;
    }
    flushSteps();
    if (kind === "chart") {
      const chart = chartOf(part.output);
      if (chart) {
        const { title, description } = chart;
        const spec = {
          ...chart,
          title: tidy(title),
          description: description && tidy(description),
        };
        nodes.push(<ChatChart key={key} spec={spec} />);
      }
    } else if (kind === "plan") {
      const plan = planOf(part.output);
      if (plan) {
        const shown = {
          title: tidy(plan.title),
          steps: plan.steps.map((step) => ({
            ...step,
            action: tidy(step.action),
            reason: step.reason && tidy(step.reason),
          })),
        };
        nodes.push(<StepPlan key={key} plan={shown} onDraft={onDraft} />);
      }
    } else if (kind === "chart-pending" || kind === "plan-pending") {
      nodes.push(
        <Skeleton
          key={key}
          className="h-64 w-full rounded-2xl"
          aria-label={
            kind === "plan-pending" ? "Menyusun langkah" : "Menyiapkan grafik"
          }
        />,
      );
    } else if (kind === "receipt") {
      nodes.push(<ReceiptRow key={key} part={part} />);
    } else {
      if (part.state === "approval-requested" && part.approval) {
        pending.push(part);
      }
      nodes.push(
        <ActionCard
          key={key}
          part={part}
          isLastMessage={isLastMessage}
          busy={busy}
          onRespond={(approved) =>
            part.approval && onRespond(part.approval.id, approved)
          }
        />,
      );
    }
  });
  flushSteps();

  const showBatch = isLastMessage && pending.length >= 2;

  return (
    <Message from={message.role}>
      <MessageContent
        className={cn(
          "[overflow-wrap:anywhere]",
          message.role === "assistant" && "w-full",
        )}
      >
        {nodes}
        {showBatch ? (
          <BatchApproval
            count={pending.length}
            busy={busy}
            onRespondAll={(approved) => {
              for (const part of pending) {
                if (part.approval) onRespond(part.approval.id, approved);
              }
            }}
          />
        ) : null}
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

function BatchApproval({
  count,
  busy,
  onRespondAll,
}: {
  count: number;
  busy: boolean;
  onRespondAll: (approved: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand/20 bg-brand/5 px-3 py-2.5">
      <p className="w-full text-xs">{count} usulan menunggu keputusan</p>
      <Button size="sm" disabled={busy} onClick={() => onRespondAll(true)}>
        <Check />
        Setujui semua ({count})
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => onRespondAll(false)}
      >
        <X />
        Tolak semua
      </Button>
    </div>
  );
}
