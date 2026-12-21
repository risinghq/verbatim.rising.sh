import { useNavigate } from "@solidjs/router";
import { createEffect, createSignal, refresh, Show } from "solid-js";
import { endRoom, enterRoom, openMeetCall, sendBot, startRoomRecording } from "../data/rooms";
import { CopyRoomLink, ROOM_POLL_MS } from "../components/RoomLink";
import { useAccount } from "../lib/account";
import { createPoll, createRead, createTask } from "../lib/data";
import { Board, type BoardChannel } from "../room/Board";
import { type Meeting, startLiveLines } from "../room/liveLines";
import { ErrorText, PageHeader, Ready } from "../ui";

type Entry = { lessonId: string; authToken: string };
type MeetCall = { lessonId: string; meetUrl: string };

/**
 * The pair's lesson room. The lesson runs either here, where the room records
 * each person's audio on its own track, or in Google Meet, where a notes bot
 * records the call. Either way the board holds the page.
 */
export default function RoomPage() {
  const call = createRead(() => openMeetCall());
  const [entry, setEntry] = createSignal<Entry | null>(null);
  return (
    <Ready>
      <Show
        when={entry()}
        fallback={
          <Show when={call()} fallback={<StartScreen onEntered={setEntry} checkMeet={() => refresh(call)} />}>
            {(meet) => <MeetRoom call={meet()} />}
          </Show>
        }
      >
        {(joined) => <VideoRoom entry={joined()} />}
      </Show>
    </Ready>
  );
}

function roomTitle(partner: { name: string } | null | undefined) {
  return partner ? `Lesson with ${partner.name}` : "Lesson room";
}

/** The two ways into a lesson, with the recording notice for someone who has not agreed yet. */
function StartScreen(props: { onEntered: (entry: Entry) => void; checkMeet: () => void }) {
  const { me, reload } = useAccount();
  const entering = createTask();
  const sending = createTask();
  const busy = () => entering.busy() || sending.busy();
  // Either way in records the lesson, so either one counts as agreeing to the notice.
  const agrees = () => !me().seenRoomNotice;
  // The partner may open the room, or send the bot to Meet, while this screen waits.
  createPoll(
    () => {
      reload();
      props.checkMeet();
    },
    () => (busy() ? null : ROOM_POLL_MS),
  );

  const enter = () => {
    const accepts = agrees();
    void entering.run(
      () => enterRoom(accepts),
      (joined) => {
        reload();
        props.onEntered(joined);
      },
    );
  };
  const send = (event: SubmitEvent) => {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget as HTMLFormElement).get("meet") ?? "");
    const accepts = agrees();
    void sending.run(
      () => sendBot(url, accepts),
      () => {
        reload();
        props.checkMeet();
      },
    );
  };

  return (
    <>
      <PageHeader title={roomTitle(me().partner)}>
        <CopyRoomLink />
      </PageHeader>
      <section class="panel stack">
        <Show when={me().roomOpen}>
          <p>Your lesson is open in the room.</p>
        </Show>
        <Show when={agrees()}>
          <h2>This lesson is recorded</h2>
          <p>
            Verbatim records the lesson and transcribes it, so your transcript shows who said each line. You
            and your partner both keep the recording.
          </p>
          <p>
            {me().roomOpen ? "Joining" : "Starting the lesson either way"} means you agree to be recorded. You
            see this once. <a href="/privacy">How recordings are kept</a>
          </p>
        </Show>
        <div class="row">
          <button type="button" class="button primary" disabled={busy()} onClick={enter}>
            {me().roomOpen ? "Join the lesson" : "Enter the room"}
          </button>
        </div>
        <ErrorText>{entering.error()}</ErrorText>
      </section>
      <Show when={!me().roomOpen}>
        <form class="panel stack" onSubmit={send}>
          <label class="field">
            Or hold the lesson in Google Meet
            <input
              class="input"
              type="url"
              name="meet"
              required
              autocomplete="off"
              enterkeyhint="go"
              placeholder="https://meet.google.com/abc-defg-hij"
            />
          </label>
          <p class="muted">A notes bot named “Verbatim notes” asks to join the call. Let it in from Meet.</p>
          <div class="row">
            <button type="submit" class="button" disabled={busy()}>
              Send the notes bot
            </button>
          </div>
          <ErrorText>{sending.error()}</ErrorText>
        </form>
      </Show>
    </>
  );
}

/**
 * Leaving a lesson for its page: `end` ends it first and tells the other
 * browser; `follow` leaves a lesson that someone else, or the bot, ended.
 */
function createEnd(lessonId: () => string, announce?: () => void) {
  const navigate = useNavigate();
  const { reload } = useAccount();
  const ending = createTask();
  const follow = (lesson: string) => {
    reload();
    navigate(`/lessons/${lesson}`);
  };
  const end = () => {
    const lesson = lessonId();
    void ending.run(
      () => endRoom(lesson),
      () => {
        announce?.();
        follow(lesson);
      },
    );
  };
  return { ending, end, follow };
}

/** Only the tutor ends a lesson. */
function EndButton(props: { busy: boolean; onEnd: () => void }) {
  const { me } = useAccount();
  return (
    <Show when={me().role === "tutor"}>
      <button type="button" class="button danger" disabled={props.busy} onClick={() => props.onEnd()}>
        End lesson
      </button>
    </Show>
  );
}

/**
 * A lesson in Google Meet. The bot records the call, so this page holds only the
 * board, which polls: no call here carries the other browser's announcements.
 */
function MeetRoom(props: { call: MeetCall }) {
  const { me } = useAccount();
  const { ending, end, follow } = createEnd(() => props.call.lessonId);
  return (
    <>
      <PageHeader title={roomTitle(me().partner)}>
        <span class="rec-mark" title="The notes bot records this call">
          REC
        </span>
        <a class="button" href={props.call.meetUrl} target="_blank" rel="noopener">
          Open Meet
        </a>
        <EndButton busy={ending.busy()} onEnd={end} />
      </PageHeader>
      <ErrorText>{ending.error()}</ErrorText>
      <Board lessonId={props.call.lessonId} channel={undefined} onEnded={follow} />
    </>
  );
}

/** A lesson in this room's own video call. */
function VideoRoom(props: { entry: Entry }) {
  const { me } = useAccount();
  const [stage, setStage] = createSignal<HTMLDivElement>();
  const [mountError, setMountError] = createSignal<string>();
  const [channel, setChannel] = createSignal<BoardChannel>();
  const { ending, end, follow } = createEnd(
    () => props.entry.lessonId,
    () => channel()?.announce(),
  );

  // The SDK touches the camera and the DOM, so it loads only in the browser,
  // once there is a node to mount the meeting in.
  createEffect(
    () => ({ node: stage(), joined: props.entry }),
    ({ node, joined }) => {
      if (!node) return;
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
      <PageHeader title={roomTitle(me().partner)}>
        <span class="rec-mark" title="This room is being recorded">
          REC
        </span>
        <CopyRoomLink />
        <EndButton busy={ending.busy()} onEnd={end} />
      </PageHeader>
      <ErrorText>{ending.error() ?? mountError()}</ErrorText>
      <div class="room">
        <div class="room-stage" ref={setStage} />
        <Board lessonId={props.entry.lessonId} channel={channel()} onEnded={follow} />
      </div>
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
