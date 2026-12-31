import {
  Button as KitButton,
  type ButtonProps as KitButtonProps,
  LinkButton as KitLinkButton,
  type LinkButtonProps as KitLinkButtonProps,
} from "@risinghq/ui/solid/button";
import { omit } from "solid-js";
import type { JSX } from "@solidjs/web";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "quiet" | "danger" | "quiet-danger" | "recording";

type Look = { variant?: ButtonVariant; size?: "small" | "large"; class?: JSX.ClassValue };

/** The kit's variant for each of ours, and the class for what the kit does not have. */
const VARIANTS: Record<ButtonVariant, { kit?: KitButtonProps["variant"]; own?: string }> = {
  primary: { kit: "primary" },
  quiet: { kit: "ghost" },
  danger: { kit: "danger" },
  "quiet-danger": { kit: "ghost", own: styles.quietDanger },
  recording: { own: styles.recording },
};

const SIZES = { small: "sm", large: "lg" } as const;

const kitVariant = (look: Look) => look.variant && VARIANTS[look.variant].kit;
const kitSize = (look: Look) => look.size && SIZES[look.size];
const classOf = (look: Look) => [styles.button, look.variant && VARIANTS[look.variant].own, look.class];

export function Button(props: Look & Omit<KitButtonProps, keyof Look>) {
  const rest = omit(props, "variant", "size", "class");
  return <KitButton {...rest} variant={kitVariant(props)} size={kitSize(props)} class={classOf(props)} />;
}

export function LinkButton(props: Look & Omit<KitLinkButtonProps, keyof Look>) {
  const rest = omit(props, "variant", "size", "class");
  return <KitLinkButton {...rest} variant={kitVariant(props)} size={kitSize(props)} class={classOf(props)} />;
}
