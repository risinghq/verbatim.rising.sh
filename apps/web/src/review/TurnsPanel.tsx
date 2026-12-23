import { createMemo, For, Show } from "solid-js";
import type { AnnotationView, LineView, Review, TurnView } from "@verbatim/contract";
import { count, formatClock } from "../lib/format";
import { NoteRow } from "./NotesPanel";
import { Button } from "../ui/Button";
import { List, ListItem } from "../ui/List";

type Answer = {
  turn: TurnView;
  question: string;
  /** Which go at the question this was, and of how many. */
  take: number;
  takes: number;
  lines: LineView[];
  notes: AnnotationView[];
};

/**
 * Places lines by the same rule as the server's `turnLines`. A turn stores no
 * line ids, because the recorded transcript replaces the live lines.
 */
function answersOf({ lesson, agenda, turns, lines, annotations }: Review): Answer[] {
  const questions = new Map(agenda.map((item) => [item.id, item.text]));
  return turns.map((turn) => {
    const goes = turns.filter((other) => other.agendaItemId === turn.agendaItemId);
    const from = turn.startedAt - lesson.startedAt;
    const to = turn.endedAt === null ? Infinity : turn.endedAt - lesson.startedAt;
    const said = lines.filter((line) => {
      const middle = (line.startMs + line.endMs) / 2;
      return middle >= from && middle < to;
    });
    return {
      turn,
      question: questions.get(turn.agendaItemId) ?? "",
      take: goes.indexOf(turn) + 1,
      takes: goes.length,
      lines: said,
      notes: said.flatMap((line) => annotations.filter((note) => note.lineId === line.id)),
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
                <Show when={answer().lines[0]} fallback={<span class="muted">Nothing was heard</span>}>
                  {(first) => (
                    <Button variant="quiet" size="small" onClick={() => props.onJump(first().id)}>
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
