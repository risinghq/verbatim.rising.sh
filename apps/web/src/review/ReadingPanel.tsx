import { createMemo, createSignal, Errored, For, Loading, Show } from "solid-js";
import type { AgendaItemView } from "../shared/agenda";
import type { HeardWord } from "../shared/analysis";
import type { Review } from "../shared/review";
import { heardWords } from "../lib/api";
import { createRead } from "../lib/data";
import type { Player } from "../lib/player";
import {
  readPassage,
  readPassageFromAudio,
  type ReadSentence,
  type ReadWord,
  type SpokenLine,
} from "../lib/reading";
import { Button } from "../ui/Button";
import { Empty } from "../ui/Empty";
import type { Composer } from "../marks/Notes";
import styles from "./ReadingPanel.module.css";

type PanelProps = {
  review: Review;
  player: Player;
  onNote: (composer: Composer) => void;
  onJump: (lineId: string) => void;
};

type Source = "transcript" | "recording";

/**
 * Each reading on the agenda, lined up with what was heard while the student read it: the
 * recording's WhisperX words once an analysis has run, the transcript lines until then.
 */
export function ReadingPanel(props: PanelProps) {
  return (
    <Show when={props.review.heardWordsUrl} keyed fallback={<Readings {...props} heard={null} />}>
      {(url) => <HeardReadings {...props} url={url} />}
    </Show>
  );
}

/** Shows the transcript marks while the words load, and keeps them if the words fail to load. */
function HeardReadings(props: PanelProps & { url: string }) {
  const words = createRead(() => heardWords(props.url));
  return (
    <Errored fallback={<Readings {...props} heard={null} />}>
      <Loading fallback={<Readings {...props} heard={null} />}>
        <Readings {...props} heard={words()} />
      </Loading>
    </Errored>
  );
}

function Readings(props: PanelProps & { heard: readonly HeardWord[] | null }) {
  const readings = createMemo(() =>
    props.review.agenda.filter((item) => item.kind === "reading" && item.body),
  );
  const spoken = createMemo(() => {
    const { lesson, lines } = props.review;
    const student = lines.filter((line) => line.speakerId === lesson.studentId);
    return student.length > 0 ? student : lines;
  });

  return (
    <Show
      when={readings().length > 0}
      fallback={
        <Empty title="No reading">
          <p class="muted">Add a reading on the Plan tab to see how the student read it.</p>
        </Empty>
      }
    >
      <div class="stack">
        <MarksHelp heard={props.heard !== null} canMarkFromAudio={props.review.analysis !== null} />
        <For each={readings()} keyed={(item) => item.id}>
          {(item) => (
            <PassageReview
              item={item()}
              spoken={spoken()}
              heard={props.heard}
              player={props.player}
              onNote={props.onNote}
              onJump={props.onJump}
            />
          )}
        </For>
      </div>
    </Show>
  );
}

/** The legend and its caution, folded: a reader needs them once. */
function MarksHelp(props: { heard: boolean; canMarkFromAudio: boolean }) {
  return (
    <details>
      <summary class="muted">What the marks mean</summary>
      <div class="stack-sm">
        <p>
          <span class={styles.misheard}>Misheard</span>: another word was heard.{" "}
          <span class={styles.missed}>Missed</span>: nothing was heard.
          <Show when={props.heard}>
            {" "}
            <span class={styles.unclear}>Unclear</span>: said as written, but it did not come through clearly.
          </Show>
        </p>
        <p class="muted">
          <Show
            when={props.heard}
            fallback={
              <>
                The marks compare the passage with the transcript, which can be wrong, so listen before you
                note a word.
                {props.canMarkFromAudio &&
                  " Find likely slips on the Notes tab to mark it from the recording."}
              </>
            }
          >
            The marks come from the recording and can be wrong, so listen before you note a word.
          </Show>
        </p>
      </div>
    </details>
  );
}

