import { useState, type PointerEvent } from "react";

/**
 * Picking a point on a chart: hover, tap or drag anywhere over the plot, or arrow keys on the range
 * input laid over it. `nearest` turns a position across the plot (0 to 1) into a point.
 */
export function useScrub(rest: number, nearest: (position: number) => number) {
  const [picked, setPicked] = useState<number | null>(null);
  const pick = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0) setPicked(nearest(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))));
  };
  return {
    index: picked ?? rest,
    setPicked,
    plot: {
      onPointerDown: pick,
      onPointerMove: pick,
      // A finger lifting keeps its point; a mouse leaving goes back to the latest.
      onPointerLeave: (e: PointerEvent<HTMLElement>) => {
        if (e.pointerType === "mouse") setPicked(null);
      },
    },
  };
}
