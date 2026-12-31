import { createSignal, Show } from "solid-js";
import { Select } from "@risinghq/ui/solid/select";
import type { AgendaItemView } from "../shared/agenda";
import { createTask } from "../lib/data";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";

type Choice = { id: string; text: string };

type Props = {
  label: string;
  choices: Choice[];
  add: (id: string) => Promise<unknown>;
  changed: () => void;
};

/** The bank questions an agenda does not hold yet. */
export function bankChoices(bank: { id: string; prompt: string }[], agenda: AgendaItemView[]): Choice[] {
  const onAgenda = new Set(agenda.map((item) => item.questionId));
  return bank
    .filter((question) => !onAgenda.has(question.id))
    .map((question) => ({ id: question.id, text: question.prompt }));
}

/** Adds something the tutor already has to the agenda. Hidden when there is nothing to add. */
export function AddFrom(props: Props) {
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
      <form class="row" onSubmit={add}>
        <Select
          class="grow"
          aria-label={props.label}
          value={chosen()}
          onValueChange={setChosen}
          options={[
            { value: "", label: `${props.label}…` },
            ...props.choices.map(({ id, text }) => ({ value: id, label: text })),
          ]}
        />
        <Show when={chosen()}>
          <Button type="submit" size="small" disabled={adding.busy()}>
            Add
          </Button>
        </Show>
        <ErrorText>{adding.error()}</ErrorText>
      </form>
    </Show>
  );
}
