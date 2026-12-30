import type { ReactNode } from "react";
import { ProfileName } from "./member-profile";
import { PanelAvatar } from "./panel-patterns";
import { DisclosureChevron } from "./ui/disclosure";

export function PanelChange({
  title,
  actor,
  actorId,
  metadata,
  children,
}: {
  title: string;
  actor: string;
  actorId?: string;
  metadata: ReactNode;
  children?: ReactNode;
}) {
  const identity = actorId ? (
    <ProfileName person={{ id: actorId, full_name: actor }} />
  ) : (
    actor
  );
  const heading = (
    <>
      <PanelAvatar name={actor} />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block font-semibold">{title}</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          {children ? actor : identity}
          {metadata}
        </span>
      </span>
    </>
  );
  return (
    <li className="text-sm [overflow-wrap:anywhere]">
      {children ? (
        <details className="group/disclosure">
          <summary className="radar-action-row -mx-2 flex list-none items-center gap-3 p-2 [&::-webkit-details-marker]:hidden">
            {heading}
            <DisclosureChevron />
          </summary>
          <div className="space-y-2 pb-2 pl-11 pt-1">
            {children}
            {actorId && (
              <div className="text-xs text-muted-foreground">
                Diubah oleh {identity}
              </div>
            )}
          </div>
        </details>
      ) : (
        <div
          className={
            actorId
              ? "radar-action-row panel-person-action relative -mx-2 flex items-center gap-3 p-2"
              : "flex items-center gap-3 py-2"
          }
        >
          {heading}
        </div>
      )}
    </li>
  );
}
