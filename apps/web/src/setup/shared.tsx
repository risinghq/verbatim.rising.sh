import { createSignal, createUniqueId, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ChevronLeft } from "@lucide/solid";
import type { Task } from "../lib/data";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import styles from "./shared.module.css";

export const SETUP = {
  start: "/setup",
  code: "/setup/code",
  role: "/setup/role",
  invite: "/setup/invite",
} as const;

/** How often a page that waits on the partner asks for the account again. */
export const PARTNER_POLL_MS = 4000;

export const firstName = (name: string) => name.split(" ")[0] ?? name;

export function Back(props: { href: string }) {
  return (
    <a href={props.href} class={styles.back}>
      <ChevronLeft size={14} aria-hidden="true" />
      Back
    </a>
  );
}

type Option<T> = { value: T; label: string; hint?: string };

type QuestionProps<T> = {
  title: string;
  hint?: JSX.Element;
  options: Option<T>[];
  initial?: T;
  /** Shown when the user continues without choosing. */
  missing: string;
  /** The request that saves the answer, for a question that saves one. */
  task?: Task;
  onAnswer: (value: T) => void;
};

/** A page that asks one question: the heading is the question, the radios its answers. */
export function Question<T extends string>(props: QuestionProps<T>) {
  const [value, setValue] = createSignal<T | undefined>(() => props.initial);
  const [unanswered, setUnanswered] = createSignal(false);
  const name = createUniqueId();

  return (
    <form
      class="stack-lg"
      novalidate
      onSubmit={(event) => {
        event.preventDefault();
        const answer = value();
        if (answer === undefined) setUnanswered(true);
        else props.onAnswer(answer);
      }}
    >
      <fieldset class={styles.question}>
        <legend>
          <h1>{props.title}</h1>
        </legend>
        <Show when={props.hint}>{(hint) => <p class="muted">{hint()}</p>}</Show>
        <Show when={unanswered() && value() === undefined}>
          <ErrorText>{props.missing}</ErrorText>
        </Show>
        <div class={styles.radios}>
          <For each={props.options} keyed={(option) => option.value}>
            {(option) => (
              <label class={styles.radio}>
                <input
                  type="radio"
                  name={name}
                  value={option().value}
                  checked={value() === option().value}
                  onChange={() => setValue(() => option().value)}
                />
                <span class={styles.text}>
                  <strong>{option().label}</strong>
                  <Show when={option().hint}>{(hint) => <span class="muted">{hint()}</span>}</Show>
                </span>
              </label>
            )}
          </For>
        </div>
      </fieldset>
      <ErrorText>{props.task?.error()}</ErrorText>
      <div>
        <Button type="submit" variant="primary" size="large" disabled={props.task?.busy()}>
          Continue
        </Button>
      </div>
    </form>
  );
}
