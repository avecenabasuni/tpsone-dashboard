// AI Elements (elements.ai-sdk.dev/api/registry/message.json), disesuaikan untuk project ini.
// Hanya Message, MessageContent, dan MessageResponse yang dipakai. Branch dan
// action dibuang, dan Streamdown dipakai tanpa plugin (cjk, code/shiki, math,
// mermaid) supaya chunk chat tetap kecil. Streamdown tetap menyaring HTML, dan
// gambar dibuang (lihat DISALLOWED_ELEMENTS).
import type { UIMessage } from "ai";
import type { ComponentProps, HTMLAttributes } from "react";
import { lazy, memo, Suspense } from "react";
import { cn } from "@/lib/utils";

export type MessageProps = HTMLAttributes<HTMLDivElement> & {
  from: UIMessage["role"];
};

export const Message = ({ className, from, ...props }: MessageProps) => (
  <div
    className={cn(
      "group flex w-full max-w-[95%] flex-col gap-2",
      from === "user" ? "is-user ml-auto justify-end" : "is-assistant",
      className,
    )}
    {...props}
  />
);

export type MessageContentProps = HTMLAttributes<HTMLDivElement>;

export const MessageContent = ({
  children,
  className,
  ...props
}: MessageContentProps) => (
  <div
    className={cn(
      "flex w-fit min-w-0 max-w-full flex-col gap-2 overflow-hidden text-sm",
      "group-[.is-user]:ml-auto group-[.is-user]:rounded-lg group-[.is-user]:bg-secondary group-[.is-user]:px-4 group-[.is-user]:py-3 group-[.is-user]:text-foreground",
      "group-[.is-assistant]:text-foreground",
      className,
    )}
    {...props}
  >
    {children}
  </div>
);

const Streamdown = lazy(async () => ({
  default: (await import("streamdown")).Streamdown,
}));

export type MessageResponseProps = ComponentProps<typeof Streamdown>;

/**
 * Gambar di jawaban AI tidak dirender. Jawaban bisa terpengaruh isi email
 * (prompt injection), dan `<img>` ke domain luar dimuat browser tanpa diklik,
 * sehingga data bisa bocor lewat URL gambar.
 */
const DISALLOWED_ELEMENTS = ["img"];

export const MessageResponse = memo(
  ({ className, ...props }: MessageResponseProps) => (
    <Suspense
      fallback={<p className="whitespace-pre-wrap">{props.children}</p>}
    >
      <Streamdown
        className={cn(
          "size-full [&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
          // Baris kedua sebuah butir sejajar dengan teksnya, bukan dengan tandanya.
          "[&_ol]:list-outside [&_ol]:pl-5 [&_ul]:list-outside [&_ul]:pl-4",
          className,
        )}
        disallowedElements={DISALLOWED_ELEMENTS}
        {...props}
      />
    </Suspense>
  ),
  (prevProps, nextProps) =>
    prevProps.children === nextProps.children &&
    nextProps.isAnimating === prevProps.isAnimating,
);

MessageResponse.displayName = "MessageResponse";