function PassageReview(props: {
  item: AgendaItemView;
  spoken: readonly SpokenLine[];
  heard: readonly HeardWord[] | null;
  player: Player;
  onNote: (composer: Composer) => void;
  onJump: (lineId: string) => void;
}) {
  const body = () => props.item.body ?? "";
  const reading = createMemo(() =>
    props.heard === null
      ? readPassage(body(), props.spoken)
      : readPassageFromAudio(body(), props.heard, props.spoken),
  );
  const source = (): Source => (props.heard === null ? "transcript" : "recording");
  const [chosen, setChosen] = createSignal<number | null>(null);

  return (
    <section class={["stack-sm", styles.passage]} aria-label={props.item.text}>
      <strong>{props.item.text}</strong>
      <Show
        when={reading().found}
        fallback={
          <>
            <p class="muted">
              {source() === "transcript" ? "The transcript does not hold" : "The recording does not hold"}{" "}
              this passage, so it was likely not read in this lesson.
            </p>
            <p class={styles.body}>{props.item.body}</p>
          </>
        }
      >
        <p class="muted">
          {reading().heard} of {reading().total} words heard as written. Choose a sentence to hear it or note
          it.
        </p>
        <ol class={styles.sentences}>
          <For each={reading().sentences} keyed={false}>
            {(sentence, index) => (
              <SentenceRow
                clipKey={`reading:${props.item.id}:${index}`}
                sentence={sentence()}
                source={source()}
                chosen={chosen() === index}
                onChoose={() => setChosen((current) => (current === index ? null : index))}
                player={props.player}
                onNote={props.onNote}
                onJump={props.onJump}
              />
            )}
          </For>
        </ol>
      </Show>
    </section>
  );
}

/** Reads as the passage. Only the chosen sentence shows what can be done with it. */
function SentenceRow(props: {
  clipKey: string;
  sentence: ReadSentence;
  source: Source;
  chosen: boolean;
  onChoose: () => void;
  player: Player;
  onNote: (composer: Composer) => void;
  onJump: (lineId: string) => void;
}) {
  const playing = () => props.player.playing() && props.player.activeKey() === props.clipKey;
  const playable = () => {
    const { span } = props.sentence;
    return span && props.player.status() === "ready" && props.player.available(span) ? span : null;
  };
  const toggle = (span: { startMs: number; endMs: number }) =>
    playing() ? props.player.stop() : props.player.play(props.clipKey, span);

  return (
    <li class={styles.sentence}>
      <Show
        when={playable() || props.sentence.anchor}
        fallback={
          <p>
            <SentenceText sentence={props.sentence} source={props.source} />
          </p>
        }
      >
        <button
          type="button"
          class={styles.choose}
          aria-expanded={props.chosen ? "true" : "false"}
          onClick={() => props.onChoose()}
        >
          <SentenceText sentence={props.sentence} source={props.source} />
        </button>
      </Show>
      <Show when={props.chosen}>
        <div class={["row wrap", styles.actions]}>
          <Show when={playable()}>
            {(span) => <Button onClick={() => toggle(span())}>{playing() ? "Stop" : "Play"}</Button>}
          </Show>
          <Show when={props.sentence.anchor}>
            {(anchor) => (
              <>
                <Button
                  onClick={() =>
                    props.onNote({
                      lineId: anchor().lineId,
                      range: anchor().range,
                      type: "pronunciation",
                      correction: props.sentence.text.trim(),
                    })
                  }
                >
                  Note
                </Button>
                <Button variant="quiet" onClick={() => props.onJump(anchor().lineId)}>
                  Show line
                </Button>
              </>
            )}
          </Show>
        </div>
      </Show>
    </li>
  );
}

function wordTitle(word: ReadWord, source: Source): string {
  const heard = source === "transcript" ? "The transcript has" : "WhisperX heard";
  if (word.mark === "missed") return `Not in the ${source}`;
  if (word.mark === "misheard") return `${heard} “${word.heard}”`;
  return `Said as written, model confidence ${Math.round((word.score ?? 0) * 100)}%`;
}

/** The sentence cut at its marked words. A null word is plain text. */
function markedPieces(sentence: ReadSentence): { text: string; word: ReadWord | null }[] {
  const marked = sentence.words.filter((word) => word.mark !== "heard");
  const pieces = marked.flatMap((word, index) => [
    { text: sentence.text.slice(marked[index - 1]?.end ?? 0, word.start), word: null },
    { text: sentence.text.slice(word.start, word.end), word },
  ]);
  return [...pieces, { text: sentence.text.slice(marked.at(-1)?.end ?? 0), word: null }];
}

function SentenceText(props: { sentence: ReadSentence; source: Source }) {
  return (
    <For each={markedPieces(props.sentence)}>
      {(piece) =>
        piece.word ? (
          <span class={styles[piece.word.mark]} title={wordTitle(piece.word, props.source)}>
            {piece.text}
          </span>
        ) : (
          piece.text
        )
      }
    </For>
  );
}
