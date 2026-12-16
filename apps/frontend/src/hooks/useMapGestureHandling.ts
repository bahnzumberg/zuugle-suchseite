import { useEffect, useState, type RefObject } from "react";
import type L from "leaflet";

export type GestureHint = "scroll" | "touch" | null;

const HINT_DURATION_MS = 1500;

/**
 * Keeps an embedded map from hijacking page scroll: plain wheel scrolls the
 * page (Ctrl/⌘ + wheel or trackpad pinch zooms), and on touch devices one
 * finger scrolls the page while two fingers pan/zoom the map.
 */
export function useMapGestureHandling(
  map: L.Map | null,
  containerRef: RefObject<HTMLElement | null>,
  isFullscreen: boolean,
): GestureHint {
  const [hint, setHint] = useState<GestureHint>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!map || !container || isFullscreen) return;

    const isTouch = window.matchMedia("(pointer: coarse)").matches;
    let timer: number | undefined;

    const showHint = (next: GestureHint) => {
      setHint(next);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setHint(null), HINT_DURATION_MS);
    };
    const isOnControl = (e: Event) =>
      (e.target as Element).closest?.(".leaflet-control") != null;

    // Capture phase on the wrapper runs before Leaflet's own listener on the
    // map container, so stopping propagation keeps Leaflet from zooming while
    // the browser still scrolls the page.
    const onWheel = (e: WheelEvent) => {
      if (isOnControl(e)) return;
      if (e.ctrlKey || e.metaKey) {
        setHint(null);
        return;
      }
      e.stopPropagation();
      showHint("scroll");
    };

    const onTouchMove = (e: TouchEvent) => {
      if (isOnControl(e)) return;
      if (e.touches.length === 1) showHint("touch");
      else setHint(null);
    };

    container.addEventListener("wheel", onWheel, {
      capture: true,
      passive: true,
    });
    if (isTouch) {
      // Two-finger panning is handled by touchZoom.
      map.dragging.disable();
      container.addEventListener("touchmove", onTouchMove, { passive: true });
    }

    return () => {
      window.clearTimeout(timer);
      setHint(null);
      container.removeEventListener("wheel", onWheel, { capture: true });
      if (isTouch) {
        map.dragging.enable();
        container.removeEventListener("touchmove", onTouchMove);
      }
    };
  }, [map, containerRef, isFullscreen]);

  return hint;
}
