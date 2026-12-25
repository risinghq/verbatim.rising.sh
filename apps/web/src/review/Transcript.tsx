import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { Language, LineView } from "../shared/lesson";
import type { Review } from "../shared/review";
import { formatClock } from "../lib/format";
import { isUnderway, NOTE_TYPES } from "../lib/labels";
import type { Player } from "../lib/player";
import type { Picked } from "../lib/textRange";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Empty";
import { Ink } from "../marks/Ink";
import type { Span } from "./InterviewPanel";
import { type Composer, type Highlight, LineText, NoteComposer, noteHighlights } from "../marks/Notes";
import { Selectable } from "../marks/Selectable";
import styles from "./Transcript.module.css";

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
  const label = (picked: Picked) => {
    if (props.review.lesson.readOnly) return null;
    if (picked.kind === "words") return "Note these words";
    return props.isTutor ? "Tag these lines as an answer" : null;
  };
  const pick = (picked: Picked) => {
    if (picked.kind === "words") props.onCompose({ lineId: picked.lineId, range: picked.range });
    else props.onSpan({ startLineId: picked.startLineId, endLineId: picked.endLineId });
  };

  // The language is named where the talk changes to it, so a run of English stands out.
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
    <Show
      when={props.review.lines.length > 0}
      fallback={
        <Empty
          title={isUnderway(props.review.lesson.status) ? "No lines yet" : "This lesson has no transcript"}
        />
      }
    >
      <Ink
        lessonId={props.review.lesson.id}
        ink={props.review.ink}
        editable={!props.review.lesson.readOnly}
        reload={props.reload}
        aside={
          <>
            <Show when={!props.review.lesson.readOnly && props.review.annotations.length === 0}>
              <p class="muted">
                Select words to note them{props.isTutor && ", or select across lines to tag an answer"}.
              </p>
            </Show>
            <Shortcuts {...props} />
          </>
        }
      >
        <Selectable label={label} onPick={pick}>
          <div class={styles.lines}>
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
        </Selectable>
      </Ink>
    </Show>
  );
}

/** The keys, folded. A touch screen has none, so the styles hide them there. */
function Shortcuts(props: TranscriptProps) {
  return (
    <details class={["muted", styles.hints]}>
      <summary>Shortcuts</summary>
      <p class={styles.keys}>
        <kbd>j</kbd> <kbd>k</kbd> move
        <Show when={props.review.audio !== null}>
          {" "}
          · <kbd>space</kbd> play one line · <kbd>p</kbd> play on
        </Show>
        <Show when={!props.review.lesson.readOnly}>
          {" "}
          · <kbd>n</kbd> note the line
        </Show>
      </p>
    </details>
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
  const answer = createMemo(() =>
    props.review.segments.find(
      (segment) => segment.startOrder <= props.line.order && props.line.order <= segment.endOrder,
    ),
  );
  const startsAnswer = () => answer()?.startOrder === props.line.order;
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
    <div class={styles.entry} data-answer={answer() ? (startsAnswer() ? "start" : "on") : undefined}>
      <div
        class={styles.line}
        ref={setRow}
        data-current={isCurrent() ? "true" : undefined}
        data-playing={isPlaying() ? "true" : undefined}
      >
        <button
          type="button"
          class={styles.time}
          disabled={!playable()}
          title={playable() ? "Play from here" : "No audio for this line"}
          onClick={() => props.onPlay(props.index)}
        >
          {formatClock(props.line.startMs)}
        </button>
        <Show when={startsSpeaker() || props.switchesTo || startsAnswer()}>
          <p class={styles.speaker}>
            <span>
              {speakerOf(props.line) ?? "Speaker"}
              <Show when={props.switchesTo}>{(language) => ` · ${LANGUAGE_NAMES[language()]}`}</Show>
            </span>
            <Show when={startsAnswer()}>
              <Badge tone="purple" title={answer()?.question?.prompt}>
                Answer
              </Badge>
            </Show>
          </p>
        </Show>
        <LineText line={props.line} highlights={highlightsOf(props.review, props.line.id)} />
        <span class={styles.tools}>
          <For each={lineNotes()} keyed={(note) => note.id}>
            {(note) => (
              <Badge tone={NOTE_TYPES[note().type].tone} title={note().note || undefined}>
                {NOTE_TYPES[note().type].label}
              </Badge>
            )}
          </For>
          <Show when={!props.review.lesson.readOnly}>
            <Button
              variant="quiet"
              size="small"
              class={styles.compose}
              onClick={() => props.onCompose({ lineId: props.line.id, range: null })}
            >
              Note
            </Button>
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
