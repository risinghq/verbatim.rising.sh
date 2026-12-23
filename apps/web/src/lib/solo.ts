let current: HTMLMediaElement | undefined;

/** Call before playing a recording: it pauses the last one, so two never sound at once. */
export function playAlone(element: HTMLMediaElement) {
  if (current !== element) current?.pause();
  current = element;
}
