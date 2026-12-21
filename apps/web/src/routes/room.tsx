import { useNavigate } from "@solidjs/router";
import { createEffect, createSignal, Show } from "solid-js";
import { endRoom, enterRoom, startRoomRecording } from "../data/rooms";
import { useAccount } from "../lib/account";
import { createTask } from "../lib/data";
import { Board, type BoardChannel } from "../room/Board";
import { type Meeting, startLiveLines } from "../room/liveLines";
import { ErrorText, PageHeader } from "../ui";

type Entry = { lessonId: string; authToken: string };

/**
 * The pair's lesson room. Entering it starts the lesson, and the room records
 * each person's audio on its own, so the transcript knows who said what.
 */
export default function RoomPage() {
  const { me, reload } = useAccount();
  const navigate = useNavigate();
  const [entry, setEntry] = createSignal<Entry | null>(null);
  const [stage, setStage] = createSignal<HTMLDivElement>();
  const [mountError, setMountError] = createSignal<string>();
  const [channel, setChannel] = createSignal<BoardChannel>();
  const entering = createTask();
  const ending = createTask();

  // Guards the auto-entry: the reload after a first entry flips
  // `seenRoomNotice`, and that must not enter a second time.
  let tried = false;
  const enter = (acceptsNotice: boolean) => {
    tried = true;
    void entering.run(
      () => enterRoom(acceptsNotice),
      (joined) => {
        setEntry(joined);
        if (acceptsNotice) reload();
      },
    );
  };
  // Someone who has read the notice already agreed, so the room opens at once.
  createEffect(
    () => me().seenRoomNotice,
    (seen) => {
      if (seen && !tried) enter(false);
    },
  );
  const end = () => {
    const lesson = entry()?.lessonId;
    if (lesson)
      void ending.run(
        () => endRoom(lesson),
        () => navigate(`/lessons/${lesson}`),
      );
  };

  // The SDK touches the camera and the DOM, so it loads only in the browser,
  // once there is a token and a node to mount the meeting in.
  createEffect(
    () => ({ node: stage(), joined: entry() }),
    ({ node, joined }) => {
      if (!node || !joined) return;
      let left = false;
      let leave: (() => Promise<unknown>) | undefined;
      setMountError(undefined);
      mountMeeting(node, joined).then(
        (meeting) => {
          const board = boardChannel(meeting);
          const stopLines = startLiveLines(meeting, joined.lessonId, board.notify);
          leave = () => {
            stopLines();
            return meeting.leave();
          };
          if (left) void leave();
          else setChannel(board);
        },
        (error: unknown) => setMountError(error instanceof Error ? error.message : "The room did not load."),
      );
      return () => {
        left = true;
        setChannel(undefined);
        void leave?.();
      };
    },
  );

  return (
    <>
      <PageHeader title={me().partner ? `Lesson with ${me().partner?.name}` : "Lesson room"}>
        <Show when={entry()}>
          <span class="rec-mark" title="This room is being recorded">
            REC
          </span>
          <button type="button" class="button danger" disabled={ending.busy()} onClick={end}>
            End lesson
          </button>
        </Show>
      </PageHeader>
      <Show
        when={entry()}
        fallback={
          <Show
            when={!me().seenRoomNotice}
            fallback={
              <section class="panel stack">
                <p>{entering.busy() ? "Opening the room…" : "The room did not open."}</p>
                <ErrorText>{entering.error()}</ErrorText>
                <Show when={entering.error()}>
                  <div class="row">
                    <button type="button" class="button" onClick={() => enter(false)}>
                      Try again
                    </button>
                  </div>
                </Show>
              </section>
            }
          >
            <section class="panel stack">
              <h2>This room records you</h2>
              <p>
                Verbatim records each of you on your own track and transcribes it, so your transcript shows
                who said each line. You and your partner both keep the recording.
              </p>
              <p>
                Entering the room means you agree to be recorded. You see this once.{" "}
                <a href="/privacy">How recordings are kept</a>
              </p>
              <div class="row">
                <button type="button" class="button" disabled={entering.busy()} onClick={() => enter(true)}>
                  Enter the room
                </button>
              </div>
              <ErrorText>{entering.error()}</ErrorText>
            </section>
          </Show>
        }
      >
        <ErrorText>{ending.error() ?? mountError()}</ErrorText>
        <div class="room">
          <div class="room-stage" ref={setStage} />
          <Show when={entry()}>{(joined) => <Board lessonId={joined().lessonId} channel={channel()} />}</Show>
        </div>
      </Show>
    </>
  );
}

/**
 * Mounts the call as a strip of video tiles and the two toggles; the board
 * holds the page. Entering the room was the person's choice, so the room joins
 * at once, with no setup screen of its own.
 */
async function mountMeeting(node: HTMLElement, entry: Entry): Promise<Meeting> {
  const [{ default: RealtimeKitClient }, { defineCustomElements }] = await Promise.all([
    import("@cloudflare/realtimekit"),
    import("@cloudflare/realtimekit-ui/loader"),
  ]);
  await defineCustomElements();
  const meeting = await RealtimeKitClient.init({
    authToken: entry.authToken,
    defaults: { audio: true, video: true },
  });
  meeting.self.on("roomJoined", () => void startRoomRecording(entry.lessonId));
  const part = (tag: string) => {
    const element = document.createElement(tag) as HTMLElement & { meeting: Meeting };
    element.meeting = meeting;
    return element;
  };
  const controls = document.createElement("div");
  controls.className = "room-controls";
  controls.replaceChildren(part("rtk-mic-toggle"), part("rtk-camera-toggle"));
  node.replaceChildren(part("rtk-grid"), part("rtk-participants-audio"), controls);
  await meeting.join();
  return meeting;
}

const BOARD_MESSAGE = "board";

/** The board's channel, plus `notify`, which tells this browser's board as well as the other's. */
type RoomChannel = BoardChannel & { notify: () => void };

function boardChannel(meeting: Meeting): RoomChannel {
  const here = new Set<() => void>();
  // A lost announcement costs one poll interval, so a failed send is not worth a message.
  const announce = () => void meeting.participants.broadcastMessage(BOARD_MESSAGE, {}).catch(() => undefined);
  return {
    announce,
    // A broadcast does not come back to its sender, so this browser's own changes go to `here`.
    notify: () => {
      for (const heard of here) heard();
      announce();
    },
    listen: (heard) => {
      const onMessage = ({ type }: { type: string }) => {
        if (type === BOARD_MESSAGE) heard();
      };
      here.add(heard);
      meeting.participants.on("broadcastedMessage", onMessage);
      return () => {
        here.delete(heard);
        meeting.participants.off("broadcastedMessage", onMessage);
      };
    },
  };
}
