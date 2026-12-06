"use client";

import { useEffect, useRef } from "react";
import { useToast } from "@/components/Toaster";
import { movedPast, startsHint } from "@/lib/drag-hint";

/**
 * Tells a visitor why a card won't drag, when they try (docs/adr/0092).
 *
 * `message` is the toast for this card, from `dragHint` in
 * `src/lib/drag-hint.ts`, or `null` for a card that drags. dnd-kit doesn't
 * watch a card it calls disabled, so this does its own watching: a press of
 * the main mouse or pen button, then a move past the sensor's 8 pixels,
 * shows the toast once. It shows again only on the next press. The toast
 * queue already replaces a toast with the same message, so five tries leave
 * one toast, not five.
 *
 * The pointer is followed on the window, not the card, the way dnd-kit
 * follows a real drag. A quick flick that leaves the card in one move
 * still counts.
 *
 * Returns the handler to put on the card, and `swallowClick`, which the
 * card's click handler asks first. A press that showed the hint and is let
 * go over the card still makes a click, and that click shouldn't open the
 * preview. dnd-kit swallows the click after a real drag the same way.
 */
export function useDragHint(message: string | null) {
  const toast = useToast();
  const stopWatching = useRef<(() => void) | null>(null);
  const hinted = useRef(false);

  // A card that leaves the page mid-press, say because a Restore pressed a
  // moment earlier lands while the button is held, takes its window
  // listeners with it.
  useEffect(() => () => stopWatching.current?.(), []);

  function onPointerDown(e: React.PointerEvent) {
    stopWatching.current?.();
    hinted.current = false;
    if (!message || !startsHint(e)) return;

    const shown = message;
    const start = { x: e.clientX, y: e.clientY };
    const pointerId = e.pointerId;

    function move(ev: PointerEvent) {
      if (ev.pointerId !== pointerId) return;
      if (!movedPast(start, { x: ev.clientX, y: ev.clientY })) return;
      hinted.current = true;
      toast(shown);
      // Once per press: nothing more to watch until the button comes up.
      window.removeEventListener("pointermove", move);
    }
    function end() {
      stop();
      // The click, if there is one, comes right after the button is let go.
      // Waiting a tick before forgetting the hint lets swallowClick see it,
      // and a press let go somewhere else, which makes no click on the
      // card, can't leave the next real click swallowed.
      if (hinted.current) setTimeout(() => (hinted.current = false));
    }
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stopWatching.current = null;
    }

    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stopWatching.current = stop;
  }

  return {
    onPointerDown: message ? onPointerDown : undefined,
    swallowClick: () => hinted.current,
  };
}
