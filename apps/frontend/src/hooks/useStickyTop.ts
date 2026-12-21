import { useEffect, useState } from "react";

const BOTTOM_GAP_PX = 16;

/**
 * `top` for a `position: sticky` element that may be taller than the window.
 * While it fits, it sticks at `offset`; once it is taller, it sticks by its
 * bottom edge instead, so its lower part never ends up out of reach.
 */
export function useStickyTop(offset: number) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [top, setTop] = useState(offset);

  useEffect(() => {
    if (!el) return;
    const update = () =>
      setTop(
        Math.min(offset, window.innerHeight - el.offsetHeight - BOTTOM_GAP_PX),
      );
    // Also fires once right after `observe`, which sets the initial value.
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [el, offset]);

  return [setEl, top] as const;
}
