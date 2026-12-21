import { useNavigate } from "@solidjs/router";
import { createMemo, createSignal, refresh, Show } from "solid-js";
import { endRoom, enterRoom, openMeetCall, sendBot, startRoomRecording } from "../data/rooms";
import { CopyRoomLink, GuestLink, ROOM_POLL_MS } from "../components/RoomLink";
import { useAccount } from "../lib/account";
import { saveLivePiece } from "../lib/api";
import { createPoll, createRead, createTask } from "../lib/data";
import { Board } from "../room/Board";
import { type Call, createCall } from "../room/call";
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
  const call = createCall(
    createMemo((): Call => {
      const { lessonId, authToken } = props.entry;
      return {
        authToken,
        save: (piece, agoMs) => saveLivePiece(lessonId, piece, agoMs),
        onJoined: () => void startRoomRecording(lessonId),
      };
    }),
  );
  const { ending, end, follow } = createEnd(
    () => props.entry.lessonId,
    () => call.channel()?.announce(),
  );

  return (
    <>
      <PageHeader title={roomTitle(me().partner)}>
        <span class="rec-mark" title="This room is being recorded">
          REC
        </span>
        <CopyRoomLink />
        <GuestLink lessonId={props.entry.lessonId} />
        <EndButton busy={ending.busy()} onEnd={end} />
      </PageHeader>
      <ErrorText>{ending.error() ?? call.error()}</ErrorText>
      <div class="room">
        <div class="room-stage" ref={call.setStage} />
        <Board lessonId={props.entry.lessonId} channel={call.channel()} onEnded={follow} />
      </div>
    </>
  );
}
