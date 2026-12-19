"use client";

import { useRef, type ReactNode } from "react";

/**
 * Magnetic Pull：元素向鼠标方向轻微偏移，移开即回弹。
 * 用于画布工具条等「连线/连接」类控件，磁吸半径约 64px、最大偏移 8px。
 */
export function Magnetic({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  function onMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = e.clientX - cx;
    const dy = e.clientY - cy;
    const dist = Math.hypot(dx, dy) || 1;
    const RADIUS = 64;
    if (dist < RADIUS) {
      const f = (1 - dist / RADIUS) * 8;
      el.style.transform = `translate(${(dx / dist) * f}px, ${(dy / dist) * f}px)`;
    } else {
      el.style.transform = "";
    }
  }

  function onMouseLeave() {
    if (ref.current) ref.current.style.transform = "";
  }

  return (
    <div
      ref={ref}
      className="inline-block"
      style={{ transition: "transform 150ms ease-out", willChange: "transform" }}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
    >
      {children}
    </div>
  );
}
