import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  ANNOTATION_TYPES,
  type AnnotationType,
  type InkStrokeView,
  MAX_INK_POINTS,
} from "@verbatim/contract";
import { addStroke, removeStroke } from "../data/ink";
import { errorMessage } from "../lib/api";
import { NOTE_TYPES } from "../lib/labels";
import { ErrorText } from "../ui";
import { anchored, type Drawn, nearestWord, outline, place, type Point } from "./inkGeometry";

type Mode = "off" | "draw" | "erase";

/** Marks a stroke the server has not saved yet. */
const DRAFT = "draft-";

/**
 * Freehand marks over the transcript. Each mark is stored against the word
 * nearest its centre, in that word's line heights, so it follows the word when
 * the text reflows on another screen.
 */
export function Ink(props: {
  lessonId: string;
  ink: InkStrokeView[];
  editable: boolean;
  reload: () => void;
  /** Shares the row of the Draw button until drawing starts. */
  aside?: JSX.Element;
  children: JSX.Element;
}) {
  const [mode, setMode] = createSignal<Mode>("off");
  const [type, setType] = createSignal<AnnotationType>("pronunciation");
  const [strokes, setStrokes] = createSignal<InkStrokeView[]>(() => props.ink);
  const [surface, setSurface] = createSignal<HTMLDivElement>();
  const [layout, setLayout] = createSignal(0);
  const [drawn, setDrawn] = createSignal<Drawn[]>([]);
  const [draft, setDraft] = createSignal<Point[]>([]);
  const [unit, setUnit] = createSignal(24);
  const [error, setError] = createSignal<string | null>(null);
  const own = createMemo(() => strokes().filter((stroke) => stroke.isOwn && !stroke.id.startsWith(DRAFT)));
  const editable = () => props.editable;

  createEffect(surface, (node) => {
    if (!node) return;
    const observer = new ResizeObserver(() => setLayout((count) => count + 1));
    observer.observe(node);
    return () => observer.disconnect();
  });

  // Word boxes move with every reflow, so marks are placed again after each poll and resize.
  createEffect(
    () => ({ node: surface(), list: strokes(), tick: layout() }),
    ({ node, list }) => {
      if (node) setDrawn(list.flatMap((stroke) => place(node, stroke)));
    },
  );

  const draftPath = createMemo(() => outline(draft(), unit(), false));

  const down = (event: PointerEvent & { currentTarget: SVGSVGElement }) => {
    const node = surface();
    if (mode() !== "draw" || !node || !event.isPrimary || event.button !== 0) return;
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
    if (node && points.length > 0) void save(node, points);
  };

  async function save(node: HTMLElement, points: Point[]) {
    const input = anchored(node, points, type());
    if (!input) return;
    const temporary: InkStrokeView = { ...input, id: `${DRAFT}${crypto.randomUUID()}`, isOwn: true };
    setStrokes((list) => [...list, temporary]);
    try {
      const saved = await addStroke(props.lessonId, input);
      setStrokes((list) => list.map((stroke) => (stroke.id === temporary.id ? saved : stroke)));
      setError(null);
      props.reload();
    } catch (cause) {
      setStrokes((list) => list.filter((stroke) => stroke.id !== temporary.id));
      setError(errorMessage(cause));
    }
  }

  async function erase(id: string) {
    const stroke = own().find((item) => item.id === id);
    if (!stroke) return;
    setStrokes((list) => list.filter((item) => item.id !== id));
    try {
      await removeStroke(id);
      setError(null);
      props.reload();
    } catch (cause) {
      setStrokes((list) => [...list, stroke]);
      setError(errorMessage(cause));
    }
  }

  return (
    <div class="stack-sm">
      <Show
        when={mode() !== "off"}
        fallback={
          <div class="row align-start">
            <div class="grow stack-sm">{props.aside}</div>
            <Show when={editable()}>
              <button type="button" class="chip" onClick={() => setMode("draw")}>
                Draw
              </button>
            </Show>
          </div>
        }
      >
        <div class="ink-tools row wrap" role="toolbar" aria-label="Draw on the transcript">
          <button type="button" class="button small" onClick={() => setMode("off")}>
            Done
          </button>
          <button
            type="button"
            class="chip"
            disabled={own().length === 0 && mode() !== "erase"}
            aria-pressed={mode() === "erase" ? "true" : "false"}
            onClick={() => setMode((current) => (current === "erase" ? "draw" : "erase"))}
          >
            Erase
          </button>
          <button
            type="button"
            class="chip"
            disabled={own().length === 0}
            onClick={() => {
              const last = own().at(-1);
              if (last) void erase(last.id);
            }}
          >
            Undo
          </button>
          <div class="row wrap" role="radiogroup" aria-label="Ink colour">
            <For each={ANNOTATION_TYPES}>
              {(option) => (
                <button
                  type="button"
                  role="radio"
                  class="chip"
                  data-tone={NOTE_TYPES[option].tone}
                  aria-checked={mode() === "draw" && type() === option ? "true" : "false"}
                  title={NOTE_TYPES[option].hint}
                  onClick={() => {
                    setType(option);
                    setMode("draw");
                  }}
                >
                  {NOTE_TYPES[option].label}
                </button>
              )}
            </For>
          </div>
        </div>
      </Show>
      <ErrorText>{error()}</ErrorText>
      <div class="ink-surface" ref={setSurface} data-ink={mode()}>
        {props.children}
        <svg
          class="ink"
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
                  if (mode() === "erase") void erase(item().id);
                }}
              />
            )}
          </For>
          <Show when={draftPath()}>{(d) => <path d={d()} data-tone={NOTE_TYPES[type()].tone} />}</Show>
        </svg>
      </div>
    </div>
  );
}

/** A pointer position in surface pixels. Only a pen reports real pressure. */
function pointAt(node: HTMLElement, event: PointerEvent, sample: PointerEvent): Point {
  const origin = node.getBoundingClientRect();
  const pressure = event.pointerType === "pen" ? sample.pressure : 0.5;
  return [sample.clientX - origin.left, sample.clientY - origin.top, pressure];
}
