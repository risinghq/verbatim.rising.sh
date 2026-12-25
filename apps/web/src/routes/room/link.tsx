import { useNavigate } from "@solidjs/router";
import { createSignal, Match, Show, Switch } from "solid-js";
import { NoPartner } from "../../components/NextStep";
import { RecordingNotice } from "../../components/RecordingNotice";
import { startCall } from "../../data/rooms";
import { useAccount } from "../../lib/account";
import { callApp } from "../../shared/callLink";
import { createTask } from "../../lib/data";
import { Button } from "../../ui/Button";
import { ErrorText } from "../../ui/ErrorText";
import { Field } from "../../ui/Field";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";

/** Starts a lesson held in Google Meet or Zoom. The room then holds its board. */
export default function LinkPage() {
  const { me } = useAccount();
  return (
    <>
      <PageHeader title="Google Meet or Zoom" back={{ href: "/room", label: "the room" }} />
      <Show when={me().partner} fallback={<NoPartner />}>
        <LinkForm />
      </Show>
    </>
  );
}

function LinkForm() {
  const { me, reload } = useAccount();
  const navigate = useNavigate();
  const starting = createTask();
  const [url, setUrl] = createSignal("");
  const app = () => callApp(url().trim());
  const start = (event: SubmitEvent) => {
    event.preventDefault();
    const link = url().trim();
    const accepts = !me().seenRoomNotice;
    void starting.run(
      () => startCall(link, accepts),
      () => {
        reload();
        navigate("/room");
      },
    );
  };

  return (
    <Panel as="form" class="stack" onSubmit={start}>
      <Field label="Link of the call">
        <input
          data-slot="input"
          type="url"
          required
          autocomplete="off"
          enterkeyhint="go"
          placeholder="https://meet.google.com/…"
          value={url()}
          onInput={(event) => setUrl(event.currentTarget.value)}
        />
      </Field>
      <Switch>
        <Match when={app() === "meet"}>
          <p class="muted">A notes bot named “Verbatim notes” asks to join the call. Let it in.</p>
        </Match>
        <Match when={app() === "zoom"}>
          <p class="muted">
            The tutor shares the call's audio from the next page, in Chrome or Edge on a computer.
          </p>
        </Match>
      </Switch>
      <Show when={app()}>
        <p class="muted">To read along while you talk, each of you can turn on the call's captions.</p>
      </Show>
      <RecordingNotice action="Starting the lesson" />
      <div class="row">
        <Button type="submit" variant="primary" disabled={starting.busy()}>
          Start the lesson
        </Button>
      </div>
      <ErrorText>{starting.error()}</ErrorText>
    </Panel>
  );
}
