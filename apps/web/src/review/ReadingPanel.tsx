import { createMemo, Errored, For, Loading, Show } from "solid-js";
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
        <Show
          when={props.heard === null}
          fallback={
            <p class="muted">
              Marks compare the passage with what WhisperX heard in the recording. A word marked unclear was
              said as written but did not come through clearly, so listen before you note it.
            </p>
          }
        >
          <p class="muted">
            Marks compare the passage with the transcript, not with the sound. A word marked misheard may be a
            transcription error, so listen before you note it.
            {props.review.analysis && " Find likely slips on the Notes tab to mark it from the recording."}
          </p>
        </Show>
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
          {reading().heard} of {reading().total} words heard as written ·{" "}
          <Show when={props.heard !== null}>
            <span class={styles.unclear}>unclear</span> ·{" "}
          </Show>
          <span class={styles.misheard}>misheard</span> · <span class={styles.missed}>missed</span>
        </p>
        <ol class={styles.sentences}>
          <For each={reading().sentences} keyed={false}>
            {(sentence, index) => (
              <SentenceRow
                clipKey={`reading:${props.item.id}:${index}`}
                sentence={sentence()}
                source={source()}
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

function SentenceRow(props: {
  clipKey: string;
  sentence: ReadSentence;
  source: Source;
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
    <li class="stack-sm">
      <p>
        <SentenceText sentence={props.sentence} source={props.source} />
      </p>
      <div class="row">
        <Show when={playable()}>
          {(span) => (
            <Button variant="quiet" size="small" onClick={() => toggle(span())}>
              {playing() ? "Stop" : "Play"}
            </Button>
          )}
        </Show>
        <Show when={props.sentence.anchor}>
          {(anchor) => (
            <>
              <Button
                variant="quiet"
                size="small"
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
              <Button variant="quiet" size="small" onClick={() => props.onJump(anchor().lineId)}>
                Show line
              </Button>
            </>
          )}
        </Show>
        <Show when={!props.sentence.span}>
          <span class="muted">Not heard</span>
        </Show>
      </div>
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
