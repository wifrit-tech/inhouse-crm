"use client";

import React, { useCallback, useEffect, useRef } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { paintStroke, type Point, type Stroke } from "./strokes";

/** A box to sign in with a finger, a stylus or the mouse. Wrap `onChange` so that it gets the whole signature after each stroke. */
export function SignaturePad({ label, strokes, onChange, disabled, error }: {
  label: string;
  strokes: Stroke[];
  onChange: (strokes: Stroke[]) => void;
  disabled?: boolean;
  error?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** The stroke being drawn. Only its own pointer adds to it, so a resting hand does not disturb the pen. */
  const drawing = useRef<{ pointerId: number; stroke: Stroke } | null>(null);
  const shown = useRef(strokes);
  shown.current = strokes;

  const redraw = useCallback(() => {
    const element = canvas.current, context = element?.getContext("2d");
    if (!element || !context) return;
    const ratio = window.devicePixelRatio || 1, { clientWidth, clientHeight } = element;
    element.width = Math.round(clientWidth * ratio);
    element.height = Math.round(clientHeight * ratio);
    for (const stroke of [...shown.current, ...(drawing.current ? [drawing.current.stroke] : [])]) paintStroke(context, stroke, element.width, element.height);
  }, []);
  useEffect(redraw, [redraw, strokes]);
  // Turning the phone changes the size of the box, which empties a canvas.
  useEffect(() => {
    if (!canvas.current) return;
    const observer = new ResizeObserver(redraw);
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [redraw]);

  const pointOf = (event: { clientX: number; clientY: number }): Point => {
    const box = canvas.current!.getBoundingClientRect(), part = (value: number, size: number) => Math.min(1, Math.max(0, value / size));
    return [part(event.clientX - box.left, box.width), part(event.clientY - box.top, box.height)];
  };
  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled || drawing.current || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = { pointerId: event.pointerId, stroke: [pointOf(event)] };
    redraw();
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const current = drawing.current, context = canvas.current?.getContext("2d");
    if (!current || current.pointerId !== event.pointerId || !context) return;
    const last = current.stroke.at(-1)!, all = event.nativeEvent.getCoalescedEvents?.() ?? [];
    const added = (all.length ? all : [event.nativeEvent]).map(pointOf);
    current.stroke.push(...added);
    paintStroke(context, [last, ...added], context.canvas.width, context.canvas.height);
  };
  const end = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const current = drawing.current;
    if (!current || current.pointerId !== event.pointerId) return;
    drawing.current = null;
    onChange([...shown.current, current.stroke]);
  };

  return (
    <div>
      <div className="mb-1.5 flex min-h-8 items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink">{label}<span className="ml-0.5 text-rose-500">*</span></p>
        <Button size="sm" variant="ghost" icon={<Eraser className="h-3.5 w-3.5" />} disabled={disabled || !strokes.length} aria-label={`Clear: ${label}`} onClick={() => onChange([])}>Clear</Button>
      </div>
      <div className={cn("relative rounded-lg border-2 border-dashed bg-white", error ? "border-rose-300" : "border-borderline")}>
        {!strokes.length && <p className="pointer-events-none absolute inset-x-0 bottom-3 select-none text-center text-xs text-ink-muted">Sign here</p>}
        <canvas
          ref={canvas}
          role="img"
          aria-label={`${label}: ${strokes.length ? "signed" : "empty"}`}
          className={cn("relative block aspect-[2/1] w-full touch-none select-none", disabled ? "cursor-not-allowed" : "cursor-crosshair")}
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onContextMenu={(event) => event.preventDefault()}
        />
      </div>
      {error && <p className="mt-1.5 text-xs text-rose-600">{error}</p>}
    </div>
  );
}
