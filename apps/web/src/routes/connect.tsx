import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import { InstallSteps } from "../components/InstallSteps";
import { useAccount } from "../lib/account";
import { errorMessage } from "../lib/api";
import { linkExtension, pingExtension } from "../lib/extension";
import { ErrorText, PageHeader } from "../ui";

type State =
  | { step: "checking" }
  | { step: "missing" }
  | { step: "connecting" }
  | { step: "connected"; version: string }
  | { step: "failed"; error: string };

/**
 * The extension opens this page when it has no working token, so a present
 * extension is connected without a click. The extension closes the tab after.
 */
export default function ConnectPage() {
  const { me } = useAccount();
  const [state, setState] = createSignal<State>({ step: "checking" });
  const version = () => {
    const now = state();
    return now.step === "connected" ? now.version : null;
  };
  const failure = () => {
    const now = state();
    return now.step === "failed" ? now.error : null;
  };

  const connect = async () => {
    setState({ step: "connecting" });
    try {
      const reply = await linkExtension(me().email);
      setState(
        reply.ok
          ? { step: "connected", version: reply.extensionVersion }
          : { step: "failed", error: reply.error },
      );
    } catch (cause) {
      setState({ step: "failed", error: errorMessage(cause) });
    }
  };

  // A missing extension is looked for again each time the tab regains focus,
  // which is when the user comes back from Chrome's extensions page.
  onSettled(() => {
    let done = false;
    const look = async () => {
      if (done) return;
      const reply = await pingExtension();
      if (done) return;
      done = reply.ok;
      if (reply.ok) void connect();
      else setState({ step: "missing" });
    };
    const onFocus = () => void look();
    onFocus();
    window.addEventListener("focus", onFocus);
    return () => {
      done = true;
      window.removeEventListener("focus", onFocus);
    };
  });

  return (
    <>
      <PageHeader title="Connect the extension" />
      <section class="panel stack">
        <Switch>
          <Match when={state().step === "checking"}>
            <p class="muted">Looking for the extension…</p>
          </Match>
          <Match when={state().step === "connecting"}>
            <p class="muted">Connecting…</p>
          </Match>
          <Match when={version()}>
            <p>
              Connected (extension {version()}). Open a Meet call with {me().partner?.name}, then click the
              Verbatim button in the toolbar or press Alt+Shift+V to record it. You can close this tab.
            </p>
            <Show when={me().recordingConsent !== "yes"}>
              <p class="notice">
                Nothing is recorded until you agree to recording on <a href="/">your home page</a>.
              </p>
            </Show>
          </Match>
          <Match when={state().step === "missing"}>
            <p class="muted">The Verbatim extension is not in this browser yet.</p>
            <InstallSteps />
          </Match>
          <Match when={failure()}>
            <ErrorText>{failure()}</ErrorText>
            <button type="button" class="button primary" onClick={() => void connect()}>
              Try again
            </button>
          </Match>
        </Switch>
      </section>
    </>
  );
}
