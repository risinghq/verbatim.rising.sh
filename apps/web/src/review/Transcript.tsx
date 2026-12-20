import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import {
  ANNOTATION_TYPES,
  type AnnotationType,
  type Language,
  type LineView,
  type Review,
} from "@verbatim/contract";
import { addNote } from "../data/study";
import { createTask } from "../lib/data";
import { formatClock } from "../lib/format";
import { NOTE_TYPES, type Tone } from "../lib/labels";
import type { Player } from "../lib/player";
import { selectedLineIds, selectionWithin, splitByRanges, trimRange, type TextRange } from "../lib/textRange";
import { Badge, ErrorText } from "../ui";
import { CorrectionField, notedText, proposedWording } from "./Correction";
import { Ink } from "./Ink";
import type { Span } from "./InterviewPanel";
import { SyllablesField } from "./Syllables";

/** The line a note is being written for, and the words it covers; null covers the whole line. */
export type Composer = {
  lineId: string;
  range: TextRange | null;
  /** Opens the composer with this type and wording proposed, as the reading tab does for a sentence. */
  type?: AnnotationType;
  correction?: string;
};

type Highlight = TextRange & { tone: Tone | "suggested" };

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
  const switches = createMemo(() => {
    const tagged = new Map<string, Language>();
    let spoken: Language | null = null;
    for (const line of props.review.lines) {
      if (line.language === null || line.language === spoken) continue;
      tagged.set(line.id, line.language);
      spoken = line.language;
    }
    return tagged;
  });

  return (
    <Show when={props.review.lines.length > 0} fallback={<p class="muted">No lines yet.</p>}>
      <Ink review={props.review} reload={props.reload}>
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
        <LineText review={props.review} line={props.line} />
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

function highlightsOf(review: Review, lineId: string): Highlight[] {
  const notes = review.annotations
    .filter((note) => note.lineId === lineId && note.charStart !== null && note.charEnd !== null)
    .map((note) => ({
      start: note.charStart ?? 0,
      end: note.charEnd ?? 0,
      tone: NOTE_TYPES[note.type].tone,
    }));
  const suggestions = (review.analysis?.suggestions ?? [])
    .filter((item) => item.lineId === lineId && item.charStart !== null && item.charEnd !== null)
    .map((item) => ({ start: item.charStart ?? 0, end: item.charEnd ?? 0, tone: "suggested" as const }));
  return [...notes, ...suggestions];
}

type Piece = { text: string; tone: Highlight["tone"] | null };

const samePieces = (a: Piece[], b: Piece[]) =>
  a.length === b.length &&
  a.every((piece, index) => piece.text === b[index]?.text && piece.tone === b[index]?.tone);

function LineText(props: { review: Review; line: LineView }) {
  // A poll that changes nothing here must not replace the text nodes: that would drop a selection.
  const pieces = createMemo(
    () =>
      splitByRanges(props.line.text, highlightsOf(props.review, props.line.id)).map((piece): Piece => {
        // A note covers a suggestion on the same words.
        const top = piece.covering.find((item) => item.tone !== "suggested") ?? piece.covering[0];
        return { text: piece.text, tone: top?.tone ?? null };
      }),
    { equals: samePieces },
  );
  return (
    <p class="line-text" data-line={props.line.id}>
      <For each={pieces()} keyed={false}>
        {(piece) => (
          <>
            {piece().tone === null ? (
              piece().text
            ) : piece().tone === "suggested" ? (
              <mark class="suggested">{piece().text}</mark>
            ) : (
              <mark data-tone={piece().tone ?? undefined}>{piece().text}</mark>
            )}
          </>
        )}
      </For>
    </p>
  );
}

function NoteComposer(props: {
  lessonId: string;
  line: LineView;
  composer: Composer;
  onClose: () => void;
  reload: () => void;
}) {
  const noted = createMemo(() => notedText(props.line, props.composer.range));
  const [type, setType] = createSignal<AnnotationType>(() => props.composer.type ?? "pronunciation");
  const [note, setNote] = createSignal("");
  const [wording, setWording] = createSignal(() => props.composer.correction ?? noted());
  const [syllables, setSyllables] = createSignal("");
  const saving = createTask();
  let noteField!: HTMLTextAreaElement;
  // A focused field on a phone opens the keyboard over the line being noted.
  onSettled(() => {
    if (matchMedia("(pointer: fine)").matches) noteField.focus();
  });

  const save = () => {
    const { range } = props.composer;
    const input = {
      lineId: props.line.id,
      type: type(),
      note: note().trim(),
      correction: proposedWording(wording(), noted()),
      syllables: type() === "pronunciation" ? syllables() : null,
      ...(range ? { charStart: range.start, charEnd: range.end } : {}),
    };
    void saving.run(
      () => addNote(props.lessonId, input),
      () => {
        props.reload();
        props.onClose();
      },
    );
  };

  return (
    <form
      class="composer stack-sm"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <p class="muted">{props.composer.range ? `Noting “${noted()}”` : "Noting the whole line"}</p>
      <div class="row wrap" role="radiogroup" aria-label="Note type">
        <For each={ANNOTATION_TYPES}>
          {(option) => (
            <button
              type="button"
              role="radio"
              class="chip"
              data-tone={NOTE_TYPES[option].tone}
              aria-checked={type() === option ? "true" : "false"}
              title={NOTE_TYPES[option].hint}
              onClick={() => setType(option)}
            >
              {NOTE_TYPES[option].label}
            </button>
          )}
        </For>
      </div>
      <textarea
        ref={noteField}
        class="input"
        rows={2}
        placeholder="What to work on (optional)"
        value={note()}
        onInput={(event) => setNote(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") props.onClose();
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
        }}
      />
      <Show when={type() === "pronunciation"}>
        <SyllablesField value={syllables()} tone={NOTE_TYPES.pronunciation.tone} onInput={setSyllables} />
      </Show>
      <CorrectionField noted={noted()} value={wording()} onInput={setWording} />
      <ErrorText>{saving.error()}</ErrorText>
      <div class="row">
        <button type="submit" class="button primary" disabled={saving.busy()}>
          Save note
        </button>
        <button type="button" class="button quiet" onClick={() => props.onClose()}>
          Cancel
        </button>
      </div>
    </form>
  );
}
