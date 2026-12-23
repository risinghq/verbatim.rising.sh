import { omit } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "quiet" | "danger" | "quiet-danger" | "recording";

type Look = { variant?: ButtonVariant; size?: "small" | "large"; class?: JSX.ClassValue };

const VARIANTS: Record<ButtonVariant, (string | undefined)[]> = {
  primary: [styles.primary],
  quiet: [styles.quiet],
  danger: [styles.danger],
  "quiet-danger": [styles.quiet, styles.danger],
  recording: [styles.recording],
};

const look = ({ variant, size, class: own }: Look) => [
  styles.button,
  variant && VARIANTS[variant],
  size && styles[size],
  own,
];

export function Button(props: Look & JSX.ButtonHTMLAttributes<HTMLButtonElement>) {
  const rest = omit(props, "variant", "size", "class");
  return <button type="button" {...rest} class={look(props)} />;
}

export function LinkButton(props: Look & JSX.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const rest = omit(props, "variant", "size", "class");
  return <a {...rest} class={look(props)} />;
}
