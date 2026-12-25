import "@fontsource-variable/inter/wght.css";
import "./styles/kit.css";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/utilities.css";
import { type Accessor, Errored, Loading, onSettled, refresh, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation } from "@solidjs/router";
import type { Me } from "./shared/people";
import { OutdatedNotice } from "./components/OutdatedNotice";
import { Shell } from "./components/Shell";
import { SignIn } from "./components/SignIn";
import { me as signedInAs } from "./data/account";
import { AccountContext } from "./lib/account";
import { errorMessage, SIGNED_OUT_EVENT } from "./lib/api";
import { createRead } from "./lib/data";
import { pendingInvite } from "./lib/invite";
import { Router } from "./router";
import { SETUP } from "./setup/paths";
import { Setup } from "./setup/Setup";
import { Empty } from "./ui/Empty";
import { Reload } from "./ui/Ready";
import styles from "./App.module.css";

/** The privacy page is for anyone, and a guest joins a lesson by its link alone. */
const needsAccount = (path: string) => path !== "/privacy" && !path.startsWith("/guest/");

export default function App() {
  return (
    <>
      <Site />
      <OutdatedNotice />
    </>
  );
}

function Site() {
  return (
    <Errored fallback={(cause) => <SiteFailed cause={cause()} />}>
      <Loading
        fallback={
          <main class={styles.center}>
            <p class="muted">Loading…</p>
          </main>
        }
      >
        <Router>
          {(props) => (
            <Show when={needsAccount(useLocation().pathname)} fallback={props.children}>
              <SignedIn>{props.children}</SignedIn>
            </Show>
          )}
        </Router>
      </Loading>
    </Errored>
  );
}

/** The pages that need an account. Without one the person sees sign-in. */
function SignedIn(props: { children: JSX.Element }) {
  const viewer = createRead(signedInAs);
  const reload = () => refresh(viewer);
  onSettled(() => {
    window.addEventListener(SIGNED_OUT_EVENT, reload);
    return () => window.removeEventListener(SIGNED_OUT_EVENT, reload);
  });

  return (
    <Errored fallback={(cause) => <SiteFailed cause={cause()} />}>
      <Show when={viewer()} fallback={<SignIn invited={pendingInvite() !== null} />}>
        {(account) => (
          <AccountContext value={{ me: account, reload }}>
            <SetupOrShell me={account}>{props.children}</SetupOrShell>
          </AccountContext>
        )}
      </Show>
    </Errored>
  );
}

function SiteFailed(props: { cause: unknown }) {
  return (
    <main class={styles.center}>
      <div role="alert">
        <Empty title={errorMessage(props.cause)}>
          <Reload />
        </Empty>
      </div>
    </main>
  );
}

/**
 * Someone without a partner is set up first, unless they still have lessons to
 * read and no invite to answer.
 */
function SetupOrShell(props: { me: Accessor<Me>; children: JSX.Element }) {
  const location = useLocation();
  const needsSetup = () => {
    const person = props.me();
    const unpaired = person.partner === null && (!person.hasLessons || pendingInvite() !== null);
    return unpaired || location.pathname.startsWith(SETUP.start);
  };
  return (
    <Show when={needsSetup()} fallback={<Shell>{props.children}</Shell>}>
      <Setup />
    </Show>
  );
}
