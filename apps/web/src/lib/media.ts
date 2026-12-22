import { createSignal, onSettled } from "solid-js";

/** Whether the media query matches now. False until the page is in a browser. */
export function createMedia(query: string): () => boolean {
  const [matches, setMatches] = createSignal(false);
  onSettled(() => {
    const media = window.matchMedia(query);
    const update = () => void setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  });
  return matches;
}
