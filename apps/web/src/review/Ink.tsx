import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { getStroke } from "perfect-freehand";
import {
  ANNOTATION_TYPES,
  type AnnotationType,
  type InkPoint,
  type InkStrokeView,
  MAX_INK_POINTS,
} from "@verbatim/contract";
import { addStroke, removeStroke } from "../data/ink";
import { errorMessage } from "../lib/api";
import { NOTE_TYPES, type Tone } from "../lib/labels";
import { charRange, type TextRange, wordRanges } from "../lib/textRange";
import { ErrorText } from "../ui";

type Mode = "off" | "draw" | "erase";
type Point = [x: number, y: number, pressure: number];
type Anchor = { lineId: string; range: TextRange; rect: DOMRect };
type Drawn = { id: string; own: boolean; tone: Tone; d: string };

/** Pen width, in line heights, so a mark keeps its weight at any text size. */
const PEN = 0.2;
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

/** The stroke to save: anchored to the word nearest its centre, in that word's line heights. */
function anchored(node: HTMLElement, points: Point[], type: AnnotationType) {
  const origin = node.getBoundingClientRect();
  const centreX = points.reduce((sum, [x]) => sum + x, 0) / points.length + origin.left;
  const centreY = points.reduce((sum, [, y]) => sum + y, 0) / points.length + origin.top;
  const anchor = nearestWord(node, centreX, centreY);
  if (!anchor) return null;
  const left = anchor.rect.left - origin.left;
  const top = anchor.rect.top - origin.top;
  const size = anchor.rect.height;
  return {
    lineId: anchor.lineId,
    charStart: anchor.range.start,
    charEnd: anchor.range.end,
    type,
    points: points.map(([x, y, pressure]): InkPoint => [(x - left) / size, (y - top) / size, pressure]),
  };
}

/** A saved stroke in surface pixels, or nothing when its word is not on screen. */
function place(node: HTMLElement, stroke: InkStrokeView): Drawn[] {
  const line = node.querySelector<HTMLElement>(`p.line-text[data-line="${CSS.escape(stroke.lineId)}"]`);
  const rect =
    line && charRange(line, { start: stroke.charStart, end: stroke.charEnd })?.getBoundingClientRect();
  if (!rect || rect.height === 0) return [];
  const origin = node.getBoundingClientRect();
  const left = rect.left - origin.left;
  const top = rect.top - origin.top;
  const points = stroke.points.map(([x, y, pressure]): Point => [
    left + x * rect.height,
    top + y * rect.height,
    pressure,
  ]);
  return [
    {
      id: stroke.id,
      own: stroke.isOwn,
      tone: NOTE_TYPES[stroke.type].tone,
      d: outline(points, rect.height, true),
    },
  ];
}

function nearestWord(node: HTMLElement, x: number, y: number): Anchor | null {
  let best: Anchor | null = null;
  let bestDistance = Infinity;
  for (const line of node.querySelectorAll<HTMLElement>("p.line-text[data-line]")) {
    const lineId = line.dataset.line;
    // A word is never nearer than the line that holds it.
    if (!lineId || distance(line.getBoundingClientRect(), x, y) >= bestDistance) continue;
    for (const range of wordRanges(line.textContent ?? "")) {
      const rect = charRange(line, range)?.getBoundingClientRect();
      if (!rect) continue;
      const away = distance(rect, x, y);
      if (away < bestDistance) {
        bestDistance = away;
        best = { lineId, range, rect };
      }
    }
  }
  return best;
}

const distance = (rect: DOMRect, x: number, y: number) =>
  Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom));

function outline(points: Point[], lineHeight: number, last: boolean): string {
  if (points.length === 0) return "";
  const shape = getStroke(points, {
    size: PEN * lineHeight,
    thinning: 0.5,
    smoothing: 0.5,
    streamline: 0.5,
    simulatePressure: false,
    last,
  });
  return svgPath(shape);
}

const average = (a: number, b: number) => (a + b) / 2;

/** The outline as SVG path data, with quadratic curves through the midpoints (perfect-freehand's helper). */
function svgPath(shape: number[][]): string {
  const at = (index: number) => shape[index] ?? [0, 0];
  if (shape.length < 4) return "";
  const [a, b, c] = [at(0), at(1), at(2)];
  let d = `M${fixed(a[0])},${fixed(a[1])} Q${fixed(b[0])},${fixed(b[1])} ${fixed(average(b[0] ?? 0, c[0] ?? 0))},${fixed(average(b[1] ?? 0, c[1] ?? 0))} T`;
  for (let index = 2; index < shape.length - 1; index++) {
    const [from, to] = [at(index), at(index + 1)];
    d += `${fixed(average(from[0] ?? 0, to[0] ?? 0))},${fixed(average(from[1] ?? 0, to[1] ?? 0))} `;
  }
  return `${d}Z`;
}

const fixed = (value: number | undefined) => (value ?? 0).toFixed(2);
