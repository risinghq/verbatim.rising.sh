import { createEffect, createMemo, Match, Show, Switch } from "solid-js";
import { useLocation, useNavigate } from "@solidjs/router";
import type { Me } from "@verbatim/contract";
import { useAccount } from "../lib/account";
import { pendingInvite } from "../lib/invite";
import { Brand } from "../ui/Brand";
import { Button } from "../ui/Button";
import { AcceptPage } from "./AcceptPage";
import { CodePage } from "./CodePage";
import { InvitePage } from "./InvitePage";
import { SETUP } from "./paths";
import { RolePage } from "./RolePage";
import { StartPage } from "./StartPage";
import styles from "./Setup.module.css";

type Page = keyof typeof SETUP | "accept" | "done";

/**
 * Which setup page the user sees. A page the user is past (a role already
 * set) resolves to the next one, and a pair already made leaves setup, so
 * every address stays safe to revisit.
 */
function pageFor(me: Me, path: string, invite: string | null): Page {
  if (me.partner !== null) return "done";
  if (invite) return "accept";
  if (path === SETUP.code) return "code";
  if (me.role !== null) return "invite";
  return path === SETUP.role ? "role" : "start";
}

/** One question per page, from the first sign-in until the pair is made. */
export function Setup() {
  const { me } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const page = createMemo(() => pageFor(me(), location.pathname, pendingInvite()));
  // An invite keeps its /join address until it is answered.
  const address = createMemo(() => {
    const shown = page();
    if (shown === "accept") return location.pathname;
    return shown === "done" ? "/" : SETUP[shown];
  });
  createEffect(
    () => ({ from: location.pathname, to: address() }),
    ({ from, to }) => {
      if (from !== to) navigate(to, { replace: true });
    },
  );

  return (
    <div class={styles.setup}>
      <header class={styles.bar}>
        <Brand href="/" />
        <form method="post" action="/logout" class={styles.account}>
          <span class={["muted small-print", styles.email]}>{me().email}</span>
          <Button type="submit" variant="quiet" size="small">
            Sign out
          </Button>
        </form>
      </header>
      <main class={styles.main}>
        <div class={["stack-lg", styles.page]}>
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
          </Switch>
        </div>
      </main>
    </div>
  );
}
