import { createSignal } from "solid-js";

const SHOWN_MS = 2000;

/**
 * Safari allows a clipboard write only inside the click, so text still on its way is handed
 * over as a promise. Waiting on both reports the text's own failure, not the clipboard's.
 */
async function writePending(text: Promise<string>) {
  const blob = text.then((value) => new Blob([value], { type: "text/plain" }));
  await Promise.all([text, navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })])]);
}

/** Copies text, and says so for a moment. */
export function createCopy() {
  const [copied, setCopied] = createSignal(false);
  const copy = async (text: string | Promise<string>) => {
    await (typeof text === "string" ? navigator.clipboard.writeText(text) : writePending(text));
    setCopied(true);
    setTimeout(() => setCopied(false), SHOWN_MS);
  };
  return { copied, copy };
}
