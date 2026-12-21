import { type Accessor, createEffect } from "solid-js";
import { createPoll } from "../lib/data";

/** How the board tells the other browsers that it changed, and hears the same. */
export type BoardChannel = {
  announce: () => void;
  /** Calls `heard` on each change another side announces; returns the unsubscribe. */
  listen: (heard: () => void) => () => void;
};

/** A missed announcement (a reconnect, a tab asleep) heals on this poll. */
const BOARD_POLL_MS = 15_000;
/** With no channel (a lesson in Google Meet, or a call still joining) the poll is the only news. */
const UNANNOUNCED_POLL_MS = 3_000;

/** Calls `reload` when the board changes in another browser. */
export function createBoardFeed(channel: Accessor<BoardChannel | undefined>, reload: () => void) {
  createPoll(reload, () => (channel() ? BOARD_POLL_MS : UNANNOUNCED_POLL_MS));
  createEffect(channel, (open) => open?.listen(reload));
}
