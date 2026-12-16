import { createSignal, For, refresh, Show } from "solid-js";
import { MAX_NAME_LENGTH } from "@verbatim/contract";
import {
  deleteAccount,
  leavePartner,
  rename,
  revokeToken,
  setConsent,
  tokens as loadTokens,
} from "../data/account";
import { useAccount } from "../lib/account";
import { EXPORT_URL } from "../lib/api";
import { createRead, createTask } from "../lib/data";
import { formatDateTime } from "../lib/format";
import { Avatar, ErrorText, PageHeader, Ready } from "../ui";

export default function SettingsPage() {
  const { me } = useAccount();
  return (
    <>
      <PageHeader title="Settings" />
      <div class="stack-lg">
        <Profile />
        <Partner />
        <Show when={me().partner}>
          <Consent />
        </Show>
        <Tokens />
        <YourData />
        <DeleteAccount />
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
          Use the name Google Meet shows for you. Verbatim matches the speaker of each caption by it.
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

function Consent() {
  const { me, reload } = useAccount();
  const saving = createTask();
  const agreed = () => me().recordingConsent === "yes";
  const partner = () => me().partner?.name ?? "Your partner";
  const partnerAnswer = () =>
    ({
      yes: `${partner()} has agreed.`,
      no: `${partner()} said no.`,
      none: `${partner()} has not answered yet.`,
    })[me().partner?.recordingConsent ?? "none"];

  const toggle = (event: Event & { currentTarget: HTMLInputElement }) => {
    // The box shows the saved answer, so it waits for the save.
    event.currentTarget.checked = agreed();
    void saving.run(() => setConsent(agreed() ? "no" : "yes"), reload);
  };

  return (
    <section class="panel stack-sm">
      <h2>Recording</h2>
      <label class="check">
        <input type="checkbox" checked={agreed()} disabled={saving.busy()} onChange={toggle} />
        <span>I agree that Meet calls with {partner()} are recorded, with their captions and audio.</span>
      </label>
      <p class="muted">
        {partnerAnswer()} A lesson is recorded only when both of you agree. Turning this off stops new
        recordings; past lessons stay. <a href="/privacy">How recordings are kept</a>
      </p>
      <ErrorText>{saving.error()}</ErrorText>
    </section>
  );
}

function Tokens() {
  const tokens = createRead(loadTokens);
  const revoking = createTask();

  return (
    <section class="panel stack-sm">
      <h2>Connected extensions</h2>
      <p class="muted">
        Each connection holds a token that records for you. Revoke one you no longer use.{" "}
        <a href="/connect">Connect this browser</a>.
      </p>
      <Ready>
        <Show when={tokens().length > 0} fallback={<p class="muted">No extension is connected.</p>}>
          <ul class="list">
            <For each={tokens()} keyed={(token) => token.id}>
              {(token) => (
                <li class="list-row">
                  <span class="list-main">
                    <strong>{token().name}</strong>
                    <span class="muted">
                      Connected {formatDateTime(token().createdAt)}
                      {token().lastUsedAt
                        ? ` · last used ${formatDateTime(token().lastUsedAt!)}`
                        : " · never used"}
                    </span>
                  </span>
                  <button
                    type="button"
                    class="button danger"
                    onClick={() =>
                      void revoking.run(
                        () => revokeToken(token().id),
                        () => refresh(tokens),
                      )
                    }
                  >
                    Revoke
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Ready>
      <ErrorText>{revoking.error()}</ErrorText>
    </section>
  );
}

function YourData() {
  return (
    <section class="panel stack-sm">
      <h2>Your data</h2>
      <p class="muted">
        One JSON file with your lessons, their agendas, transcripts and notes, your review cards and your
        takes. Recordings stay on the site to play.
      </p>
      <div>
        <a href={EXPORT_URL} class="button" download>
          Download your data
        </a>
      </div>
    </section>
  );
}

function DeleteAccount() {
  const { me } = useAccount();
  const [typed, setTyped] = createSignal("");
  const deleting = createTask();
  const matches = () => typed().trim().toLowerCase() === me().email;

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    void deleting.run(
      () => deleteAccount(typed()),
      () => location.assign("/"),
    );
  };

  return (
    <section class="panel stack-sm danger-zone">
      <h2>Delete account</h2>
      <p class="muted">
        This deletes your account now and cannot be undone. Your review cards, retries, practice takes and
        model recordings go with it.
        {me().partner || me().hasLessons
          ? ` Lessons you had with a partner stay with them, with your name shown as “Former ${me().role ?? "member"}”. Download your data first if you want a copy.`
          : ""}
      </p>
      <form class="stack-sm" onSubmit={submit}>
        <label class="field">
          <span>Type {me().email} to confirm</span>
          <input
            class="input"
            type="email"
            value={typed()}
            autocomplete="off"
            spellcheck="false"
            onInput={(event) => setTyped(event.currentTarget.value)}
          />
        </label>
        <ErrorText>{deleting.error()}</ErrorText>
        <div class="row">
          <button type="submit" class="button danger" disabled={deleting.busy() || !matches()}>
            Delete my account
          </button>
        </div>
      </form>
    </section>
  );
}
