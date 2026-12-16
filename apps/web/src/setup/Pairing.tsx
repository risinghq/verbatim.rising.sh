import { createMemo, createSignal, Errored, Loading, Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { Role } from "@verbatim/contract";
import { acceptInvite, createInvite, previewInvite, setRole } from "../data/account";
import { useAccount } from "../lib/account";
import { errorMessage } from "../lib/api";
import { createCopy } from "../lib/copy";
import { createPoll, createRead, createTask } from "../lib/data";
import { clearInvite, inviteLink } from "../lib/invite";
import { ErrorText, Ready } from "../ui";
import { Back, firstName, Question, SETUP } from "./shared";

const PAIR_POLL_MS = 4000;
const CODE_LENGTH = 6;

const otherRole = (role: Role): Role => (role === "tutor" ? "student" : "tutor");

/** Someone with a code takes the role opposite its owner, so only the inviter is asked for one. */
export function StartPage() {
  const navigate = useNavigate();
  return (
    <Question
      title="Has your tutor or student sent you an invite code?"
      missing="Choose whether you have an invite code."
      options={[
        { value: "code", label: "Yes, I have a code" },
        { value: "invite", label: "No, I will invite them" },
      ]}
      onAnswer={(answer) => navigate(answer === "code" ? SETUP.code : SETUP.role)}
    />
  );
}

export function CodePage() {
  const { me, reload } = useAccount();
  const [code, setCode] = createSignal("");
  const [invalid, setInvalid] = createSignal(false);
  const pair = createTask();
  const entered = () => code().trim();

  return (
    <>
      <Back href={me().role ? SETUP.invite : SETUP.start} />
      <form
        class="stack-lg"
        novalidate
        onSubmit={(event) => {
          event.preventDefault();
          if (entered().length === CODE_LENGTH) void pair.run(() => acceptInvite(entered()), reload);
          else setInvalid(true);
        }}
      >
        <div class="stack-sm">
          <h1>
            <label for="invite-code">Enter your invite code</label>
          </h1>
          <p class="muted" id="invite-code-hint">
            It has six letters and numbers. Your partner finds it on their Verbatim page.
          </p>
          <Show when={invalid() && entered().length !== CODE_LENGTH}>
            <ErrorText>Enter all six letters and numbers of the code.</ErrorText>
          </Show>
          <input
            id="invite-code"
            class="input code-input code-field"
            value={code()}
            onInput={(event) => setCode(event.currentTarget.value.toUpperCase())}
            maxlength={CODE_LENGTH + 2}
            aria-describedby="invite-code-hint"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
          />
        </div>
        <ErrorText>{pair.error()}</ErrorText>
        <div>
          <button type="submit" class="button primary large" disabled={pair.busy()}>
            Pair
          </button>
        </div>
      </form>
    </>
  );
}

export function RolePage() {
  const { reload } = useAccount();
  const save = createTask();
  return (
    <>
      <Back href={SETUP.start} />
      <Question<Role>
        title="Are you the tutor or the student?"
        hint="You cannot change this later."
        missing="Choose tutor or student."
        options={[
          { value: "tutor", label: "Tutor", hint: "You take notes during lessons and grade answers." },
          { value: "student", label: "Student", hint: "You practise and review your own lines." },
        ]}
        task={save}
        onAnswer={(role) => void save.run(() => setRole(role), reload)}
      />
    </>
  );
}

export function InvitePage() {
  const { me } = useAccount();
  const existing = createMemo(() => me().inviteCode);
  const code = createRead(async () => existing() ?? (await createInvite()).code);
  const partner = () => otherRole(me().role ?? "student");

  return (
    <>
      <div class="stack-sm">
        <h1>Invite your {partner()}</h1>
        <p class="muted">
          Send them this link. When they sign in with it, you are paired and this page moves on.
        </p>
      </div>
      <Ready>
        <InviteLink code={code()} />
      </Ready>
      <p class="muted small-print">
        Your {partner()} sent you a code instead? <a href={SETUP.code}>Enter their code</a>
      </p>
    </>
  );
}

/** Asks for the account again while it waits, so the page moves on once the partner accepts. */
function InviteLink(props: { code: string }) {
  const { reload } = useAccount();
  const { copied, copy } = createCopy();
  const link = () => inviteLink(props.code);
  createPoll(reload, () => PAIR_POLL_MS);

  return (
    <div class="stack-sm">
      <div class="invite-link">
        <input
          class="input"
          readonly
          value={link()}
          aria-label="Invite link"
          onFocus={(event) => event.currentTarget.select()}
        />
        <button type="button" class="button primary" onClick={() => void copy(link())}>
          {copied() ? "Copied" : "Copy link"}
        </button>
        <Show when={typeof navigator.share === "function"}>
          <button
            type="button"
            class="button"
            onClick={() => void navigator.share({ title: "Verbatim", url: link() }).catch(() => undefined)}
          >
            Share
          </button>
        </Show>
      </div>
      <p class="muted small-print">
        Or read them the code <span class="invite-code">{props.code}</span>
      </p>
      <p class="waiting muted small-print" aria-live="polite">
        Waiting for them to join…
      </p>
    </div>
  );
}

export function AcceptPage(props: { code: string }) {
  const { reload } = useAccount();
  const navigate = useNavigate();
  const preview = createRead(() => previewInvite(props.code));
  const name = () => firstName(preview().inviter.name);
  const accept = createTask();

  const skip = () => {
    clearInvite();
    navigate(SETUP.start, { replace: true });
  };
  const pair = () =>
    accept.run(
      () => acceptInvite(props.code),
      () => {
        navigate(SETUP.recording, { replace: true });
        reload();
        clearInvite();
      },
    );

  return (
    <Errored
      fallback={(cause) => (
        <>
          <ErrorText>{errorMessage(cause())}</ErrorText>
          <div>
            <button type="button" class="button" onClick={skip}>
              Continue without the invite
            </button>
          </div>
        </>
      )}
    >
      <Loading fallback={<p class="muted">Loading…</p>}>
        <div class="stack-sm">
          <h1>Pair with {name()}?</h1>
          <p class="muted">
            {preview().inviter.name} invited you to Verbatim as their {preview().role}. You will both see the
            lessons you record together, and nobody else will.
          </p>
        </div>
        <ErrorText>{accept.error()}</ErrorText>
        <div class="row wrap">
          <button
            type="button"
            class="button primary large"
            disabled={accept.busy()}
            onClick={() => void pair()}
          >
            Pair with {name()}
          </button>
          <button type="button" class="button quiet large" disabled={accept.busy()} onClick={skip}>
            Not now
          </button>
        </div>
      </Loading>
    </Errored>
  );
}
