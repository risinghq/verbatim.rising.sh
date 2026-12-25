import { createEffect, createMemo, createSignal, For, refresh, Show } from "solid-js";
import { MAX_TOPIC_LENGTH, type AgendaItemView } from "../shared/agenda";
import type { SessionBoard, TurnView } from "../shared/room";
import { AddFrom, bankChoices } from "../components/AddFrom";
import { addAgendaItem } from "../data/lessons";
import { addBankQuestion, addCard, endTurn, sessionBoard, startTurn } from "../data/rooms";
import { createPoll, createRead, createTask } from "../lib/data";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { List } from "../ui/List";
import { Ready } from "../ui/Ready";
import { type BoardChannel, createBoardFeed } from "./boardFeed";
import { DrillAnswer, DrillFront, DrillGrades } from "./Drill";
import { Said } from "./Said";
import { BoardIdle, BoardPanel, BoardQuestion } from "./BoardPanel";
import styles from "./Board.module.css";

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
  createBoardFeed(() => props.channel, reload);
  createEffect(
    () => (board().ended ? props.lessonId : undefined),
    (endedLesson) => {
      if (endedLesson) props.onEnded(endedLesson);
    },
  );

  return (
    <Ready>
      <div class={styles.board}>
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
    <BoardPanel>
      <div class="stack-sm" aria-live="polite">
        <Show
          when={item()}
          fallback={
            <BoardIdle>
              {props.board.agenda.length > 0
                ? "Pick a question below to start on it."
                : "Add the first question below."}
            </BoardIdle>
          }
        >
          {(current) => (
            <>
              <div class="row wrap">
                <Badge tone="green">On now</Badge>
                <Elapsed since={open()?.startedAt ?? Date.now()} />
              </div>
              <Show when={props.board.card} fallback={<BoardQuestion>{current().text}</BoardQuestion>}>
                {(card) => (
                  <>
                    <DrillFront card={card()} />
                    <DrillAnswer card={card()} turnOpen />
                  </>
                )}
              </Show>
              <div class="row">
                <Button variant="primary" disabled={finishing.busy()} onClick={finish}>
                  Finish this question
                </Button>
              </div>
              <ErrorText>{finishing.error()}</ErrorText>
            </>
          )}
        </Show>
      </div>
      <Show when={answered()}>
        {(question) => (
          <div class="row wrap">
            <p class={styles.answered}>Your last answer, to “{question().text}”</p>
            <Button size="small" disabled={retrying.busy()} onClick={() => tryAgain(question().id)}>
              Try again
            </Button>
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
    </BoardPanel>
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
  const bank = createMemo(() => bankChoices(props.board.bank, props.board.agenda));

  return (
    <section class="stack-sm">
      <h2 class="muted">Questions</h2>
      <Show when={props.board.agenda.length > 0}>
        <List>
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
        </List>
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
    <li class={[styles.item, props.isOpen && styles.open]}>
      <div class={styles.itemText}>
        <Show when={props.item.cardId}>
          <Badge tone="purple">Review card</Badge>{" "}
        </Show>
        <span>{props.item.text}</span>
        <Show when={props.asked > 0 && !props.isOpen}>
          <span class="muted"> · done{props.asked > 1 ? ` ${props.asked}×` : ""}</span>
        </Show>
      </div>
      <Show when={!props.isOpen} fallback={<Badge tone="green">On now</Badge>}>
        <Button size="small" disabled={starting.busy()} onClick={start}>
          {props.asked > 0 ? "Again" : "Start"}
        </Button>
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
    const topic = text().trim();
    if (!topic) return;
    void adding.run(
      () => addAgendaItem(props.lessonId, { kind: "topic", text: topic }),
      () => {
        setText("");
        props.changed();
      },
    );
  };
  return (
    <form class="row" onSubmit={add}>
      <input
        data-slot="input"
        type="text"
        aria-label="New question"
        placeholder="Ask something new"
        maxlength={MAX_TOPIC_LENGTH}
        enterkeyhint="done"
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
      />
      <Show when={text().trim()}>
        <Button type="submit" size="small" disabled={adding.busy()}>
          Add
        </Button>
      </Show>
      <ErrorText>{adding.error()}</ErrorText>
    </form>
  );
}
