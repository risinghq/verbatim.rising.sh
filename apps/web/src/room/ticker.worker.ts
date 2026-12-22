/**
 * Ticks for the page. A tab in the background, such as ours while the lesson's
 * call is in another tab, has its own timers slowed to one a second and later
 * one a minute. A worker's timers keep their pace.
 */
self.addEventListener("message", (event: MessageEvent<number>) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage takes no target origin
  setInterval(() => self.postMessage(null), event.data);
});
