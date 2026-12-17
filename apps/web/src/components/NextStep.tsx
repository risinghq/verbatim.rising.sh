import { Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useAccount } from "../lib/account";
import { createPoll } from "../lib/data";
import { createExtensionStatus } from "../lib/extension";
import { firstName, PARTNER_POLL_MS, SETUP } from "../setup/shared";

type Props = {
  hasPlan: boolean;
  hasRecording: boolean;
  planning: boolean;
  onPlan: () => void;
};

/** The one thing that stands between the pair and a recorded lesson, or nothing once they have one. */
export function NextStep(props: Props) {
  const { me, reload } = useAccount();
  const partner = () => firstName(me().partner?.name ?? "your partner");
  // The partner answers on their own page, so the waiting panel asks again until they say yes.
  createPoll(reload, () =>
    me().recordingConsent === "yes" && me().partner && me().partner?.recordingConsent !== "yes"
      ? PARTNER_POLL_MS
      : null,
  );
  const PlanButton = () => (
    <div>
      <button type="button" class="button primary" disabled={props.planning} onClick={() => props.onPlan()}>
        Plan a lesson
      </button>
    </div>
  );

  return (
    <Switch>
      <Match when={!me().partner}>
        <Panel title="You have no partner">
          <p class="muted">
            Your past lessons stay below to read. Pair with someone to plan and record new ones.
          </p>
          <div>
            <a href={SETUP.start} class="button primary">
              Find a partner
            </a>
          </div>
        </Panel>
      </Match>
      <Match when={me().recordingConsent === null}>
        <Panel title="Recording is off">
          <p class="muted">Verbatim records your lessons only after you and {partner()} have both agreed.</p>
          <div>
            <a href={SETUP.recording} class="button primary">
              Agree to recording
            </a>
          </div>
        </Panel>
      </Match>
      <Match when={me().recordingConsent === "no"}>
        <Panel title="You said no to recording">
          <p class="muted">
            Verbatim records nothing while either of you says no. {partner()} sees your answer.
          </p>
          <div>
            <a href={SETUP.recording} class="button">
              Change your answer
            </a>
          </div>
        </Panel>
      </Match>
      <Match when={me().partner?.recordingConsent === "no"}>
        <Panel title={`${partner()} said no to recording`}>
          <p class="muted">
            Nothing is recorded until {partner()} changes their answer in Settings.
            {!props.hasPlan && " You can still plan your lessons."}
          </p>
          <Show when={!props.hasPlan}>
            <PlanButton />
          </Show>
        </Panel>
      </Match>
      <Match when={me().partner?.recordingConsent !== "yes"}>
        <Panel title={`Waiting for ${partner()} to agree to recording`}>
          <p class="muted">
            {partner()} answers on their own Verbatim page.
            {!props.hasPlan && " You can plan your first lesson meanwhile."}
          </p>
          <Show when={!props.hasPlan}>
            <PlanButton />
          </Show>
        </Panel>
      </Match>
      <Match when={!props.hasRecording && !props.hasPlan}>
        <Panel title="Plan your first lesson">
          <p class="muted">Write what you want to talk about. The next recording picks it up.</p>
          <PlanButton />
        </Panel>
      </Match>
      <Match when={!props.hasRecording}>
        <RecordStep partner={partner()} />
      </Match>
    </Switch>
  );
}

function RecordStep(props: { partner: string }) {
  const { me } = useAccount();
  const { status } = createExtensionStatus();
  const linked = () => {
    const answer = status();
    return answer?.ok === true && answer.connected && answer.account === me().email;
  };
  return (
    <Panel title="Record your first lesson">
      <p class="muted">
        Open the Meet call with {props.partner}, turn on captions, and click the Verbatim button in Chrome's
        toolbar or press Alt+Shift+V.
      </p>
      <Show when={status()}>
        <p class="small-print">
          <Show
            when={linked()}
            fallback={<a href={SETUP.extension}>Set up the extension on this computer</a>}
          >
            <a href="/connect">Trouble connecting?</a>
          </Show>
        </p>
      </Show>
    </Panel>
  );
}

function Panel(props: { title: string; children: JSX.Element }) {
  return (
    <section class="panel stack-sm" aria-labelledby="next-step-title">
      <h2 id="next-step-title">{props.title}</h2>
      {props.children}
    </section>
  );
}
