import { createMemo, For, Show } from "solid-js";
import type { AnnotationView } from "../shared/notes";
import type { Review } from "../shared/review";
import { count, formatClock } from "../lib/format";
import { NoteRow } from "./NoteRow";
import { Button } from "../ui/Button";
import { List, ListItem } from "../ui/List";

type Answer = {
  turn: Review["turns"][number];
  question: string;
  /** Which go at the question this was, and of how many. */
  take: number;
  takes: number;
  notes: AnnotationView[];
};

function answersOf({ agenda, turns, annotations }: Review): Answer[] {
  const questions = new Map(agenda.map((item) => [item.id, item.text]));
  return turns.map((turn) => {
    const goes = turns.filter((other) => other.agendaItemId === turn.agendaItemId);
    return {
      turn,
      question: questions.get(turn.agendaItemId) ?? "",
      take: goes.indexOf(turn) + 1,
      takes: goes.length,
      notes: turn.lineIds.flatMap((lineId) => annotations.filter((note) => note.lineId === lineId)),
    };
  });
}

/** The questions the pair worked through in the room, each with the notes on its answer. */
export function TurnsPanel(props: { review: Review; onJump: (lineId: string) => void; reload: () => void }) {
  const answers = createMemo(() => answersOf(props.review));
  const lines = createMemo(() => new Map(props.review.lines.map((line) => [line.id, line])));

  return (
    <div class="stack-sm">
      <Show
        when={
          props.review.lesson.viewerRole === "student" && answers().some((answer) => answer.notes.length > 0)
        }
      >
        <p class="muted">
          Each note is a card to practise. <a href="/review">Review cards</a>
        </p>
      </Show>
      <List ordered>
        <For each={answers()} keyed={(answer) => answer.turn.id}>
          {(answer) => (
            <ListItem>
              <h2>{answer().question}</h2>
              <div class="row wrap">
                <span class="muted tabular">
                  {formatClock(answer().turn.startedAt - props.review.lesson.startedAt)}
                  {answer().takes > 1 ? ` · Take ${answer().take} of ${answer().takes}` : ""}
                  {` · ${count(answer().notes.length, "note")}`}
                </span>
                <Show when={answer().turn.lineIds[0]} fallback={<span class="muted">Nothing was heard</span>}>
                  {(lineId) => (
                    <Button variant="quiet" size="small" onClick={() => props.onJump(lineId())}>
                      Show in transcript
                    </Button>
                  )}
                </Show>
              </div>
              <Show when={answer().notes.length > 0}>
                <List>
                  <For each={answer().notes} keyed={(note) => note.id}>
                    {(note) => (
                      <NoteRow
                        note={note()}
                        line={lines().get(note().lineId)}
                        onJump={props.onJump}
                        reload={props.reload}
                      />
                    )}
                  </For>
                </List>
              </Show>
            </ListItem>
          )}
        </For>
      </List>
    </div>
  );
}
