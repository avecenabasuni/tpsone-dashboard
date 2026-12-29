import { FocusPoint } from "@/components/focus-point";

export function TargetScale({
  progress,
  target,
  zero,
}: {
  progress: number;
  target: string;
  zero: string;
}) {
  const scale = Math.max(1.2, Math.ceil(progress * 5 + 0.5) / 5);
  const end = Math.max(0, progress / scale) * 100;
  return (
    <span className="block w-full px-3 pt-4">
      <span
        aria-hidden="true"
        className="relative block h-1.5 rounded-full bg-activity/15"
      >
        <span className="absolute -top-2 h-1 w-full bg-[repeating-linear-gradient(to_right,currentColor_0_1px,transparent_1px_3.125%)] text-activity/30" />
        <span
          className="data-bar absolute inset-y-0 left-0 rounded-full bg-activity"
          style={{ width: `${end}%` }}
        />
        <span
          className="data-marker absolute -top-2 h-[22px] w-0.5 bg-current"
          style={{ left: `${100 / scale}%` }}
        />
        <span
          className="data-marker absolute top-1/2"
          style={{ left: `${end}%` }}
        >
          <FocusPoint />
        </span>
      </span>
      <span className="mt-3 flex flex-wrap justify-between gap-1 text-xs">
        <span className="text-deck-muted">{zero}</span>
        <span className="font-semibold">Target {target}</span>
      </span>
    </span>
  );
}
