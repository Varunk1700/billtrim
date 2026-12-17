"use client";

import { useEffect, useRef } from "react";

const CELL = 32;
const POOL = 14;

/**
 * The ruled paper behind the landing page. Thin lines in CSS; round the pointer the lines
 * turn marigold, and each cell the pointer crosses fills in and fades. Fine pointers only:
 * on touch the grid stays still. Opacity only, so it is kept under reduced motion too.
 */
export default function GridField() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || !matchMedia("(pointer: fine)").matches) return;
    const cells = [...root.querySelectorAll<HTMLElement>(".grid-field__cell")];
    let next = 0;
    let last = "";
    let frame = 0;
    let x = 0;
    let y = 0;

    const paint = () => {
      frame = 0;
      root.style.setProperty("--mx", `${x}px`);
      root.style.setProperty("--my", `${y}px`);
      const cx = Math.floor(x / CELL);
      const cy = Math.floor(y / CELL);
      const key = `${cx},${cy}`;
      if (key === last) return;
      last = key;
      const cell = cells[next];
      next = (next + 1) % cells.length;
      cell.style.transform = `translate(${cx * CELL}px, ${cy * CELL}px)`;
      cell.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, easing: "ease-out" });
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      x = e.clientX;
      y = e.clientY;
      root.dataset.on = "";
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const leave = () => {
      delete root.dataset.on;
      last = "";
    };

    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <div ref={ref} className="grid-field" aria-hidden="true">
      {Array.from({ length: POOL }, (_, i) => (
        <span key={i} className="grid-field__cell" />
      ))}
    </div>
  );
}
