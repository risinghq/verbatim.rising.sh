import { createSignal, onSettled, Show } from "solid-js";
import { type JSX, Portal } from "@solidjs/web";
import { type Picked, pickedIn } from "../lib/textRange";

/** A tap clears the selection before its click arrives, so the button outlives the selection by this much. */
const CLEAR_MS = 300;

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

  onSettled(() => {
    let clearing: ReturnType<typeof setTimeout> | undefined;
    const changed = () => {
      clearTimeout(clearing);
      const picked = byTouch ? usable() : null;
      if (picked) setTouched(picked);
      else clearing = setTimeout(() => setTouched(null), CLEAR_MS);
    };
    document.addEventListener("pointerdown", pressed, true);
    document.addEventListener("selectionchange", changed);
    return () => {
      clearTimeout(clearing);
      document.removeEventListener("pointerdown", pressed, true);
      document.removeEventListener("selectionchange", changed);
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
            <button type="button" class="button primary selection-action" onClick={() => pick(picked())}>
              {props.label(picked())}
            </button>
          </Portal>
        )}
      </Show>
    </>
  );
}
