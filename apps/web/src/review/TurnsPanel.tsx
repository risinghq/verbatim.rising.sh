import { createMemo, For, Show } from "solid-js";
import type { AnnotationView } from "../shared/notes";
import type { Review } from "../shared/review";
import { count, formatClock } from "../lib/format";
import { NoteList } from "./NoteList";
import { Button } from "../ui/Button";
import { List, ListDetail, ListItem, ListSummary, ListTitle } from "../ui/List";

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
  const facts = ({ turn, take, takes }: Answer) => [
    formatClock(turn.startedAt - props.review.lesson.startedAt),
    ...(takes > 1 ? [`Take ${take} of ${takes}`] : []),
  ];

  return (
    <div class="stack-sm">
      <List ordered>
        <For each={answers()} keyed={(answer) => answer.turn.id}>
          {(answer) => (
            <ListItem>
              <Show
                when={answer().turn.lineIds[0]}
                fallback={
                  <div>
                    <ListTitle>{answer().question}</ListTitle>
                    <ListDetail class="tabular">
                      {[...facts(answer()), "Nothing was heard"].join(" · ")}
                    </ListDetail>
                  </div>
                }
              >
                {(lineId) => (
                  <details>
                    <ListSummary>
                      <ListTitle>{answer().question}</ListTitle>
                      <ListDetail class="tabular">
                        {[
                          ...facts(answer()),
                          ...(answer().notes.length > 0 ? [count(answer().notes.length, "note")] : []),
                        ].join(" · ")}
                      </ListDetail>
                    </ListSummary>
                    <div class="stack-sm">
                      <div>
                        <Button size="small" onClick={() => props.onJump(lineId())}>
                          Show in transcript
                        </Button>
                      </div>
                      <Show when={answer().notes.length > 0}>
                        <NoteList
                          notes={answer().notes}
                          lesson={props.review.lesson}
                          lines={lines()}
                          onJump={props.onJump}
                          reload={props.reload}
                        />
                      </Show>
                    </div>
                  </details>
                )}
              </Show>
            </ListItem>
          )}
        </For>
      </List>
    </div>
  );
}
