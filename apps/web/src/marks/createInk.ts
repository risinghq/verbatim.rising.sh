import { createMemo, createSignal } from "solid-js";
import type { InkStrokeView } from "../shared/ink";
import type { AnnotationType } from "../shared/notes";
import { addStroke, removeStroke } from "../data/ink";
import { errorMessage } from "../lib/api";

type Mode = "off" | "draw" | "erase";

/** Marks a stroke the server has not saved yet. */
const DRAFT = "draft-";

export type InkState = ReturnType<typeof createInk>;

/** The strokes of a transcript and the tool in hand, shared by the surface and its tools. */
export function createInk(source: {
  lessonId: () => string;
  ink: () => InkStrokeView[];
  reload: () => void;
}) {
  const [mode, setMode] = createSignal<Mode>("off");
  const [type, setType] = createSignal<AnnotationType>("pronunciation");
  const [strokes, setStrokes] = createSignal<InkStrokeView[]>(() => source.ink());
  const [error, setError] = createSignal<string | null>(null);
  const own = createMemo(() => strokes().filter((stroke) => stroke.isOwn && !stroke.id.startsWith(DRAFT)));

  async function add(input: Omit<InkStrokeView, "id" | "isOwn">) {
    const temporary: InkStrokeView = { ...input, id: `${DRAFT}${crypto.randomUUID()}`, isOwn: true };
    setStrokes((list) => [...list, temporary]);

    try {
      const saved = await addStroke(source.lessonId(), input);
      setStrokes((list) => list.map((stroke) => (stroke.id === temporary.id ? saved : stroke)));
      setError(null);
      source.reload();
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
      source.reload();
    } catch (cause) {
      setStrokes((list) => [...list, stroke]);
      setError(errorMessage(cause));
    }
  }

  return {
    mode,
    type,
    strokes,
    error,
    hasOwn: () => own().length > 0,
    add,
    erase,
    undo: () => {
      const last = own().at(-1);
      if (last) void erase(last.id);
    },
    start: () => setMode("draw"),
    stop: () => setMode("off"),
    toggleErase: () => setMode((current) => (current === "erase" ? "draw" : "erase")),
    pick: (next: AnnotationType) => {
      setType(next);
      setMode("draw");
    },
  };
}
