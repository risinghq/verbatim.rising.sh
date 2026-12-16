import { createEffect, createMemo, Match, Show, Switch } from "solid-js";
import { useLocation, useNavigate } from "@solidjs/router";
import type { Me } from "@verbatim/contract";
import { useAccount } from "../lib/account";
import { pendingInvite } from "../lib/invite";
import { AcceptPage, CodePage, InvitePage, RolePage, StartPage } from "./Pairing";
import { ExtensionPage, MicrophonePage, RecordingPage } from "./Recording";
import { SETUP } from "./shared";

type Page = keyof typeof SETUP | "accept";

/**
 * Which setup page the user sees. Pairing comes first and cannot be skipped;
 * a page the user is past (a role already set, a pair already made) resolves
 * to the next one, so every address stays safe to revisit.
 */
function pageFor(me: Me, path: string, invite: string | null): Page {
  if (me.partner === null) {
    if (invite) return "accept";
    if (path === SETUP.code) return "code";
    if (me.role !== null) return "invite";
    return path === SETUP.role ? "role" : "start";
  }
  if (path === SETUP.extension) return "extension";
  if (path === SETUP.microphone) return "microphone";
  return "recording";
}

/** One question or task per page, from the first sign-in to a ready extension. */
export function Setup() {
  const { me } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const page = createMemo(() => pageFor(me(), location.pathname, pendingInvite()));
  // An invite keeps its /join address until it is answered.
  const address = createMemo(() => {
    const shown = page();
    return shown === "accept" ? location.pathname : SETUP[shown];
  });
  createEffect(
    () => ({ from: location.pathname, to: address() }),
    ({ from, to }) => {
      if (from !== to) navigate(to, { replace: true });
    },
  );

  return (
    <div class="setup">
      <header class="setup-bar">
        <a href="/" class="brand">
          <span class="brand-mark" aria-hidden="true">
            V
          </span>
          Verbatim
        </a>
        <form method="post" action="/logout" class="setup-account">
          <span class="muted small-print">{me().email}</span>
          <button type="submit" class="button quiet small">
            Sign out
          </button>
        </form>
      </header>
      <main class="setup-main">
        <div class="setup-page stack-lg">
          <Switch>
            <Match when={page() === "accept"}>
              <Show when={pendingInvite()} keyed>
                {(code) => <AcceptPage code={code} />}
              </Show>
            </Match>
            <Match when={page() === "start"}>
              <StartPage />
            </Match>
            <Match when={page() === "code"}>
              <CodePage />
            </Match>
            <Match when={page() === "role"}>
              <RolePage />
            </Match>
            <Match when={page() === "invite"}>
              <InvitePage />
            </Match>
            <Match when={page() === "recording"}>
              <RecordingPage />
            </Match>
            <Match when={page() === "extension"}>
              <ExtensionPage />
            </Match>
            <Match when={page() === "microphone"}>
              <MicrophonePage />
            </Match>
          </Switch>
        </div>
      </main>
    </div>
  );
}
