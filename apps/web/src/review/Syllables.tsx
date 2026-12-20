import { For, Show, createMemo } from "solid-js";
import { formatSyllables, MAX_SYLLABLES_LENGTH, parseSyllables } from "@verbatim/contract";
import type { Tone } from "../lib/labels";

/** Syllables split by a muted dot, the stressed one bold in the note type's colour. */
export function SyllableMarks(props: { value: string; tone: Tone }) {
  const syllables = createMemo(() => parseSyllables(props.value));
  return (
    <span class="syllables" data-tone={props.tone}>
      <For each={syllables().parts} keyed={false}>
        {(part, index) => (
          <>
            <Show when={index > 0}>
              <span class="syllable-dot" aria-hidden="true">
                ·
              </span>
            </Show>
            <Show when={index === syllables().stress} fallback={<span>{part()}</span>}>
              <strong class="syllable-stress">{part()}</strong>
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
      <label class="field">
        <span>Syllables</span>
        <input
          class="input"
          maxlength={MAX_SYLLABLES_LENGTH}
          placeholder="li-brar-y"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          value={props.value}
          onInput={(event) => props.onInput(event.currentTarget.value)}
        />
      </label>
      <Show when={syllables().parts.length > 1}>
        <div class="row wrap" aria-label="Stressed syllable">
          <For each={syllables().parts} keyed={false}>
            {(part, index) => (
              <button
                type="button"
                class="chip"
                data-tone={props.tone}
                aria-pressed={syllables().stress === index ? "true" : "false"}
                onClick={() => stress(index)}
              >
                {part()}
              </button>
            )}
          </For>
          <span class="muted small-print">Tap the stressed syllable.</span>
        </div>
      </Show>
    </div>
  );
}
