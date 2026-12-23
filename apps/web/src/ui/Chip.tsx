import type { JSX } from "@solidjs/web";
import type { Tone } from "../lib/labels";
import styles from "./Chip.module.css";

type Props = {
  tone?: Tone;
  title?: string;
  disabled?: boolean;
  onClick: () => void;
  class?: JSX.ClassValue;
  children: JSX.Element;
};

/** A small button. It acts, or with `pressed` it stays on until the next press. */
export function Chip(props: Props & { pressed?: boolean }) {
  return (
    <button
      type="button"
      class={[styles.chip, props.class]}
      data-tone={props.tone}
      title={props.title}
      disabled={props.disabled}
      aria-pressed={props.pressed === undefined ? undefined : props.pressed ? "true" : "false"}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}

/** One answer of a radio group. */
export function RadioChip(props: Props & { checked: boolean }) {
  return (
    <button
      type="button"
      role="radio"
      class={[styles.chip, props.class]}
      data-tone={props.tone}
      title={props.title}
      disabled={props.disabled}
      aria-checked={props.checked ? "true" : "false"}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}
