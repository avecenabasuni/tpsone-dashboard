const selected =
  '[data-segment][data-state="checked"], [role="tab"][data-state="active"], [data-sidebar="menu-button"][data-active="true"]';

// Measure only on selection changes. The decorative accent travels while
// the real label, background, focus and accessible state update immediately.
export function trackSelection(group: HTMLElement | null) {
  if (!group) return;
  let current = group.querySelector<HTMLElement>(selected);
  const observer = new MutationObserver(() => {
    const next = group.querySelector<HTMLElement>(selected);
    if (current === next) return;
    const previous = current;
    current = next;
    previous?.removeAttribute("data-travel");
    if (
      !previous ||
      !next ||
      !group.contains(previous) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const from = previous.getBoundingClientRect();
    const to = next.getBoundingClientRect();
    if (!from.width || !to.width) return;
    next.style.setProperty("--from-x", from.left - to.left + "px");
    next.style.setProperty("--from-y", from.top - to.top + "px");
    next.style.setProperty("--from-scale", String(from.width / to.width));
    next.setAttribute("data-travel", "");
  });
  observer.observe(group, {
    subtree: true,
    attributeFilter: ["data-active", "data-state"],
  });
  return () => observer.disconnect();
}
