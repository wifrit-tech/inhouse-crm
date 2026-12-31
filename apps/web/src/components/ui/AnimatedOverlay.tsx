"use client";

import React, { useLayoutEffect, useRef } from "react";

const DURATION_MS = 220;
const TIMING: KeyframeAnimationOptions = { duration: DURATION_MS, easing: "ease-in-out", fill: "both" };

interface AnimatedOverlayProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Where the panel starts when opening and ends when closing. */
  hiddenPanel: Keyframe;
}

const animate = (overlay: HTMLElement, hiddenPanel: Keyframe, closing: boolean) => {
  const [backdrop, panel] = Array.from(overlay.children);
  const direction = closing ? "reverse" : "normal";
  backdrop?.animate([{ opacity: 0 }, { opacity: 1 }], { ...TIMING, direction });
  // Nothing stays applied after opening, so the panel is laid out exactly as it is without an animation.
  panel?.animate([hiddenPanel, { opacity: 1, transform: "none" }], { ...TIMING, direction, fill: closing ? "both" : "backwards" });
};

/** A picture of the overlay as the user last saw it. It cannot be clicked, focused or submitted. */
const copyOf = (overlay: HTMLElement) => {
  const copy = overlay.cloneNode(true) as HTMLElement;
  const originals = overlay.querySelectorAll<HTMLElement>("*");
  copy.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    const original = originals[index]!;
    if (original instanceof HTMLSelectElement || original instanceof HTMLTextAreaElement || (original instanceof HTMLInputElement && original.type !== "file"))
      (element as HTMLInputElement).value = original.value;
    if (original instanceof HTMLIFrameElement) element.removeAttribute("src");
    element.removeAttribute("id");
    element.removeAttribute("name");
  });
  copy.inert = true;
  copy.setAttribute("aria-hidden", "true");
  copy.removeAttribute("role");
  copy.style.pointerEvents = "none";
  return { copy, scrolled: Array.from(originals, ({ scrollTop, scrollLeft }) => ({ scrollTop, scrollLeft })) };
};

/**
 * Eases a backdrop (first child) and a panel (second child) in and out. Many screens remove a dialog at the moment it
 * closes, so the closing animation plays on a copy and no screen has to wait for it.
 */
export function AnimatedOverlay({ hiddenPanel, ...props }: AnimatedOverlayProps) {
  const ref = useRef<HTMLDivElement>(null);
  const hidden = useRef(hiddenPanel);

  useLayoutEffect(() => {
    const overlay = ref.current;
    if (!overlay || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    animate(overlay, hidden.current, false);
    return () => {
      const { copy, scrolled } = copyOf(overlay);
      queueMicrotask(() => {
        // In development React runs this once without closing the dialog.
        if (overlay.isConnected) return;
        document.body.append(copy);
        copy.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
          const position = scrolled[index]!;
          if (position.scrollTop || position.scrollLeft) Object.assign(element, position);
        });
        animate(copy, hidden.current, true);
        // A timer, because browsers pause animations in a background tab and the copy must never stay behind.
        setTimeout(() => copy.remove(), DURATION_MS);
      });
    };
  }, []);

  return <div ref={ref} {...props} />;
}
