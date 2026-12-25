import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { MAX_INK_POINTS } from "../shared/ink";
import { NOTE_TYPES } from "../lib/labels";
import type { InkState } from "./createInk";
import { anchored, type Drawn, nearestWord, outline, place, type Point } from "./inkGeometry";
import styles from "./Ink.module.css";

/**
 * Freehand marks over the transcript. Each mark is stored against the word
 * nearest its centre, in that word's line heights, so it follows the word when
 * the text reflows on another screen.
 */
export function Ink(props: { ink: InkState; children: JSX.Element }) {
  const [surface, setSurface] = createSignal<HTMLDivElement>();
  const [layout, setLayout] = createSignal(0);
  const [drawn, setDrawn] = createSignal<Drawn[]>([]);
  const [draft, setDraft] = createSignal<Point[]>([]);
  const [unit, setUnit] = createSignal(24);

  createEffect(surface, (node) => {
    if (!node) return;
    const observer = new ResizeObserver(() => setLayout((count) => count + 1));
    observer.observe(node);
    return () => observer.disconnect();
  });

  // Word boxes move with every reflow, so marks are placed again after each poll and resize.
  createEffect(
    () => ({ node: surface(), list: props.ink.strokes(), tick: layout() }),
    ({ node, list }) => {
      if (node) setDrawn(list.flatMap((stroke) => place(node, stroke)));
    },
  );

  const draftPath = createMemo(() => outline(draft(), unit(), false));

  const down = (event: PointerEvent & { currentTarget: SVGSVGElement }) => {
    const node = surface();
    if (props.ink.mode() !== "draw" || !node || !event.isPrimary || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setUnit(nearestWord(node, event.clientX, event.clientY)?.rect.height ?? unit());
    setDraft([pointAt(node, event, event)]);
  };

  const move = (event: PointerEvent) => {
    const node = surface();
    if (!node || draft().length === 0) return;
    const events = event.getCoalescedEvents?.() ?? [event];
    const added = (events.length > 0 ? events : [event]).map((item) => pointAt(node, event, item));
    setDraft((points) => [...points, ...added].slice(0, MAX_INK_POINTS));
  };

  const up = () => {
    const points = draft();
    setDraft([]);
    const node = surface();
    if (!node || points.length === 0) return;
    const stroke = anchored(node, points, props.ink.type());
    if (stroke) void props.ink.add(stroke);
  };

  return (
    <div class={styles.surface} ref={setSurface} data-ink={props.ink.mode()}>
      {props.children}
      <svg
        class={styles.ink}
        aria-hidden="true"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => setDraft([])}
      >
        <For each={drawn()} keyed={(item) => item.id}>
          {(item) => (
            <path
              d={item().d}
              data-tone={item().tone}
              data-own={item().own ? "" : undefined}
              onClick={() => {
                if (props.ink.mode() === "erase") void props.ink.erase(item().id);
              }}
            />
          )}
        </For>
        <Show when={draftPath()}>
          {(d) => <path d={d()} data-tone={NOTE_TYPES[props.ink.type()].tone} />}
        </Show>
      </svg>
    </div>
  );
}

/** A pointer position in surface pixels. Only a pen reports real pressure. */
function pointAt(node: HTMLElement, event: PointerEvent, sample: PointerEvent): Point {
  const origin = node.getBoundingClientRect();
  const pressure = event.pointerType === "pen" ? sample.pressure : 0.5;
  return [sample.clientX - origin.left, sample.clientY - origin.top, pressure];
}
