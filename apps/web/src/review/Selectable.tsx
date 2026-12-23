import { createSignal, onSettled, Show } from "solid-js";
import { type JSX, Portal } from "@solidjs/web";
import { type Picked, pickedIn } from "../lib/textRange";
import { Button } from "../ui/Button";
import styles from "./Selectable.module.css";

/** A tap clears the selection before its click arrives, so the button outlives the selection by this much. */
const CLEAR_MS = 300;

/**
 * Android draws its selection handles over the page, just under the selection, and they
 * take the taps meant for a button there.
 */
function endsLow(): boolean {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return false;
  return selection.getRangeAt(0).getBoundingClientRect().bottom > window.innerHeight / 2;
}

/**
 * Lines whose words can be selected. A mouse picks them on release. A long
 * press or a dragged handle on a phone never sends `mouseup`, and the person
 * may still be moving the handles, so touch gets a button to press when ready.
 */
export function Selectable(props: {
  /** The button's label for a selection, or null when nothing can be done with it. */
  label: (picked: Picked) => string | null;
  onPick: (picked: Picked) => void;
  children: JSX.Element;
}) {
  const [touched, setTouched] = createSignal<Picked | null>(null);
  const [atTop, setAtTop] = createSignal(false);
  let container!: HTMLDivElement;
  let byTouch = false;

  const pick = (picked: Picked) => {
    setTouched(null);
    window.getSelection()?.removeAllRanges();
    props.onPick(picked);
  };
  const usable = () => {
    const picked = pickedIn(container);
    return picked && props.label(picked) !== null ? picked : null;
  };

  const pressed = (event: PointerEvent) => {
    byTouch = event.pointerType === "touch";
  };
  const scrolled = () => {
    if (touched()) setAtTop(endsLow());
  };

  onSettled(() => {
    let clearing: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(clearing);
      const picked = byTouch ? usable() : null;
      if (picked) {
        setTouched(picked);
        setAtTop(endsLow());
      } else clearing = setTimeout(() => setTouched(null), CLEAR_MS);
    };
    document.addEventListener("pointerdown", pressed, true);
    document.addEventListener("selectionchange", changed);
    document.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      clearTimeout(clearing);
      document.removeEventListener("pointerdown", pressed, true);
      document.removeEventListener("selectionchange", changed);
      document.removeEventListener("scroll", scrolled);
    };
  });

  return (
    <>
      <div
        ref={container}
        onMouseUp={() => {
          const picked = byTouch ? null : usable();
          if (picked) pick(picked);
        }}
      >
        {props.children}
      </div>
      <Show when={touched()}>
        {(picked) => (
          // The board is a size container, which can hold fixed elements inside its own box.
          <Portal>
            <Button
              variant="primary"
              class={styles.action}
              data-top={atTop() ? "true" : undefined}
              onClick={() => pick(picked())}
            >
              {props.label(picked())}
            </Button>
          </Portal>
        )}
      </Show>
    </>
  );
}
