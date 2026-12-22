import { useNavigate } from "@solidjs/router";
import { createMemo, createSignal, refresh, Show } from "solid-js";
import { endRoom, enterRoom, openLinkedCall, startCall, startRoomRecording } from "../data/rooms";
import { NoPartner } from "../components/NextStep";
import { CopyRoomLink, GuestLink, ROOM_POLL_MS } from "../components/RoomLink";
import { useAccount } from "../lib/account";
import { saveLivePiece } from "../lib/api";
import { createPoll, createRead, createTask } from "../lib/data";
import { Board } from "../room/Board";
import { type Call, createCall } from "../room/call";
import { canShare, createCapture, NO_SHARING } from "../room/capture";
import type { CallApp } from "../server/callLink";
import { ErrorText, PageHeader, Ready } from "../ui";

type Entry = { lessonId: string; authToken: string };
type LinkedCall = { lessonId: string; url: string; app: CallApp };

/**
 * The pair's lesson room. The lesson runs here, where the room records each
 * person's audio on its own track; in Google Meet, where a notes bot hears the
 * call; or in Zoom, where the tutor's browser does. The board holds the page in
 * all three.
 */
export default function RoomPage() {
  const { me } = useAccount();
  return (
    <Show
      when={me().partner}
      fallback={
        <>
          <PageHeader title={roomTitle(null)} />
          <NoPartner />
        </>
      }
    >
      <PairRoom />
    </Show>
  );
}

