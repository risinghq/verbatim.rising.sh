import { type Accessor, createEffect, createSignal } from "solid-js";
import { boardChannel } from "./boardChannel";
import type { BoardChannel } from "./boardFeed";
import { type Meeting, type SavePiece, startLiveLines } from "./liveLines";
import styles from "./call.module.css";

export type Call = { authToken: string; save: SavePiece; onJoined?: () => void };

/**
 * One browser's place in a room's call. It mounts in the stage node and leaves
 * with the page. `call` must keep its identity while the person stays: a new
 * value leaves the room and joins again.
 */
export function createCall(call: Accessor<Call | null>) {
  const [stage, setStage] = createSignal<HTMLDivElement>();
  const [channel, setChannel] = createSignal<BoardChannel>();
  const [error, setError] = createSignal<string>();
  const joining = () => !channel() && !error();

  // The SDK touches the camera and the DOM, so it loads only in the browser,
  // once there is a node to mount the meeting in.
  createEffect(
    () => ({ node: stage(), joined: call() }),
    ({ node, joined }) => {
      if (!node || !joined) return;
      let left = false;
      let leave: (() => Promise<unknown>) | undefined;
      setError(undefined);
      mountMeeting(node, joined).then(
        (meeting) => {
          const board = boardChannel(meeting);
          const stopLines = startLiveLines(meeting, joined.save, board.notify);
          leave = () => {
            stopLines();
            return meeting.leave();
          };
          if (left) void leave();
          else setChannel(board);
        },
        (cause: unknown) => {
          console.error("The call did not connect", cause);
          setError("The call could not connect. Check your connection, then reload the page.");
        },
      );
      return () => {
        left = true;
        setChannel(undefined);
        void leave?.();
      };
    },
  );

  return { setStage, channel, joining, error };
}

/**
 * Mounts the call as a strip of video tiles and the two toggles; the board holds
 * the page. Entering the room was the person's choice, so the room joins at
 * once, with no setup screen of its own.
 */
async function mountMeeting(node: HTMLDivElement, call: Call): Promise<Meeting> {
  const [{ default: RealtimeKitClient }, { defineCustomElements }] = await Promise.all([
    import("@cloudflare/realtimekit"),
    import("@cloudflare/realtimekit-ui/loader"),
  ]);
  await defineCustomElements();
  const meeting = await RealtimeKitClient.init({
    authToken: call.authToken,
    defaults: { audio: true, video: true },
  });
  if (call.onJoined) meeting.self.on("roomJoined", call.onJoined);
  const part = (tag: string) => {
    const element = document.createElement(tag) as HTMLElement & { meeting: Meeting };
    element.meeting = meeting;
    return element;
  };
  const grid = part("rtk-grid");
  grid.className = styles.grid ?? "";
  const controls = document.createElement("div");
  controls.className = styles.controls ?? "";
  controls.replaceChildren(part("rtk-mic-toggle"), part("rtk-camera-toggle"));
  node.replaceChildren(grid, part("rtk-participants-audio"), controls);
  await meeting.join();
  return meeting;
}
