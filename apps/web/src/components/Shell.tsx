import { Errored, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation, useNavigate } from "@solidjs/router";
import { useAccount } from "../lib/account";
import { errorMessage } from "../lib/api";
import { clearInvite, isJoinPath } from "../lib/invite";
import { Brand } from "../ui/Brand";
import { ErrorText } from "../ui/ErrorText";
import { PageHeader } from "../ui/PageHeader";
import { Reload } from "../ui/Ready";
import { MainNav } from "./MainNav";
import { ProfileMenu } from "./ProfileMenu";
import styles from "./Shell.module.css";

/** The frame around every page of a signed-in person: the menu, and the panel that holds the page. */
export function Shell(props: { children: JSX.Element }) {
  const { me } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  // An invite link opened by someone already past pairing leads to their lesson.
  onSettled(() => {
    clearInvite();
    if (isJoinPath(location.pathname)) navigate(me().roomOpen ? "/room" : "/", { replace: true });
  });

  return (
    <div class={styles.shell}>
      <aside class={styles.sidebar}>
        <Brand href="/" class={styles.brand} />
        <MainNav />
        <ProfileMenu />
      </aside>
      <main class={styles.page}>
        <Errored fallback={(cause) => <PageFailed cause={cause()} />}>{props.children}</Errored>
      </main>
    </div>
  );
}

/** Stands in for one page, so the menu still leads to the others. */
function PageFailed(props: { cause: unknown }) {
  return (
    <div class="stack">
      <PageHeader title="This page did not open" />
      <ErrorText>{errorMessage(props.cause)}</ErrorText>
      <Reload />
    </div>
  );
}