function PairRoom() {
  const call = createRead(() => openLinkedCall());
  const [entry, setEntry] = createSignal<Entry | null>(null);
  return (
    <Ready>
      <Show
        when={entry()}
        fallback={
          <Show when={call()} fallback={<StartScreen onEntered={setEntry} checkCall={() => refresh(call)} />}>
            {(linked) => (
              <Show when={linked().app === "zoom"} fallback={<MeetRoom call={linked()} />}>
                <ZoomRoom call={linked()} />
              </Show>
            )}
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

/** The ways into a lesson, with the recording notice for someone who has not agreed yet. */
function StartScreen(props: { onEntered: (entry: Entry) => void; checkCall: () => void }) {
  const { me, reload } = useAccount();
  const entering = createTask();
  const starting = createTask();
  const busy = () => entering.busy() || starting.busy();
  // Every way in records the lesson, so any of them counts as agreeing to the notice.
  const agrees = () => !me().seenRoomNotice;
  // The partner may open the room, or start a call elsewhere, while this screen waits.
  createPoll(
    () => {
      reload();
      props.checkCall();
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
  const start = (event: SubmitEvent) => {
    event.preventDefault();
    const url = String(new FormData(event.currentTarget as HTMLFormElement).get("call") ?? "");
    const accepts = agrees();
    void starting.run(
      () => startCall(url, accepts),
      () => {
        reload();
        props.checkCall();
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
            Verbatim transcribes the lesson, so you can see who said each line. In this room it also records
            the lesson, and you and your partner both keep the recording. From Google Meet and Zoom it keeps
            only the words.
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
        <form class="panel stack" onSubmit={start}>
          <label class="field">
            Or hold the lesson in Google Meet or Zoom
            <input
              class="input"
              type="url"
              name="call"
              required
              autocomplete="off"
              enterkeyhint="go"
              placeholder="Paste the link of the call"
            />
          </label>
          <p class="muted">
            In Meet, a notes bot named “Verbatim notes” asks to join. Let it in. In Zoom there is no bot: the
            tutor shares the call's audio from this page, in Chrome or Edge on a computer.
          </p>
          <p class="muted">
            To read along while you talk, turn on the captions of Meet or Zoom. Each person turns on their
            own.
          </p>
          <div class="row">
            <button type="submit" class="button" disabled={busy()}>
              Start with this link
            </button>
          </div>
          <ErrorText>{starting.error()}</ErrorText>
        </form>
      </Show>
    </>
  );
}

/**
 * Leaving a lesson for its page: `end` ends it first and tells the other
 * browser; `follow` leaves a lesson that someone else, or the bot, ended.
 * `before` sends what must reach the lesson while it is still open.
 */
function createEnd(
  lessonId: () => string,
  { before, announce }: { before?: () => Promise<void>; announce?: () => void } = {},
) {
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
      async () => {
        await before?.();
        return endRoom(lesson);
      },
      () => {
        announce?.();
        follow(lesson);
      },
    );
  };
  return { ending, end, follow };
}

/** Only the tutor ends a lesson. An ended lesson cannot be reopened, so it asks first. */
function EndButton(props: { busy: boolean; onEnd: () => void }) {
  const { me } = useAccount();
  const end = () => {
    if (window.confirm("End this lesson for both of you?")) props.onEnd();
  };
  return (
    <Show when={me().role === "tutor"}>
      <button type="button" class="button danger" disabled={props.busy} onClick={end}>
        End lesson
      </button>
    </Show>
  );
}

/**
 * A lesson in Google Meet. The bot records the call, so this page holds only the
 * board, which polls: no call here carries the other browser's announcements.
 */
function MeetRoom(props: { call: LinkedCall }) {
  const { me } = useAccount();
  const { ending, end, follow } = createEnd(() => props.call.lessonId);
  return (
    <>
      <PageHeader title={roomTitle(me().partner)}>
        <span class="rec-mark" title="The notes bot records this call">
          REC
        </span>
        <a class="button" href={props.call.url} target="_blank" rel="noopener">
          Open Meet
        </a>
        <EndButton busy={ending.busy()} onEnd={end} />
      </PageHeader>
      <ErrorText>{ending.error()}</ErrorText>
      <Board lessonId={props.call.lessonId} channel={undefined} onEnded={follow} />
    </>
  );
}

/**
 * A lesson in Zoom, which keeps notes bots out. The tutor's browser hears the
 * call instead: their microphone, and the call's audio they share with this page.
 */
function ZoomRoom(props: { call: LinkedCall }) {
  const { me } = useAccount();
  const capture = createCapture({
    own: (piece, agoMs) => saveLivePiece(props.call.lessonId, piece, agoMs),
    partner: (piece, agoMs) => saveLivePiece(props.call.lessonId, piece, agoMs, "partner"),
  });
  const { ending, end, follow } = createEnd(() => props.call.lessonId, { before: capture.finish });
  const partner = () => me().partner?.name ?? "your student";
  return (
    <>
      <PageHeader title={roomTitle(me().partner)}>
        <Show when={capture.state() === "on"}>
          <span class="rec-mark" title="This page hears the call">
            REC
          </span>
        </Show>
        <a class="button" href={props.call.url} target="_blank" rel="noopener">
          Open Zoom
        </a>
        <EndButton busy={ending.busy()} onEnd={end} />
      </PageHeader>
      <ErrorText>{ending.error()}</ErrorText>
      <Show when={me().role === "tutor"}>
        <section class="panel stack">
          <Show
            when={capture.state() === "on"}
            fallback={
              <Show when={canShare()} fallback={<p>{NO_SHARING}</p>}>
                <h2>Share the call's audio</h2>
                <ol class="steps">
                  <li>
                    <p>Open Zoom and join from your browser, not from the Zoom app.</p>
                  </li>
                  <li>
                    <p>Tell {partner()} that the lesson is transcribed. Zoom shows no sign of it.</p>
                  </li>
                  <li>
                    <p>
                      Come back here, press the button and choose the Zoom tab. Leave its audio switch on.
                    </p>
                  </li>
                </ol>
                <div class="row">
                  <button
                    type="button"
                    class="button primary"
                    disabled={capture.state() === "starting"}
                    onClick={capture.start}
                  >
                    Share the call's audio
                  </button>
                </div>
              </Show>
            }
          >
            <p>
              Hearing you and {partner()}. Keep this page open. Muting yourself in Zoom does not mute you
              here.
            </p>
            <div class="row">
              <button type="button" class="button" onClick={() => void capture.finish()}>
                Stop sharing
              </button>
            </div>
          </Show>
          <ErrorText>{capture.error()}</ErrorText>
        </section>
      </Show>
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
  const { ending, end, follow } = createEnd(() => props.entry.lessonId, {
    announce: () => call.channel()?.announce(),
  });

  return (
    <>
      <PageHeader title={roomTitle(me().partner)}>
        <Show when={call.channel()}>
          <span class="rec-mark" title="This room is being recorded">
            REC
          </span>
        </Show>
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
