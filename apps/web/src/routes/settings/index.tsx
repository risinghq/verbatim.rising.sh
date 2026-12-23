import { createSignal, Show } from "solid-js";
import { MAX_NAME_LENGTH } from "../../shared/people";
import { leavePartner, rename } from "../../data/account";
import { useAccount } from "../../lib/account";
import { createTask } from "../../lib/data";
import { Avatar } from "../../ui/Avatar";
import { Button, LinkButton } from "../../ui/Button";
import { ErrorText } from "../../ui/ErrorText";
import { Field } from "../../ui/Field";
import { PageHeader } from "../../ui/PageHeader";
import { Panel } from "../../ui/Panel";
import styles from "./index.module.css";

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <div class="stack-lg">
        <Profile />
        <Partner />
        <p>
          <a class="line-link" href="/settings/data">
            Download your data or delete your account
          </a>
        </p>
      </div>
    </>
  );
}

function Profile() {
  const { me, reload } = useAccount();
  const [name, setName] = createSignal(() => me().name);
  const saving = createTask();

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    void saving.run(() => rename(name()), reload);
  };

  return (
    <Panel as="section" class="stack-sm">
      <h2>Profile</h2>
      <div class={styles.profile}>
        <Avatar name={me().name} picture={me().picture} large />
        <span class="stack-sm">
          <span>
            {me().email} <span class="muted">· {me().role === "tutor" ? "Tutor" : "Student"}</span>
          </span>
          <span class="muted small-print">Your photo comes from your Google account.</span>
        </span>
      </div>
      <form class="stack-sm" onSubmit={save}>
        <Field label="Name">
          <input
            value={name()}
            maxlength={MAX_NAME_LENGTH}
            autocomplete="name"
            aria-describedby="name-hint"
            onInput={(event) => setName(event.currentTarget.value)}
          />
        </Field>
        <p class="muted small-print" id="name-hint">
          Your partner sees this name in the room and on each transcript line.
        </p>
        <ErrorText>{saving.error()}</ErrorText>
        <div class="row">
          <Button type="submit" disabled={saving.busy() || name().trim() === me().name}>
            Save name
          </Button>
        </div>
      </form>
      <form method="post" action="/logout">
        <Button type="submit" variant="quiet">
          Sign out
        </Button>
      </form>
    </Panel>
  );
}

function Partner() {
  const { me, reload } = useAccount();
  const [confirming, setConfirming] = createSignal(false);
  const leaving = createTask();

  return (
    <Panel as="section" class="stack-sm">
      <h2>Partner</h2>
      <Show
        when={me().partner}
        fallback={
          <>
            <p class="muted">You have no partner. Your past lessons stay here to read.</p>
            <div>
              <LinkButton href="/setup" variant="primary">
                Find a partner
              </LinkButton>
            </div>
          </>
        }
      >
        {(partner) => (
          <>
            <div class={styles.profile}>
              <Avatar name={partner().name} picture={partner().picture} />
              <span>
                {me().role === "tutor" ? "You tutor" : "You learn with"} <strong>{partner().name}</strong>.
              </span>
            </div>
            <Show
              when={confirming()}
              fallback={
                <div>
                  <Button onClick={() => setConfirming(true)}>Leave partner</Button>
                </div>
              }
            >
              <div class="stack-sm">
                <p>
                  Leave {partner().name}? You both keep your past lessons to read, but no one can add notes to
                  them. Lessons you planned and never held are deleted. {partner().name} sees that you left.
                </p>
                <ErrorText>{leaving.error()}</ErrorText>
                <div class="row">
                  <Button
                    variant="danger"
                    disabled={leaving.busy()}
                    onClick={() => void leaving.run(leavePartner, reload)}
                  >
                    Leave {partner().name}
                  </Button>
                  <Button variant="quiet" onClick={() => setConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            </Show>
          </>
        )}
      </Show>
    </Panel>
  );
}
