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
    <section class="stack-sm">
      <h2 class="muted">Profile</h2>
      <Panel class="stack">
        <div class={styles.person}>
          <Avatar name={me().name} picture={me().picture} />
          <span class={styles.account}>
            <span class={styles.address}>{me().email}</span>
            <span class="muted">{me().role === "tutor" ? "Tutor" : "Student"}</span>
          </span>
          <form method="post" action="/logout">
            <Button type="submit">Sign out</Button>
          </form>
        </div>
        <form class="stack-sm" onSubmit={save}>
          <div class={styles.name}>
            <Field label="Name" grow>
              <input
                data-slot="input"
                value={name()}
                maxlength={MAX_NAME_LENGTH}
                autocomplete="name"
                aria-describedby="name-hint"
                onInput={(event) => setName(event.currentTarget.value)}
              />
            </Field>
            <Button
              type="submit"
              aria-label="Save name"
              disabled={saving.busy() || name().trim() === me().name}
            >
              Save
            </Button>
          </div>
          <p class="muted small-print" id="name-hint">
            Your partner sees this name in the room and on each transcript line.
          </p>
          <ErrorText>{saving.error()}</ErrorText>
        </form>
      </Panel>
    </section>
  );
}

function Partner() {
  const { me, reload } = useAccount();
  const [confirming, setConfirming] = createSignal(false);
  const leaving = createTask();

  return (
    <section class="stack-sm">
      <h2 class="muted">Partner</h2>
      <Panel class="stack">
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
              <div class={styles.person}>
                <Avatar name={partner().name} picture={partner().picture} />
                <span class={styles.account}>
                  <span class={styles.address}>{partner().name}</span>
                  <span class="muted">{me().role === "tutor" ? "Your student" : "Your tutor"}</span>
                </span>
                <Show when={!confirming()}>
                  <Button aria-label="Leave partner" onClick={() => setConfirming(true)}>
                    Leave
                  </Button>
                </Show>
              </div>
              <Show when={confirming()}>
                <div class="stack-sm">
                  <p>
                    Leave {partner().name}? You both keep your past lessons to read, but no one can add notes
                    to them. Lessons you planned and never held are deleted. {partner().name} sees that you
                    left.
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
    </section>
  );
}
