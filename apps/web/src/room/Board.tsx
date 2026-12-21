import { createEffect, createMemo, createSignal, For, refresh, Show } from "solid-js";
import {
  MAX_TOPIC_LENGTH,
  type AgendaItemView,
  type BoardLine,
  type SessionBoard,
  type TurnView,
} from "@verbatim/contract";
import { addAgendaItem } from "../data/lessons";
import { addBankQuestion, endTurn, sessionBoard, startTurn } from "../data/rooms";
import { createPoll, createRead, createTask } from "../lib/data";
import { Badge, ErrorText, Ready } from "../ui";

/** How the board tells the other browser that it changed, and hears the same. */
export type BoardChannel = {
  announce: () => void;
  /** Calls `heard` on each change the other side announces; returns the unsubscribe. */
  listen: (heard: () => void) => () => void;
};

/** A missed announcement (a reconnect, a tab asleep) heals on this poll. */
const BOARD_POLL_MS = 15_000;

type Props = { lessonId: string; channel: BoardChannel | undefined };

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
  createPoll(reload, () => BOARD_POLL_MS);
  createEffect(
    () => props.channel,
    (channel) => channel?.listen(reload),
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
    return last ? props.board.agenda.find((entry) => entry.id === last.agendaItemId)?.text : undefined;
  });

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
              <p class="board-question">{current().text}</p>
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
      <Show when={!open() && props.board.lines.length > 0 && answered()}>
        {(question) => <p class="board-said-label">Your last answer, to “{question()}”</p>}
      </Show>
      <Said lines={props.board.lines} />
    </section>
  );
}

/**
 * What was said, large, since it is what the pair is there to look at. The
 * newest line stays in view as lines arrive.
 */
function Said(props: { lines: BoardLine[] }) {
  const [list, setList] = createSignal<HTMLOListElement>();
  createEffect(
    () => ({ node: list(), count: props.lines.length }),
    ({ node }) => {
      if (node) node.scrollTop = node.scrollHeight;
    },
  );
  return (
    <Show when={props.lines.length > 0}>
      <ol class="board-said" ref={setList} aria-label="What was said">
        <For each={props.lines} keyed={(line) => line.id}>
          {(line, index) => (
            <li class="board-said-line">
              <Show when={props.lines[index() - 1]?.speakerId !== line().speakerId}>
                <span class="board-said-speaker">{line().speakerLabel ?? "Someone"}</span>
              </Show>
              <span>{line().text}</span>
            </li>
          )}
        </For>
      </ol>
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
      <Show when={props.board.viewerRole === "tutor" && props.board.bank.length > 0}>
        <FromBank board={props.board} lessonId={props.lessonId} changed={props.changed} />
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

function FromBank(props: PartProps) {
  const onAgenda = createMemo(() => new Set(props.board.agenda.map((entry) => entry.questionId)));
  const choices = createMemo(() => props.board.bank.filter((question) => !onAgenda().has(question.id)));
  const [chosen, setChosen] = createSignal("");
  const adding = createTask();
  const add = (event: SubmitEvent) => {
    event.preventDefault();
    const questionId = chosen();
    if (!questionId) return;
    void adding.run(
      () => addBankQuestion(props.lessonId, questionId),
      () => {
        setChosen("");
        props.changed();
      },
    );
  };
  return (
    <Show when={choices().length > 0}>
      <form class="row board-add" onSubmit={add}>
        <select
          aria-label="From your question bank"
          value={chosen()}
          onChange={(event) => setChosen(event.currentTarget.value)}
        >
          <option value="">From your question bank…</option>
          <For each={choices()} keyed={(question) => question.id}>
            {(question) => <option value={question().id}>{question().prompt}</option>}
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
