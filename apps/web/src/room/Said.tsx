import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { AnnotationView } from "../shared/notes";
import type { BoardLine, EarlierTake, SessionBoard } from "../shared/room";
import { NOTE_TYPES } from "../lib/labels";
import type { Picked } from "../lib/textRange";
import { notedText, noteRange, WordDiff } from "../marks/Correction";
import { createInk } from "../marks/createInk";
import { Ink } from "../marks/Ink";
import { DrawButton, InkTools } from "../marks/InkTools";
import { type Composer, LineText, NoteComposer, noteHighlights } from "../marks/Notes";
import { RubricEditor, RubricView } from "../marks/Rubric";
import { Selectable } from "../marks/Selectable";
import { Badge } from "../ui/Badge";
import { ErrorText } from "../ui/ErrorText";
import styles from "./Said.module.css";

/**
 * What was said, large, since it is what the pair is there to look at, and the
 * canvas they review it on: ink over the words, and a note on selected words.
 * The newest line stays in view as lines arrive, unless a note is being written.
 */
export function Said(props: { board: SessionBoard; lessonId: string; changed: () => void }) {
  const [scroller, setScroller] = createSignal<HTMLDivElement>();
  const [composer, setComposer] = createSignal<Composer | null>(null);
  const ink = createInk({
    lessonId: () => props.lessonId,
    ink: () => props.board.ink,
    reload: () => props.changed(),
  });
  const count = createMemo(() => props.board.lines.length);
  createEffect(
    () => ({ node: scroller(), count: count(), writing: composer() !== null }),
    ({ node, writing }) => {
      if (node && !writing) node.scrollTop = node.scrollHeight;
    },
  );

  const pick = (picked: Picked) => {
    if (picked.kind === "words") setComposer({ lineId: picked.lineId, range: picked.range });
  };

  return (
    <Show when={props.board.lines.length > 0 || props.board.earlier.length > 0}>
      <div class={props.board.earlier.length > 0 && styles.takes}>
        <div class="stack-sm">
          <Show when={props.board.earlier[0]}>
            {(previous) => <h2 class="muted">Take {previous().number + 1}</h2>}
          </Show>
          <Show
            when={props.board.lines.length > 0}
            fallback={
              <p class="muted">
                {props.board.turns.at(-1)?.endedAt === null ? "No words yet." : "No words heard."}
              </p>
            }
          >
            <Show
              when={ink.mode() !== "off"}
              fallback={
                <div class={styles.draw}>
                  <DrawButton ink={ink} />
                </div>
              }
            >
              <InkTools ink={ink} />
            </Show>
            <ErrorText>{ink.error()}</ErrorText>
            {/* The scroll sits outside the ink surface, so marks move with the words. */}
            <div class={styles.scroll} ref={setScroller}>
              <Ink ink={ink}>
                <Selectable
                  label={(picked) => (picked.kind === "words" ? "Note these words" : null)}
                  onPick={pick}
                >
                  <ol class={styles.said} aria-label="What was said">
                    <For each={props.board.lines} keyed={(line) => line.id}>
                      {(line, index) => (
                        <SaidLine
                          line={line()}
                          previous={props.board.lines[index() - 1]}
                          annotations={props.board.annotations}
                        >
                          <Show when={composer()?.lineId === line().id ? composer() : null} keyed>
                            {(open) => (
                              <NoteComposer
                                class={styles.composer}
                                lessonId={props.lessonId}
                                line={line()}
                                composer={open}
                                onClose={() => setComposer(null)}
                                reload={props.changed}
                              />
                            )}
                          </Show>
                        </SaidLine>
                      )}
                    </For>
                  </ol>
                </Selectable>
              </Ink>
            </div>
          </Show>
        </div>
        <Show when={props.board.earlier.length > 0}>
          <EarlierTakes takes={props.board.earlier} annotations={props.board.annotations} />
        </Show>
      </div>
      <Show when={props.board.answer}>
        {(segment) => (
          <section class="stack-sm">
            <h2 class="muted">How the answer went</h2>
            <Show when={props.board.viewerRole === "tutor"} fallback={<RubricView segment={segment()} />}>
              <RubricEditor segment={segment()} reload={props.changed} />
            </Show>
          </section>
        )}
      </Show>
    </Show>
  );
}

/** The takes before the current one, to read against it. They take no new marks. */
function EarlierTakes(props: { takes: EarlierTake[]; annotations: AnnotationView[] }) {
  return (
    <div class={styles.earlier}>
      <For each={props.takes} keyed={(take) => take.turnId}>
        {(take) => (
          <section class="stack-sm">
            <h2 class="muted">Take {take().number}</h2>
            <Show when={take().lines.length > 0} fallback={<p class="muted">No words heard.</p>}>
              <ol class={styles.said} aria-label={`What was said in take ${take().number}`}>
                <For each={take().lines} keyed={(line) => line.id}>
                  {(line, index) => (
                    <SaidLine
                      line={line()}
                      previous={take().lines[index() - 1]}
                      annotations={props.annotations}
                    />
                  )}
                </For>
              </ol>
            </Show>
          </section>
        )}
      </For>
    </div>
  );
}

/** One line with its notes, and its speaker's name where the speaker changes. */
function SaidLine(props: {
  line: BoardLine;
  previous: BoardLine | undefined;
  annotations: AnnotationView[];
  children?: JSX.Element;
}) {
  return (
    <li class={styles.line}>
      <Show when={props.previous?.speakerId !== props.line.speakerId}>
        <span class={styles.speaker}>{props.line.speakerLabel ?? "Someone"}</span>
      </Show>
      <LineText line={props.line} highlights={noteHighlights(props.annotations, props.line.id)} />
      <LineNotes line={props.line} annotations={props.annotations} />
      {props.children}
    </li>
  );
}

/** The notes on a line, each with the better wording when the note proposes one. */
function LineNotes(props: { line: BoardLine; annotations: AnnotationView[] }) {
  const notes = createMemo(() => props.annotations.filter((note) => note.lineId === props.line.id));
  return (
    <Show when={notes().length > 0}>
      <ul class={styles.notes}>
        <For each={notes()} keyed={(note) => note.id}>
          {(note) => (
            <li class="row wrap">
              <Badge tone={NOTE_TYPES[note().type].tone}>{NOTE_TYPES[note().type].label}</Badge>
              <Show when={note().correction}>
                {(better) => <WordDiff from={notedText(props.line, noteRange(note()))} to={better()} />}
              </Show>
              <Show when={note().note}>{(text) => <span class="muted">{text()}</span>}</Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
