import { Match, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useAccount } from "../lib/account";
import { firstName, SETUP } from "../setup/shared";
import { RoomLink } from "./RoomLink";

type Props = {
  hasPlan: boolean;
  hasRecording: boolean;
  planning: boolean;
  onPlan: () => void;
};

/** The one thing that stands between the pair and a recorded lesson, or nothing once they have one. */
export function NextStep(props: Props) {
  const { me } = useAccount();
  const partner = () => firstName(me().partner?.name ?? "your partner");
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
        <NoPartner />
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

export function NoPartner() {
  return (
    <Panel title="You have no partner">
      <p class="muted">
        You can still read your past lessons. Pair with someone to plan and record new ones.
      </p>
      <div>
        <a href={SETUP.start} class="button primary">
          Find a partner
        </a>
      </div>
    </Panel>
  );
}

function RecordStep(props: { partner: string }) {
  const { me } = useAccount();
  return (
    <Panel title="Record your first lesson">
      <p class="muted">
        {me().roomOpen
          ? "Your lesson is open in the room."
          : `Open the lesson room and ask ${props.partner} to open it too.`}{" "}
        The room records each of you on your own track.
      </p>
      <div>
        <RoomLink />
      </div>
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
