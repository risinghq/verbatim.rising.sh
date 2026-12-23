import { Show } from "solid-js";
import type { DrillCard } from "@verbatim/contract";
import { grade } from "../data/study";
import { createTask } from "../lib/data";
import { CARD_PROMPTS, NOTE_TYPES } from "../lib/labels";
import { CardAnswer } from "../components/CardAnswer";
import { Grades } from "../components/Grades";
import { Badge } from "../ui/Badge";
import { ErrorText } from "../ui/ErrorText";
import { MarkedLine } from "../ui/MarkedLine";
import { BoardQuestion } from "./BoardPanel";

/** The card as the student works on it: what they said before and what to do with it. */
export function DrillFront(props: { card: DrillCard }) {
  return (
    <>
      <BoardQuestion>
        <MarkedLine text={props.card.said} start={props.card.charStart} end={props.card.charEnd} />
      </BoardQuestion>
      <div class="row wrap">
        <Badge tone={NOTE_TYPES[props.card.type].tone}>{NOTE_TYPES[props.card.type].label}</Badge>
        <span class="muted">{CARD_PROMPTS[props.card.type]}</span>
      </div>
    </>
  );
}

/** Renders nothing for the student until the turn ends: the server holds the answer back. */
export function DrillAnswer(props: { card: DrillCard; turnOpen: boolean }) {
  return (
    <Show when={props.card.answer}>
      {(answer) => (
        <div class="stack-sm">
          <CardAnswer type={props.card.type} answer={answer()} />
          <Show when={props.turnOpen}>
            <p class="muted">Only you see this answer until the question is finished.</p>
          </Show>
        </div>
      )}
    </Show>
  );
}

/** The tutor grades what they heard. The grade sets when the card comes back. */
export function DrillGrades(props: { card: DrillCard; changed: () => void }) {
  const grading = createTask();
  return (
    <Show when={!props.card.graded} fallback={<p class="muted">Graded. The next review is scheduled.</p>}>
      <div class="stack-sm">
        <p class="muted">How did it go?</p>
        <Grades
          disabled={grading.busy()}
          onGrade={(given) => void grading.run(() => grade(props.card.id, given), props.changed)}
        />
        <ErrorText>{grading.error()}</ErrorText>
      </div>
    </Show>
  );
}
