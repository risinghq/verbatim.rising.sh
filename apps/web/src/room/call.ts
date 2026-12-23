import { type Accessor, createEffect, createSignal } from "solid-js";
import { boardChannel } from "./boardChannel";
import type { BoardChannel } from "./boardFeed";
import { type Meeting, type SavePiece, startLiveLines } from "./liveLines";

export type Call = { authToken: string; save: SavePiece; onJoined?: () => void };

/**
 * One browser's place in a room's call, which it leaves with the page. Entering
 * the room was the person's choice, so it joins at once, with no setup screen.
 * `call` must keep its identity while the person stays: a new value leaves the
 * room and joins again.
 */
export function createCall(call: Accessor<Call | null>) {
  const [meeting, setMeeting] = createSignal<Meeting>();
  const [channel, setChannel] = createSignal<BoardChannel>();
  const [error, setError] = createSignal<string>();
  let flush: (() => Promise<void>) | undefined;
  const joining = () => !channel() && !error();

  createEffect(call, (joined) => {
    if (!joined) return;
    let left = false;
    let leave: (() => Promise<unknown>) | undefined;
    setError(undefined);
    const show = (opened: Meeting) => {
      if (!left) setMeeting(opened);
    };
    connect(joined, show).then(
      (connected) => {
        const board = boardChannel(connected);
        const lines = startLiveLines(connected, joined.save, board.notify);
        leave = () => {
          lines.stop();
          return connected.leave();
        };
        if (left) void leave();
        else {
          flush = lines.flush;
          setChannel(board);
        }
      },
      (cause: unknown) => {
        console.error("The call did not connect", cause);
        setError("The call could not connect. Check your connection, then reload the page.");
      },
    );
    return () => {
      left = true;
      flush = undefined;
      setChannel(undefined);
      setMeeting(undefined);
      void leave?.();
    };
  });

  /** Sends what this person said up to now. */
  const flushLines = async () => flush?.();

  return { meeting, channel, joining, error, flushLines };
}

/** Joins the call, and shows it as soon as this person's own camera is there. */
async function connect(call: Call, show: (meeting: Meeting) => void): Promise<Meeting> {
  // The SDK touches the camera and the DOM, so it loads only in the browser.
  const { default: RealtimeKitClient } = await import("@cloudflare/realtimekit");
  const meeting = await RealtimeKitClient.init({
    authToken: call.authToken,
    defaults: { audio: true, video: true },
  });
  if (call.onJoined) meeting.self.on("roomJoined", call.onJoined);
  show(meeting);
  await meeting.join();
  return meeting;
}
