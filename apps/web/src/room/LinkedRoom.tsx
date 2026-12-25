import { Show } from "solid-js";
import { useAccount } from "../lib/account";
import { saveLivePiece } from "../lib/api";
import type { CallApp } from "../shared/callLink";
import { Button, LinkButton } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { PageHeader } from "../ui/PageHeader";
import { Panel } from "../ui/Panel";
import { RecMark } from "../ui/RecMark";
import { Steps } from "../ui/Steps";
import { Board } from "./Board";
import { canShare, createCapture, NO_SHARING } from "./capture";
import { createEnd, EndButton } from "./leave";
import { callTitle } from "./title";

type LinkedCall = { lessonId: string; url: string; app: CallApp };

export function LinkedRoom(props: { call: LinkedCall }) {
  return (
    <Show when={props.call.app === "zoom"} fallback={<MeetRoom call={props.call} />}>
      <ZoomRoom call={props.call} />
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
      <PageHeader
        title={callTitle(me().partner)}
        mark={<RecMark title="The notes bot records this call" />}
        oneLine
        wide
      >
        <LinkButton href={props.call.url} target="_blank" rel="noopener">
          Open Meet
        </LinkButton>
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
      <PageHeader
        title={callTitle(me().partner)}
        mark={
          <Show when={capture.state() === "on"}>
            <RecMark title="This page hears the call" />
          </Show>
        }
        oneLine
        wide
      >
        <LinkButton href={props.call.url} target="_blank" rel="noopener">
          Open Zoom
        </LinkButton>
        <EndButton busy={ending.busy()} onEnd={end} />
      </PageHeader>
      <ErrorText>{ending.error()}</ErrorText>
      <Show when={me().role === "tutor"}>
        <Panel as="section" class="stack">
          <Show
            when={capture.state() === "on"}
            fallback={
              <Show when={canShare()} fallback={<p>{NO_SHARING}</p>}>
                <h2>Share the call's audio</h2>
                <Steps>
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
                </Steps>
                <div class="row">
                  <Button variant="primary" disabled={capture.state() === "starting"} onClick={capture.start}>
                    Share the call's audio
                  </Button>
                </div>
              </Show>
            }
          >
            <p>
              Hearing you and {partner()}. Keep this page open. Muting yourself in Zoom does not mute you
              here.
            </p>
            <div class="row">
              <Button onClick={() => void capture.finish()}>Stop sharing</Button>
            </div>
          </Show>
          <ErrorText>{capture.error()}</ErrorText>
        </Panel>
      </Show>
      <Board lessonId={props.call.lessonId} channel={undefined} onEnded={follow} />
    </>
  );
}
