import { createEffect, Match, Show, Switch } from "solid-js";
import { useNavigate } from "@solidjs/router";
import type { Me } from "@verbatim/contract";
import { InstallSteps } from "../components/InstallSteps";
import { setConsent } from "../data/account";
import { useAccount } from "../lib/account";
import { createPoll, createTask } from "../lib/data";
import { allowMicrophone, createExtensionStatus, linkExtension } from "../lib/extension";
import { ErrorText } from "../ui";
import { Back, firstName, Question, SETUP } from "./shared";

/** How often the microphone page asks the extension whether Chrome's prompt was answered. */
const MICROPHONE_POLL_MS = 2000;

const partnerName = (me: Me) => firstName(me.partner?.name ?? "your partner");

export function RecordingPage() {
  const { me, reload } = useAccount();
  const navigate = useNavigate();
  const save = createTask();
  const partner = () => partnerName(me());

  const answer = (choice: "yes" | "no") => {
    const next = choice === "yes" ? SETUP.extension : "/";
    if (choice === me().recordingConsent) {
      navigate(next);
      return;
    }
    void save.run(
      () => setConsent(choice),
      () => {
        reload();
        navigate(next);
      },
    );
  };

  return (
    <Question<"yes" | "no">
      title={`Can Verbatim record your lessons with ${partner()}?`}
      hint={
        <>
          Verbatim records a Meet call only when you and {partner()} have both said yes. {partner()} sees your
          answer, and you can change it in Settings. <a href="/privacy">How recordings are kept</a>
        </>
      }
      missing="Choose whether Verbatim can record your lessons."
      options={[
        { value: "yes", label: "Yes, record our lessons" },
        { value: "no", label: "No, do not record" },
      ]}
      initial={me().recordingConsent ?? undefined}
      task={save}
      onAnswer={answer}
    />
  );
}

/** Whether this browser's extension is installed, and linked to this account. */
function createExtension() {
  const { me } = useAccount();
  const { status, check } = createExtensionStatus();
  const found = () => {
    const answer = status();
    return answer?.ok ? answer : null;
  };
  return {
    check,
    known: () => status() !== null,
    installed: () => found() !== null,
    linked: () => found()?.connected === true && found()?.account === me().email,
    microphone: () => found()?.microphone ?? null,
    prompting: () => found()?.microphonePrompt === true,
  };
}

/**
 * Connects a found extension without a click, then moves on to the microphone.
 * The address is replaced, so Back from the next page does not bounce here.
 */
export function ExtensionPage() {
  const { me } = useAccount();
  const navigate = useNavigate();
  const extension = createExtension();
  const connect = createTask();

  const link = () =>
    connect.run(async () => {
      const reply = await linkExtension(me().email);
      if (!reply.ok) throw new Error(reply.error);
    }, extension.check);

  // One attempt by itself, so a refusal does not issue token after token.
  let tried = false;
  createEffect(
    () => extension.installed() && !extension.linked(),
    (ready) => {
      if (!ready || tried) return;
      tried = true;
      void link();
    },
  );
  createEffect(extension.linked, (linked) => {
    if (linked) navigate(SETUP.microphone, { replace: true });
  });

  return (
    <>
      <Back href={SETUP.recording} />
      <div class="stack-sm">
        <h1>Add the extension to Chrome</h1>
        <p class="muted">
          Verbatim records the call through a Chrome extension. Only the person who starts the recording needs
          it.
        </p>
      </div>
      <Switch fallback={<p class="muted">Connecting…</p>}>
        <Match when={!extension.known()}>
          <p class="muted">Looking for the extension…</p>
        </Match>
        <Match when={!extension.installed()}>
          <div class="stack">
            <InstallSteps />
            <p class="waiting muted small-print" aria-live="polite">
              Waiting for the extension…
            </p>
          </div>
        </Match>
        <Match when={connect.error()}>
          <div class="stack-sm">
            <ErrorText>{connect.error()}</ErrorText>
            <div>
              <button type="button" class="button primary large" onClick={() => void link()}>
                Try again
              </button>
            </div>
          </div>
        </Match>
      </Switch>
      <p>
        <a href="/">Skip for now</a>
      </p>
    </>
  );
}

export function MicrophonePage() {
  const { me } = useAccount();
  const navigate = useNavigate();
  const extension = createExtension();
  const allow = createTask();

  // Chrome's prompt is answered in the extension's own tab, which closes
  // without giving this tab focus, so the answer is fetched on a timer.
  createPoll(extension.check, () =>
    extension.installed() && extension.microphone() !== "granted" ? MICROPHONE_POLL_MS : null,
  );

  createEffect(
    () => extension.known() && !extension.linked(),
    (unlinked) => {
      if (unlinked) navigate(SETUP.extension, { replace: true });
    },
  );

  return (
    <Show when={extension.installed()} fallback={<p class="muted">Looking for the extension…</p>}>
      <Back href={SETUP.recording} />
      <div class="stack-sm">
        <h1>Allow the microphone</h1>
        <p class="muted">
          Without it, the recording holds {partnerName(me())}'s voice but not yours. Chrome asks once, in a
          tab the extension opens.
        </p>
      </div>
      <Show
        when={extension.microphone() !== "granted"}
        fallback={
          <>
            <p>The microphone is allowed. You are ready to record.</p>
            <div>
              <a href="/" class="button primary large">
                Go to your lessons
              </a>
            </div>
          </>
        }
      >
        <Show when={extension.microphone() === "denied"}>
          <p class="notice">
            Chrome blocked it. Allow it in the tab that opens, from the icon in its address bar.
          </p>
        </Show>
        <Show when={extension.prompting() && extension.microphone() !== "denied"}>
          <p class="notice">Chrome is asking in the Verbatim tab. Answer it there.</p>
        </Show>
        <ErrorText>{allow.error()}</ErrorText>
        <div class="row wrap">
          <button
            type="button"
            class="button primary large"
            disabled={allow.busy()}
            onClick={() =>
              void allow.run(async () => {
                const reply = await allowMicrophone();
                if (!reply.ok) throw new Error(reply.error);
              }, extension.check)
            }
          >
            {extension.prompting() ? "Show Chrome's prompt" : "Allow microphone"}
          </button>
          <a href="/" class="button quiet large">
            Skip for now
          </a>
        </div>
      </Show>
    </Show>
  );
}
