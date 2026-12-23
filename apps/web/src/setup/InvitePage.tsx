import { createMemo, Show } from "solid-js";
import type { Role } from "@verbatim/contract";
import { createInvite } from "../data/account";
import { useAccount } from "../lib/account";
import { createCopy } from "../lib/copy";
import { createPoll, createRead } from "../lib/data";
import { inviteLink } from "../lib/invite";
import { Button } from "../ui/Button";
import { Ready } from "../ui/Ready";
import { SETUP } from "./paths";
import styles from "./InvitePage.module.css";

/** How often the page asks for the account again while it waits for the partner. */
const PARTNER_POLL_MS = 4000;

const otherRole = (role: Role): Role => (role === "tutor" ? "student" : "tutor");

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
  createPoll(reload, () => PARTNER_POLL_MS);

  return (
    <div class="stack-sm">
      <div class={styles.link}>
        <input
          class={styles.address}
          readonly
          value={link()}
          aria-label="Invite link"
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button variant="primary" class={styles.action} onClick={() => void copy(link())}>
          {copied() ? "Copied" : "Copy link"}
        </Button>
        <Show when={typeof navigator.share === "function"}>
          <Button
            class={styles.action}
            onClick={() => void navigator.share({ title: "Verbatim", url: link() }).catch(() => undefined)}
          >
            Share
          </Button>
        </Show>
      </div>
      <p class="muted small-print">
        Or read them the code <span class={styles.spoken}>{props.code}</span>
      </p>
      <p class={["muted small-print", styles.waiting]} aria-live="polite">
        Waiting for them to join…
      </p>
    </div>
  );
}
