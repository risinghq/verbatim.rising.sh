import { Match, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useAccount } from "../lib/account";
import { firstName } from "../lib/format";
import { SETUP } from "../setup/paths";
import { RoomLink } from "./RoomLink";
import { Button, LinkButton } from "../ui/Button";
import { Panel } from "../ui/Panel";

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
      <Button variant="primary" disabled={props.planning} onClick={() => props.onPlan()}>
        Plan a lesson
      </Button>
    </div>
  );

  return (
    <Switch>
      <Match when={!me().partner}>
        <NoPartner />
      </Match>
      <Match when={!props.hasRecording && !props.hasPlan}>
        <Step title="Plan your first lesson">
          <p class="muted">Write what you want to talk about. The next recording picks it up.</p>
          <PlanButton />
        </Step>
      </Match>
      <Match when={!props.hasRecording}>
        <RecordStep partner={partner()} />
      </Match>
    </Switch>
  );
}

export function NoPartner() {
  return (
    <Step title="You have no partner">
      <p class="muted">
        You can still read your past lessons. Pair with someone to plan and record new ones.
      </p>
      <div>
        <LinkButton href={SETUP.start} variant="primary">
          Find a partner
        </LinkButton>
      </div>
    </Step>
  );
}

function RecordStep(props: { partner: string }) {
  const { me } = useAccount();
  return (
    <Step title="Record your first lesson">
      <p class="muted">
        {me().roomOpen
          ? "Your lesson is open in the room."
          : `Open the room and ask ${props.partner} to open it too.`}{" "}
        The room records each of you on your own track.
      </p>
      <div>
        <RoomLink />
      </div>
    </Step>
  );
}

function Step(props: { title: string; children: JSX.Element }) {
  return (
    <Panel as="section" class="stack-sm" aria-labelledby="next-step-title">
      <h2 id="next-step-title">{props.title}</h2>
      {props.children}
    </Panel>
  );
}
