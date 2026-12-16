import { onSettled } from "solid-js";

function typingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/**
 * Page shortcuts. A key typed into a field, or pressed with a modifier, stays
 * with the browser. The handler returns true when it used the key.
 */
export function createKeys(handle: (key: string) => boolean): void {
  const onKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey || typingInField(event.target)) return;
    // A focused button already answers space and enter.
    if ((event.key === " " || event.key === "Enter") && event.target instanceof HTMLButtonElement) return;
    if (handle(event.key)) event.preventDefault();
  };
  onSettled(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
}
