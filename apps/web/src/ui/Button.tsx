import { omit } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "quiet" | "danger" | "quiet-danger" | "recording";

type Look = { variant?: ButtonVariant; size?: "small" | "large"; class?: JSX.ClassValue };

/** The kit's variant for each of ours, and the class for what the kit does not have. */
const VARIANTS: Record<ButtonVariant, { kit?: string; own?: string }> = {
  primary: { kit: "primary" },
  quiet: { kit: "ghost" },
  danger: { kit: "danger" },
  "quiet-danger": { kit: "ghost", own: styles.quietDanger },
  recording: { own: styles.recording },
};

const SIZES = { small: "sm", large: "lg" };

const look = ({ variant, size, class: own }: Look) => ({
  "data-slot": "button",
  "data-variant": variant && VARIANTS[variant].kit,
  "data-size": size && SIZES[size],
  class: [styles.button, variant && VARIANTS[variant].own, own],
});

export function Button(props: Look & JSX.ButtonHTMLAttributes<HTMLButtonElement>) {
  const rest = omit(props, "variant", "size", "class");
  return <button type="button" {...rest} {...look(props)} />;
}

export function LinkButton(props: Look & JSX.AnchorHTMLAttributes<HTMLAnchorElement>) {
  const rest = omit(props, "variant", "size", "class");
  return <a {...rest} {...look(props)} />;
}
