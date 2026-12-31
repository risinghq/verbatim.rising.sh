import { createMemo, createSignal, For, Show } from "solid-js";
import {
  RUBRIC_DIMENSIONS,
  RUBRIC_RATINGS,
  type RubricDimension,
  type RubricEntry,
  type SegmentView,
} from "../shared/interview";
import { Input } from "@risinghq/ui/solid/field";
import { removeRubric, saveRubric } from "../data/interview";
import { createTask } from "../lib/data";
import { DIMENSION, RATING } from "../lib/labels";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { RadioChip } from "../ui/Chip";
import { ErrorText } from "../ui/ErrorText";
import styles from "./Rubric.module.css";

type Draft = Partial<Record<RubricDimension, RubricEntry>>;

const draftOf = (rubric: SegmentView["rubric"]): Draft =>
  Object.fromEntries(RUBRIC_DIMENSIONS.map((dimension) => [dimension, { ...rubric?.[dimension] }]));

export function RubricEditor(props: { segment: SegmentView; reload: () => void }) {
  // A poll brings an equal rubric in a new object; only a saved change may replace the draft.
  const saved = createMemo(() => props.segment.rubric, { equals: (a, b) => a?.updatedAt === b?.updatedAt });
  const [draft, setDraft] = createSignal<Draft>(() => draftOf(saved()));
  const task = createTask();

  const update = (dimension: RubricDimension, entry: RubricEntry) =>
    setDraft((previous) => ({ ...previous, [dimension]: { ...previous[dimension], ...entry } }));

  return (
    <div class="stack-sm">
      <For each={RUBRIC_DIMENSIONS}>
        {(dimension) => (
          <fieldset class={["stack-sm", styles.row]}>
            <legend title={DIMENSION[dimension].hint}>{DIMENSION[dimension].label}</legend>
            <div class="row wrap" role="radiogroup" aria-label={DIMENSION[dimension].label}>
              <For each={RUBRIC_RATINGS}>
                {(rating) => {
                  const chosen = () => draft()[dimension]?.rating === rating;
                  return (
                    <RadioChip
                      tone={RATING[rating].tone}
                      checked={chosen()}
                      onClick={() => update(dimension, { rating: chosen() ? undefined : rating })}
                    >
                      {RATING[rating].label}
                    </RadioChip>
                  );
                }}
              </For>
            </div>
            <Input
              placeholder="Note (optional)"
              value={draft()[dimension]?.note ?? ""}
              onInput={(event) => update(dimension, { note: event.currentTarget.value })}
            />
          </fieldset>
        )}
      </For>
      <div class="row">
        <Button
          variant="primary"
          disabled={task.busy()}
          onClick={() => void task.run(() => saveRubric(props.segment.id, draft()), props.reload)}
        >
          Save rubric
        </Button>
        <Show when={props.segment.rubric}>
          <Button
            variant="quiet"
            disabled={task.busy()}
            onClick={() => void task.run(() => removeRubric(props.segment.id), props.reload)}
          >
            Clear rubric
          </Button>
        </Show>
      </div>
      <ErrorText>{task.error()}</ErrorText>
    </div>
  );
}

export function RubricView(props: { segment: SegmentView }) {
  return (
    <Show when={props.segment.rubric} fallback={<p class="muted">Not scored yet.</p>}>
      {(rubric) => (
        <dl class={styles.lines}>
          <For each={RUBRIC_DIMENSIONS}>
            {(dimension) => <RubricLine dimension={dimension} entry={rubric()[dimension]} />}
          </For>
        </dl>
      )}
    </Show>
  );
}

function RubricLine(props: { dimension: RubricDimension; entry: RubricEntry | undefined }) {
  return (
    <Show when={props.entry?.rating || props.entry?.note}>
      <div class="stack-sm">
        <dt title={DIMENSION[props.dimension].hint}>
          {DIMENSION[props.dimension].label}{" "}
          <Show when={props.entry?.rating}>
            {(rating) => <Badge tone={RATING[rating()].tone}>{RATING[rating()].label}</Badge>}
          </Show>
        </dt>
        <Show when={props.entry?.note}>
          <dd>{props.entry?.note}</dd>
        </Show>
      </div>
    </Show>
  );
}
