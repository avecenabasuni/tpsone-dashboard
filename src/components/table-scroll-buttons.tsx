import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { IconAction } from "@/components/icon-action";

export function TableScrollButtons({
  viewport,
}: {
  viewport: HTMLElement | null;
}) {
  const [edges, setEdges] = useState({ left: true, right: true });
  useEffect(() => {
    if (!viewport) return;
    const sync = () => {
      const left = viewport.scrollLeft <= 1;
      const right =
        viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 1;
      setEdges((prev) =>
        prev.left === left && prev.right === right ? prev : { left, right },
      );
    };
    const observer = new ResizeObserver(sync);
    observer.observe(viewport);
    if (viewport.firstElementChild)
      observer.observe(viewport.firstElementChild);
    viewport.addEventListener("scroll", sync);
    sync();
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", sync);
    };
  }, [viewport]);
  if (!viewport || (edges.left && edges.right)) return null;
  const move = (direction: number) => {
    const frozen = Array.from(
      viewport.querySelectorAll("thead .table-sticky"),
    ).filter((cell) => getComputedStyle(cell).position === "sticky");
    const last = frozen[frozen.length - 1];
    const width = last
      ? last.getBoundingClientRect().right -
        viewport.getBoundingClientRect().left
      : 0;
    viewport.scrollBy({
      left: direction * Math.max(120, (viewport.clientWidth - width) * 0.8),
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  return (
    <>
      <IconAction
        variant="outline"
        label="Geser kolom ke kiri"
        disabled={edges.left}
        onClick={() => move(-1)}
      >
        <ChevronLeft />
      </IconAction>
      <IconAction
        variant="outline"
        label="Geser kolom ke kanan"
        disabled={edges.right}
        onClick={() => move(1)}
      >
        <ChevronRight />
      </IconAction>
    </>
  );
}
