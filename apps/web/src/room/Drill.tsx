import { For, Show } from "solid-js";
import type { DrillCard } from "@verbatim/contract";
import { grade } from "../data/study";
import { createTask } from "../lib/data";
import { CARD_PROMPTS, GRADES, NOTE_TYPES } from "../lib/labels";
import { SyllableMarks } from "../review/Syllables";
import { Badge, ErrorText, MarkedLine } from "../ui";

/** The card as the student works on it: what they said before and what to do with it. */
export function DrillFront(props: { card: DrillCard }) {
  return (
    <>
      <p class="board-question">
        <MarkedLine text={props.card.said} start={props.card.charStart} end={props.card.charEnd} />
      </p>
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
          <Show when={answer().syllables}>
            {(syllables) => (
              <p class="card-correction">
                <SyllableMarks value={syllables()} tone={NOTE_TYPES[props.card.type].tone} />
              </p>
            )}
          </Show>
          <Show when={answer().correction}>
            {(correction) => (
              <p class="card-correction">
                <span class="muted">Say:</span> “{correction()}”
              </p>
            )}
          </Show>
          <Show when={answer().note}>{(note) => <p class="card-note">{note()}</p>}</Show>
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
        <div class="grade-grid">
          <For each={GRADES}>
            {(option) => (
              <button
                type="button"
                class="button grade"
                title={option.hint}
                disabled={grading.busy()}
                onClick={() => void grading.run(() => grade(props.card.id, option.grade), props.changed)}
              >
                {option.label}
              </button>
            )}
          </For>
        </div>
        <ErrorText>{grading.error()}</ErrorText>
      </div>
    </Show>
  );
}
