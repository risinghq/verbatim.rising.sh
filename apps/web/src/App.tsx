import "@fontsource-variable/inter/wght.css";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/app.css";
import { type Accessor, createSignal, Errored, For, Loading, onSettled, refresh, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation, useNavigate } from "@solidjs/router";
import { AudioLines, Layers, MessageCircleQuestionMark, Settings, TrendingUp } from "@lucide/solid";
import type { Me } from "@verbatim/contract";
import { ProfileMenu } from "./components/ProfileMenu";
import { SignIn } from "./components/SignIn";
import { me as signedInAs } from "./data/account";
import { AccountContext, useAccount } from "./lib/account";
import { errorMessage, OUTDATED_EVENT, SIGNED_OUT_EVENT } from "./lib/api";
import { createRead } from "./lib/data";
import { clearInvite, isJoinPath, pendingInvite } from "./lib/invite";
import { Router } from "./router";
import { Setup } from "./setup/Setup";
import { SETUP } from "./setup/shared";
import { ErrorText, PageHeader, Reload } from "./ui";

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

/** Offers the reload and never does it alone: a reload stops a recording and a shared Zoom tab. */
function OutdatedNotice() {
  const [outdated, setOutdated] = createSignal(false);
  const show = () => setOutdated(true);
  onSettled(() => {
    window.addEventListener(OUTDATED_EVENT, show);
    return () => window.removeEventListener(OUTDATED_EVENT, show);
  });
  return (
    <div role="status">
      <Show when={outdated()}>
        <div class="outdated">
          <p>Verbatim was updated.</p>
          <button type="button" class="button primary small" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </Show>
    </div>
  );
}

function Site() {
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
      <div class="stack">
        <ErrorText>{props.children}</ErrorText>
        <Reload />
      </div>
    </main>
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

type Section = { href: string; label: string; icon: typeof Layers; tone: string };

const REVIEW = "/review";

const SECTIONS: Section[] = [
  { href: "/", label: "Lessons", icon: AudioLines, tone: "blue" },
  { href: REVIEW, label: "Review", icon: Layers, tone: "orange" },
  { href: "/questions", label: "Questions", icon: MessageCircleQuestionMark, tone: "purple" },
  { href: "/trends", label: "Trends", icon: TrendingUp, tone: "green" },
  { href: "/settings", label: "Settings", icon: Settings, tone: "neutral" },
];

function Shell(props: { children: JSX.Element }) {
  const { me } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  // An invite link opened by someone already past pairing leads to their lesson.
  onSettled(() => {
    clearInvite();
    if (isJoinPath(location.pathname)) navigate(me().roomOpen ? "/room" : "/", { replace: true });
  });
  // A page under a section belongs to it, and the lessons section holds each lesson and the room.
  const isWithin = (href: string) => {
    const path = `${location.pathname}/`;
    if (href === "/") return path.startsWith("/lessons/") || path.startsWith("/room/");
    return path.startsWith(`${href}/`);
  };
  /** The router removes a "page" it wrote when the address changes, so a page further in needs its own value. */
  const current = (href: string) => {
    if (location.pathname === href) return "page";
    return isWithin(href) ? "true" : undefined;
  };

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
              <a href={section.href} preload="eager" aria-current={current(section.href)}>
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
        <ProfileMenu />
      </aside>
      <main class="page">
        <Errored fallback={(cause) => <PageFailed cause={cause()} />}>{props.children}</Errored>
      </main>
    </div>
  );
}
