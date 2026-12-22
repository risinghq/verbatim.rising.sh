import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { Language, LineView, Review } from "@verbatim/contract";
import { formatClock } from "../lib/format";
import { NOTE_TYPES } from "../lib/labels";
import type { Player } from "../lib/player";
import { selectedLineIds, selectionWithin, trimRange } from "../lib/textRange";
import { Badge } from "../ui";
import { Ink } from "./Ink";
import type { Span } from "./InterviewPanel";
import { type Composer, type Highlight, LineText, NoteComposer, noteHighlights } from "./Notes";

type TranscriptProps = {
  review: Review;
  player: Player;
  current: number;
  isTutor: boolean;
  composer: Composer | null;
  onPlay: (index: number) => void;
  onCompose: (composer: Composer | null) => void;
  onSpan: (span: Span) => void;
  reload: () => void;
};

const speakerOf = (line: LineView | undefined) => line?.speakerName ?? line?.speakerLabel;

export function Transcript(props: TranscriptProps) {
  const select = (event: MouseEvent & { currentTarget: HTMLDivElement }) => {
    if (props.review.lesson.readOnly) return;
    const container = event.currentTarget;
    const ids = selectedLineIds(container);
    const first = ids[0];
    const last = ids.at(-1);
    if (ids.length === 1 && first) {
      const element = container.querySelector<HTMLElement>(`[data-line="${CSS.escape(first)}"]`);
      const line = props.review.lines.find((item) => item.id === first);
      const range = element ? selectionWithin(element) : null;
      if (!line || !range) return;
      props.onCompose({ lineId: first, range: trimRange(line.text, range) });
      window.getSelection()?.removeAllRanges();
    } else if (ids.length > 1 && first && last && props.isTutor) {
      props.onSpan({ startLineId: first, endLineId: last });
      window.getSelection()?.removeAllRanges();
    }
  };

  // A line is tagged where the talk changes language, so a run of English stands out.
  // A lesson in one language has no change to show.
  const switches = createMemo(() => {
    const tagged = new Map<string, Language>();
    let spoken: Language | null = null;
    for (const line of props.review.lines) {
      if (line.language === null || line.language === spoken) continue;
      tagged.set(line.id, line.language);
      spoken = line.language;
    }
    if (tagged.size === 1) tagged.clear();
    return tagged;
  });

  return (
    <Show when={props.review.lines.length > 0} fallback={<p class="muted">No lines yet.</p>}>
      <Ink
        lessonId={props.review.lesson.id}
        ink={props.review.ink}
        editable={!props.review.lesson.readOnly}
        reload={props.reload}
      >
        <div class="transcript" onMouseUp={select}>
          <For each={props.review.lines} keyed={(line) => line.id}>
            {(line, index) => (
              <TranscriptLine
                {...props}
                line={line()}
                index={index()}
                switchesTo={switches().get(line().id) ?? null}
              />
            )}
          </For>
        </div>
      </Ink>
    </Show>
  );
}

const sameComposer = (a: Composer | null, b: Composer | null) =>
  a?.lineId === b?.lineId &&
  a?.range?.start === b?.range?.start &&
  a?.range?.end === b?.range?.end &&
  a?.correction === b?.correction;

const LANGUAGE_NAMES: Record<Language, string> = { en: "English", es: "Spanish" };

function TranscriptLine(
  props: TranscriptProps & { line: LineView; index: number; switchesTo: Language | null },
) {
  const [row, setRow] = createSignal<HTMLElement>();
  const isCurrent = () => props.index === props.current;
  const previous = () => props.review.lines[props.index - 1];
  const startsSpeaker = () => props.index === 0 || speakerOf(previous()) !== speakerOf(props.line);
  const playable = () => props.player.status() === "ready" && props.player.available(props.line);
  const isPlaying = () => props.player.playing() && props.player.activeKey() === props.line.id;
  const isAnswer = () =>
    props.review.segments.some(
      (segment) => segment.startOrder <= props.line.order && props.line.order <= segment.endOrder,
    );
  const lineNotes = createMemo(() =>
    props.review.annotations.filter((note) => note.lineId === props.line.id && note.charStart === null),
  );
  // Pressing Note again on the same words keeps what was typed.
  const composer = createMemo(() => (props.composer?.lineId === props.line.id ? props.composer : null), {
    equals: sameComposer,
  });

  // The keys move the current line, so it has to stay on screen.
  createEffect(
    () => (isCurrent() ? row() : undefined),
    // Chrome returns a promise here, and Solid throws when an effect returns anything but a cleanup.
    (element) => void element?.scrollIntoView({ block: "nearest" }),
  );

  return (
    <div>
      <Show when={startsSpeaker()}>
        <p class="speaker">{speakerOf(props.line) ?? "Speaker"}</p>
      </Show>
      <div
        class="line"
        ref={setRow}
        data-current={isCurrent() ? "true" : undefined}
        data-playing={isPlaying() ? "true" : undefined}
        data-answer={isAnswer() ? "true" : undefined}
      >
        <button
          type="button"
          class="line-time"
          disabled={!playable()}
          title={playable() ? "Play this line" : "No audio for this line"}
          onClick={() => props.onPlay(props.index)}
        >
          {formatClock(props.line.startMs)}
        </button>
        <LineText line={props.line} highlights={highlightsOf(props.review, props.line.id)} />
        <span class="line-tools">
          <Show when={props.switchesTo}>
            {(language) => (
              <span class="badge line-language" title={`Switches to ${LANGUAGE_NAMES[language()]}`}>
                {language().toUpperCase()}
              </span>
            )}
          </Show>
          <For each={lineNotes()} keyed={(note) => note.id}>
            {(note) => (
              <Badge tone={NOTE_TYPES[note().type].tone} title={note().note || undefined}>
                {NOTE_TYPES[note().type].label}
              </Badge>
            )}
          </For>
          <Show when={!props.review.lesson.readOnly}>
            <button
              type="button"
              class="button quiet small"
              onClick={() => props.onCompose({ lineId: props.line.id, range: null })}
            >
              Note
            </button>
          </Show>
        </span>
      </div>
      <Show when={composer()} keyed>
        {(open) => (
          <NoteComposer
            lessonId={props.review.lesson.id}
            line={props.line}
            composer={open}
            onClose={() => props.onCompose(null)}
            reload={props.reload}
          />
        )}
      </Show>
    </div>
  );
}

/** Notes on the line's words, with the analysis's suggestions under them. */
function highlightsOf(review: Review, lineId: string): Highlight[] {
  const suggestions = (review.analysis?.suggestions ?? [])
    .filter((item) => item.lineId === lineId && item.charStart !== null && item.charEnd !== null)
    .map((item) => ({ start: item.charStart ?? 0, end: item.charEnd ?? 0, tone: "suggested" as const }));
  return [...noteHighlights(review.annotations, lineId), ...suggestions];
}
