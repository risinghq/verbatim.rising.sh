import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, refresh, Show } from "solid-js";
import {
  MAX_TOPIC_LENGTH,
  type AgendaItemView,
  type AnnotationView,
  type BoardLine,
  type EarlierTake,
  type SessionBoard,
  type TurnView,
} from "@verbatim/contract";
import { addAgendaItem } from "../data/lessons";
import { addBankQuestion, addCard, endTurn, sessionBoard, startTurn } from "../data/rooms";
import { createPoll, createRead, createTask } from "../lib/data";
import { NOTE_TYPES } from "../lib/labels";
import { selectedLineIds, selectionWithin, trimRange } from "../lib/textRange";
import { notedText, noteRange, WordDiff } from "../review/Correction";
import { Ink } from "../review/Ink";
import { RubricEditor, RubricView } from "../review/InterviewPanel";
import { type Composer, LineText, NoteComposer, noteHighlights } from "../review/Notes";
import { Badge, ErrorText, Ready } from "../ui";
import { DrillAnswer, DrillFront, DrillGrades } from "./Drill";

/** How the board tells the other browser that it changed, and hears the same. */
export type BoardChannel = {
  announce: () => void;
  /** Calls `heard` on each change the other side announces; returns the unsubscribe. */
  listen: (heard: () => void) => () => void;
};

/** A missed announcement (a reconnect, a tab asleep) heals on this poll. */
const BOARD_POLL_MS = 15_000;
/** With no channel (a lesson in Google Meet, or a call still joining) the poll is the only news. */
const UNANNOUNCED_POLL_MS = 3_000;

type Props = { lessonId: string; channel: BoardChannel | undefined; onEnded: (lessonId: string) => void };

/**
 * The questions the pair works through in the room. Either person starts any
 * question in any order; starting one finishes the one before.
 */
export function Board(props: Props) {
  const board = createRead(() => sessionBoard(props.lessonId));
  const reload = () => refresh(board);
  const changed = () => {
    reload();
    props.channel?.announce();
  };
  createPoll(reload, () => (props.channel ? BOARD_POLL_MS : UNANNOUNCED_POLL_MS));
  createEffect(
    () => props.channel,
    (channel) => channel?.listen(reload),
  );
  createEffect(
    () => (board().ended ? props.lessonId : undefined),
    (endedLesson) => {
      if (endedLesson) props.onEnded(endedLesson);
    },
  );

  return (
    <Ready>
      <div class="board">
        <NowAsking board={board()} lessonId={props.lessonId} changed={changed} />
        <Agenda board={board()} lessonId={props.lessonId} changed={changed} />
      </div>
    </Ready>
  );
}

type PartProps = { board: SessionBoard; lessonId: string; changed: () => void };

const openTurn = (board: SessionBoard): TurnView | undefined =>
  board.turns.find((turn) => turn.endedAt === null);

function NowAsking(props: PartProps) {
  const open = createMemo(() => openTurn(props.board));
  const item = createMemo(() => {
    const turn = open();
    return turn ? props.board.agenda.find((entry) => entry.id === turn.agendaItemId) : undefined;
  });
  const finishing = createTask();
  const finish = () => void finishing.run(() => endTurn(props.lessonId), props.changed);

  // With no open turn the lines are the last turn's answer, when there is a last turn.
  const answered = createMemo(() => {
    const last = props.board.turns.at(-1);
    return last && last.endedAt !== null
      ? props.board.agenda.find((entry) => entry.id === last.agendaItemId)
      : undefined;
  });
  const retrying = createTask();
  const tryAgain = (itemId: string) =>
    void retrying.run(() => startTurn(props.lessonId, itemId), props.changed);

  return (
    <section class="board-now">
      <div class="stack-sm" aria-live="polite">
        <Show
          when={item()}
          fallback={
            <p class="board-idle">
              {props.board.agenda.length > 0
                ? "Pick a question below to start on it."
                : "Add the first question below."}
            </p>
          }
        >
          {(current) => (
            <>
              <div class="row wrap">
                <Badge tone="green">On now</Badge>
                <Elapsed since={open()?.startedAt ?? Date.now()} />
              </div>
              <Show when={props.board.card} fallback={<p class="board-question">{current().text}</p>}>
                {(card) => (
                  <>
                    <DrillFront card={card()} />
                    <DrillAnswer card={card()} turnOpen />
                  </>
                )}
              </Show>
              <div class="row">
                <button type="button" class="button primary" disabled={finishing.busy()} onClick={finish}>
                  Finish this question
                </button>
              </div>
              <ErrorText>{finishing.error()}</ErrorText>
            </>
          )}
        </Show>
      </div>
      <Show when={answered()}>
        {(question) => (
          <div class="row wrap">
            <p class="board-said-label">Your last answer, to “{question().text}”</p>
            <button
              type="button"
              class="button small"
              disabled={retrying.busy()}
              onClick={() => tryAgain(question().id)}
            >
              Try again
            </button>
            <ErrorText>{retrying.error()}</ErrorText>
          </div>
        )}
      </Show>
      <Show when={answered() && props.board.card}>
        {(card) => (
          <>
            <DrillAnswer card={card()} turnOpen={false} />
            <Show when={props.board.viewerRole === "tutor"}>
              <DrillGrades card={card()} changed={props.changed} />
            </Show>
          </>
        )}
      </Show>
      <Said board={props.board} lessonId={props.lessonId} changed={props.changed} />
    </section>
  );
}

