import { createSignal, Show } from "solid-js";
import { MAX_NAME_LENGTH } from "@verbatim/contract";
import { leavePartner, rename } from "../../data/account";
import { useAccount } from "../../lib/account";
import { createTask } from "../../lib/data";
import { Avatar, ErrorText, PageHeader } from "../../ui";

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
    <section class="panel stack-sm">
      <h2>Profile</h2>
      <div class="profile">
        <Avatar name={me().name} picture={me().picture} large />
        <span class="stack-sm">
          <span>
            {me().email} <span class="muted">· {me().role === "tutor" ? "Tutor" : "Student"}</span>
          </span>
          <span class="muted small-print">Your photo comes from your Google account.</span>
        </span>
      </div>
      <form class="stack-sm" onSubmit={save}>
        <label class="field">
          <span>Name</span>
          <input
            class="input"
            value={name()}
            maxlength={MAX_NAME_LENGTH}
            autocomplete="name"
            aria-describedby="name-hint"
            onInput={(event) => setName(event.currentTarget.value)}
          />
        </label>
        <p class="muted small-print" id="name-hint">
          Your partner sees this name in the room and on each transcript line.
        </p>
        <ErrorText>{saving.error()}</ErrorText>
        <div class="row">
          <button type="submit" class="button" disabled={saving.busy() || name().trim() === me().name}>
            Save name
          </button>
        </div>
      </form>
      <form method="post" action="/logout">
        <button type="submit" class="button quiet">
          Sign out
        </button>
      </form>
    </section>
  );
}

function Partner() {
  const { me, reload } = useAccount();
  const [confirming, setConfirming] = createSignal(false);
  const leaving = createTask();

  return (
    <section class="panel stack-sm">
      <h2>Partner</h2>
      <Show
        when={me().partner}
        fallback={
          <>
            <p class="muted">You have no partner. Your past lessons stay here to read.</p>
            <div>
              <a href="/setup" class="button primary">
                Find a partner
              </a>
            </div>
          </>
        }
      >
        {(partner) => (
          <>
            <div class="profile">
              <Avatar name={partner().name} picture={partner().picture} />
              <span>
                {me().role === "tutor" ? "You tutor" : "You learn with"} <strong>{partner().name}</strong>.
              </span>
            </div>
            <Show
              when={confirming()}
              fallback={
                <div>
                  <button type="button" class="button" onClick={() => setConfirming(true)}>
                    Leave partner
                  </button>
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
                  <button
                    type="button"
                    class="button danger"
                    disabled={leaving.busy()}
                    onClick={() => void leaving.run(leavePartner, reload)}
                  >
                    Leave {partner().name}
                  </button>
                  <button type="button" class="button quiet" onClick={() => setConfirming(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            </Show>
          </>
        )}
      </Show>
    </section>
  );
}
