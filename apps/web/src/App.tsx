import "@fontsource-variable/inter/wght.css";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/app.css";
import { type Accessor, Errored, For, Loading, onSettled, refresh, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation, useNavigate } from "@solidjs/router";
import { AudioLines, Layers, MessageCircleQuestionMark, Settings, TrendingUp } from "@lucide/solid";
import type { Me } from "@verbatim/contract";
import { SignIn } from "./components/SignIn";
import { me as signedInAs } from "./data/account";
import { AccountContext, useAccount } from "./lib/account";
import { errorMessage, SIGNED_OUT_EVENT } from "./lib/api";
import { createRead } from "./lib/data";
import { clearInvite, isJoinPath, pendingInvite } from "./lib/invite";
import { Router } from "./router";
import { Setup } from "./setup/Setup";
import { SETUP } from "./setup/shared";
import { Avatar, ErrorText } from "./ui";

/** The privacy page is for anyone, and a guest joins a lesson by its link alone. */
const needsAccount = (path: string) => path !== "/privacy" && !path.startsWith("/guest/");

export default function App() {
  return (
    <Errored fallback={(cause) => <Notice>{errorMessage(cause())}</Notice>}>
      <Loading
        fallback={
          <main class="center">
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
    <Errored fallback={(cause) => <Notice>{errorMessage(cause())}</Notice>}>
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

function Notice(props: { children: JSX.Element }) {
  return (
    <main class="center">
      <ErrorText>{props.children}</ErrorText>
    </main>
  );
}

/** Someone without a partner is set up first, unless they still have lessons to read. */
function SetupOrShell(props: { me: Accessor<Me>; children: JSX.Element }) {
  const location = useLocation();
  const needsSetup = () => {
    const person = props.me();
    return (person.partner === null && !person.hasLessons) || location.pathname.startsWith(SETUP.start);
  };
  return (
    <Show when={needsSetup()} fallback={<Shell>{props.children}</Shell>}>
      <Setup />
    </Show>
  );
}

type Section = { href: string; label: string; icon: typeof Layers; tone: string };

const REVIEW = "/review";

const SECTIONS: Section[] = [
  { href: "/", label: "Lessons", icon: AudioLines, tone: "blue" },
  { href: REVIEW, label: "Review", icon: Layers, tone: "orange" },
  { href: "/questions", label: "Questions", icon: MessageCircleQuestionMark, tone: "purple" },
  { href: "/trends", label: "Trends", icon: TrendingUp, tone: "green" },
  { href: "/settings", label: "Settings", icon: Settings, tone: "neutral" },
];

function pairLine(me: Me): string {
  if (!me.partner) return "No partner";
  return me.role === "tutor" ? `Tutoring ${me.partner.name}` : `Learning with ${me.partner.name}`;
}

function Shell(props: { children: JSX.Element }) {
  const { me } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  // An invite link opened by someone already past pairing leads to their lesson.
  onSettled(() => {
    clearInvite();
    if (isJoinPath(location.pathname)) navigate(me().roomOpen ? "/room" : "/", { replace: true });
  });
  // A lesson belongs to the lessons section, which the address alone does not say.
  const isCurrent = (href: string) =>
    location.pathname === href || (href === "/" && location.pathname.startsWith("/lessons/"));

  return (
    <div class="shell">
      <aside class="sidebar">
        <a class="brand" href="/">
          <span class="brand-mark" aria-hidden="true">
            V
          </span>
          Verbatim
        </a>
        <nav class="nav" aria-label="Main">
          <For each={SECTIONS}>
            {(section) => (
              <a href={section.href} aria-current={isCurrent(section.href) ? "page" : undefined}>
                <section.icon class="nav-icon" data-tone={section.tone} size={16} aria-hidden="true" />
                <span class="nav-label">{section.label}</span>
                <Show when={section.href === REVIEW && me().dueCards > 0}>
                  <span class="nav-count" aria-label={`${me().dueCards} due`}>
                    {me().dueCards}
                  </span>
                </Show>
              </a>
            )}
          </For>
        </nav>
        <div class="sidebar-foot">
          <a class="pair" href="/settings">
            <Avatar name={me().name} picture={me().picture} />
            <span class="pair-text">
              {me().name}
              <span class="pair-role">{pairLine(me())}</span>
            </span>
          </a>
        </div>
      </aside>
      <main class="page">{props.children}</main>
    </div>
  );
}