/**
 * What was said, large, since it is what the pair is there to look at, and the
 * canvas they review it on: ink over the words, and a note on selected words.
 * The newest line stays in view as lines arrive, unless a note is being written.
 */
function Said(props: PartProps) {
  const [scroller, setScroller] = createSignal<HTMLDivElement>();
  const [composer, setComposer] = createSignal<Composer | null>(null);
  const count = createMemo(() => props.board.lines.length);
  createEffect(
    () => ({ node: scroller(), count: count(), writing: composer() !== null }),
    ({ node, writing }) => {
      if (node && !writing) node.scrollTop = node.scrollHeight;
    },
  );

  const select = (event: MouseEvent & { currentTarget: HTMLElement }) => {
    const container = event.currentTarget;
    const [only, ...rest] = selectedLineIds(container);
    if (!only || rest.length > 0) return;
    const element = container.querySelector<HTMLElement>(`[data-line="${CSS.escape(only)}"]`);
    const line = props.board.lines.find((item) => item.id === only);
    const range = element ? selectionWithin(element) : null;
    if (!line || !range) return;
    setComposer({ lineId: only, range: trimRange(line.text, range) });
    window.getSelection()?.removeAllRanges();
  };

  return (
    <Show when={props.board.lines.length > 0 || props.board.earlier.length > 0}>
      <div class={{ "board-takes": props.board.earlier.length > 0 }}>
        <div class="stack-sm">
          <Show when={props.board.earlier[0]}>
            {(previous) => <h2 class="board-heading">Take {previous().number + 1}</h2>}
          </Show>
          <Show
            when={props.board.lines.length > 0}
            fallback={
              <p class="muted">
                {props.board.turns.at(-1)?.endedAt === null ? "No words yet." : "No words heard."}
              </p>
            }
          >
            {/* The scroll sits outside the ink surface, so marks move with the words. */}
            <div class="board-said-scroll" ref={setScroller}>
              <Ink lessonId={props.lessonId} ink={props.board.ink} editable reload={props.changed}>
                <ol class="board-said" aria-label="What was said" onMouseUp={select}>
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
          <section class="board-review stack-sm">
            <h2 class="board-heading">How the answer went</h2>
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
    <div class="board-earlier">
      <For each={props.takes} keyed={(take) => take.turnId}>
        {(take) => (
          <section class="stack-sm">
            <h2 class="board-heading">Take {take().number}</h2>
            <Show when={take().lines.length > 0} fallback={<p class="muted">No words heard.</p>}>
              <ol class="board-said" aria-label={`What was said in take ${take().number}`}>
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
    <li class="board-said-line">
      <Show when={props.previous?.speakerId !== props.line.speakerId}>
        <span class="board-said-speaker">{props.line.speakerLabel ?? "Someone"}</span>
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
      <ul class="board-notes">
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

function Elapsed(props: { since: number }) {
  const [now, setNow] = createSignal(Date.now());
  createPoll(
    () => setNow(Date.now()),
    () => 1000,
  );
  const label = () => {
    const seconds = Math.max(0, Math.floor((now() - props.since) / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  };
  return (
    <span class="muted tabular" aria-label="Time on this question">
      {label()}
    </span>
  );
}

function Agenda(props: PartProps) {
  const open = createMemo(() => openTurn(props.board)?.agendaItemId);
  const timesAsked = (itemId: string) =>
    props.board.turns.filter((turn) => turn.agendaItemId === itemId).length;
  const bank = createMemo(() => {
    const onAgenda = new Set(props.board.agenda.map((entry) => entry.questionId));
    return props.board.bank
      .filter((question) => !onAgenda.has(question.id))
      .map((question) => ({ id: question.id, text: question.prompt }));
  });

  return (
    <section class="stack-sm">
      <h2 class="board-heading">Questions</h2>
      <Show when={props.board.agenda.length > 0}>
        <ul class="list board-list">
          <For each={props.board.agenda} keyed={(entry) => entry.id}>
            {(entry) => (
              <AgendaRow
                item={entry()}
                lessonId={props.lessonId}
                isOpen={open() === entry().id}
                asked={timesAsked(entry().id)}
                changed={props.changed}
              />
            )}
          </For>
        </ul>
      </Show>
      <AddQuestion lessonId={props.lessonId} changed={props.changed} />
      <Show when={props.board.viewerRole === "tutor"}>
        <AddFrom
          label="From your question bank"
          choices={bank()}
          add={(questionId) => addBankQuestion(props.lessonId, questionId)}
          changed={props.changed}
        />
        <AddFrom
          label="From the review cards"
          choices={props.board.due}
          add={(cardId) => addCard(props.lessonId, cardId)}
          changed={props.changed}
        />
      </Show>
    </section>
  );
}

type RowProps = {
  item: AgendaItemView;
  lessonId: string;
  isOpen: boolean;
  asked: number;
  changed: () => void;
};

function AgendaRow(props: RowProps) {
  const starting = createTask();
  const start = () => void starting.run(() => startTurn(props.lessonId, props.item.id), props.changed);
  return (
    <li class={{ "board-item": true, open: props.isOpen }}>
      <div class="board-item-text">
        <Show when={props.item.cardId}>
          <Badge tone="purple">Review card</Badge>{" "}
        </Show>
        <span>{props.item.text}</span>
        <Show when={props.asked > 0 && !props.isOpen}>
          <span class="muted"> · done{props.asked > 1 ? ` ${props.asked}×` : ""}</span>
        </Show>
      </div>
      <Show when={!props.isOpen} fallback={<Badge tone="green">On now</Badge>}>
        <button type="button" class="button small" disabled={starting.busy()} onClick={start}>
          {props.asked > 0 ? "Again" : "Start"}
        </button>
      </Show>
      <ErrorText>{starting.error()}</ErrorText>
    </li>
  );
}

function AddQuestion(props: { lessonId: string; changed: () => void }) {
  const [text, setText] = createSignal("");
  const adding = createTask();
  const add = (event: SubmitEvent) => {
    event.preventDefault();
    void adding.run(
      () => addAgendaItem(props.lessonId, { kind: "topic", text: text().trim() }),
      () => {
        setText("");
        props.changed();
      },
    );
  };
  return (
    <form class="row board-add" onSubmit={add}>
      <input
        class="input"
        type="text"
        aria-label="New question"
        placeholder="Ask something new"
        maxlength={MAX_TOPIC_LENGTH}
        enterkeyhint="done"
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <button type="submit" class="button small" disabled={adding.busy() || text().trim() === ""}>
        Add
      </button>
      <ErrorText>{adding.error()}</ErrorText>
    </form>
  );
}

type AddFromProps = {
  label: string;
  choices: { id: string; text: string }[];
  add: (id: string) => Promise<unknown>;
  changed: () => void;
};

/** Adds something the tutor already has to the agenda. Hidden when there is nothing to add. */
function AddFrom(props: AddFromProps) {
  const [chosen, setChosen] = createSignal("");
  const adding = createTask();
  const add = (event: SubmitEvent) => {
    event.preventDefault();
    const id = chosen();
    if (!id) return;
    void adding.run(
      () => props.add(id),
      () => {
        setChosen("");
        props.changed();
      },
    );
  };
  return (
    <Show when={props.choices.length > 0}>
      <form class="row board-add" onSubmit={add}>
        <select
          class="input"
          aria-label={props.label}
          value={chosen()}
          onChange={(event) => setChosen(event.currentTarget.value)}
        >
          <option value="">{props.label}…</option>
          <For each={props.choices} keyed={(choice) => choice.id}>
            {(choice) => <option value={choice().id}>{choice().text}</option>}
          </For>
        </select>
        <button type="submit" class="button small" disabled={adding.busy() || chosen() === ""}>
          Add
        </button>
        <ErrorText>{adding.error()}</ErrorText>
      </form>
    </Show>
  );
}
