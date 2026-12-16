import { createSignal } from "solid-js";

const SHOWN_MS = 2000;

/** Copies text, and says so for a moment. */
export function createCopy() {
  const [copied, setCopied] = createSignal(false);
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), SHOWN_MS);
  };
  return { copied, copy };
}
