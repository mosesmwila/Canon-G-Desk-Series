import React, { useState, useRef, useCallback } from "react";
import { MoveHorizontal } from "lucide-react";

interface BeforeAfterSliderProps {
  originalUrl: string;
  enhancedUrl: string;
  isUpdating?: boolean;
}

export const BeforeAfterSlider: React.FC<BeforeAfterSliderProps> = ({
  originalUrl,
  enhancedUrl,
  isUpdating = false,
}) => {
  const [splitPercent, setSplitPercent] = useState<number>(50);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<boolean>(false);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPercent(Math.max(2, Math.min(98, pct)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateSplitFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setSplitPercent((p) => Math.max(2, p - 4));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setSplitPercent((p) => Math.min(98, p + 4));
    }
  };

  return (
    <div
      ref={containerRef}
      role="slider"
      tabIndex={0}
      aria-label="Before and after comparison slider"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(splitPercent)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className="relative inline-grid place-items-center max-h-full max-w-full rounded-xl overflow-hidden shadow-md border border-black/[0.08] bg-white select-none cursor-ew-resize touch-none focus:outline-none focus:ring-2 focus:ring-[#007AFF]/50"
    >
      {/* Base layer: Enhanced image (right side visible) */}
      <img
        src={enhancedUrl}
        alt="Enhanced preview"
        draggable={false}
        className="col-start-1 row-start-1 max-h-[calc(100vh-14.5rem)] max-w-full object-contain block pointer-events-none"
      />

      {/* Overlay layer: Original image clipped to left of divider */}
      <img
        src={originalUrl}
        alt="Original preview"
        draggable={false}
        style={{
          clipPath: `inset(0 ${100 - splitPercent}% 0 0)`,
        }}
        className="col-start-1 row-start-1 max-h-[calc(100vh-14.5rem)] max-w-full object-contain block pointer-events-none"
      />

      {/* Corner badges */}
      <div className="pointer-events-none absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-black/60 backdrop-blur-md text-white text-[11px] font-medium shadow-xs">
        Original
      </div>
      <div className="pointer-events-none absolute top-3 right-3 px-2.5 py-0.5 rounded-full bg-[#007AFF]/85 backdrop-blur-md text-white text-[11px] font-medium shadow-xs flex items-center gap-1.5">
        <span>Enhanced</span>
        {isUpdating && (
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
        )}
      </div>

      {/* Draggable vertical divider line & handle */}
      <div
        style={{ left: `${splitPercent}%` }}
        className="pointer-events-none absolute inset-y-0 -translate-x-1/2 w-[2px] bg-white shadow-[0_0_8px_rgba(0,0,0,0.45)]"
      >
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/95 border border-black/[0.14] shadow-md flex items-center justify-center text-zinc-700">
          <MoveHorizontal className="w-4 h-4" />
        </div>
      </div>
    </div>
  );
};
