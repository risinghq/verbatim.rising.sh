import { For, Show, createMemo } from "solid-js";
import { Input } from "@risinghq/ui/solid/field";
import { formatSyllables, MAX_SYLLABLES_LENGTH, parseSyllables } from "../shared/notes";
import type { Tone } from "../lib/labels";
import { Chip } from "../ui/Chip";
import { Field } from "../ui/Field";
import styles from "./Syllables.module.css";

/** Syllables split by a muted dot, the stressed one bold in the note type's colour. */
export function SyllableMarks(props: { value: string; tone: Tone }) {
  const syllables = createMemo(() => parseSyllables(props.value));
  return (
    <span data-tone={props.tone}>
      <For each={syllables().parts} keyed={false}>
        {(part, index) => (
          <>
            <Show when={index > 0}>
              <span class={styles.dot} aria-hidden="true">
                ·
              </span>
            </Show>
            <Show when={index === syllables().stress} fallback={<span>{part()}</span>}>
              <strong class={styles.stress}>{part()}</strong>
            </Show>
          </>
        )}
      </For>
    </span>
  );
}

/**
 * The tutor types the split ("li-brar-y") and taps a chip to stress it. The text
 * stays the one source of truth: a tap rewrites it with the stress mark.
 */
export function SyllablesField(props: { value: string; tone: Tone; onInput: (value: string) => void }) {
  const syllables = createMemo(() => parseSyllables(props.value));
  const stress = (index: number) =>
    props.onInput(
      formatSyllables({ ...syllables(), stress: syllables().stress === index ? null : index }, "-"),
    );
  return (
    <div class="stack-sm">
      <Field label="Syllables">
        <Input
          maxlength={MAX_SYLLABLES_LENGTH}
          placeholder="li-brar-y"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          value={props.value}
          onValueChange={(value) => props.onInput(value)}
        />
      </Field>
      <Show when={syllables().parts.length > 1}>
        <div class="row wrap" aria-label="Stressed syllable">
          <For each={syllables().parts} keyed={false}>
            {(part, index) => (
              <Chip tone={props.tone} pressed={syllables().stress === index} onClick={() => stress(index)}>
                {part()}
              </Chip>
            )}
          </For>
          <span class="muted small-print">Tap the stressed syllable.</span>
        </div>
      </Show>
    </div>
  );
}
