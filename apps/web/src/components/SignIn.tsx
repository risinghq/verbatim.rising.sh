import { For, Show } from "solid-js";
import { ErrorText } from "../ui";

const STEPS = [
  { title: "Plan the lesson", body: "Write the topics and readings you want to cover, together." },
  { title: "Talk in the lesson room", body: "The room records each of you and writes down who said what." },
  { title: "Review every line", body: "Notes, better wordings and questions come back as practice cards." },
];

const WELCOME = {
  invite: {
    title: "You have an invite",
    body: "Sign in with Google to accept it and pair with your partner.",
  },
  room: { title: "Your lesson room", body: "Sign in with Google to go to the room." },
  site: {
    title: "Sign in",
    body: "Use your Google account. New here? Signing in creates your account.",
  },
};

export function SignIn(props: { invited: boolean }) {
  const failed = new URLSearchParams(location.search).get("login") === "failed";
  const next = encodeURIComponent(location.pathname + location.search);
  const welcome = () => WELCOME[props.invited ? "invite" : location.pathname === "/room" ? "room" : "site"];
  return (
    <main class="welcome">
      <section class="welcome-intro stack-lg">
        <p class="brand">
          <span class="brand-mark" aria-hidden="true">
            V
          </span>
          Verbatim
        </p>
        <div class="stack-sm">
          <h1 class="welcome-title">Your language lessons, word for word.</h1>
          <p class="muted welcome-lead">
            For a tutor and a student. Meet in a Verbatim room, and it keeps what each of you said, so you can
            come back to it and practise it.
          </p>
        </div>
        <ol class="steps">
          <For each={STEPS}>
            {(step) => (
              <li>
                <strong>{step.title}</strong>
                <span class="muted">{step.body}</span>
              </li>
            )}
          </For>
        </ol>
      </section>
      <section class="panel welcome-card stack">
        <h2>{welcome().title}</h2>
        <p class="muted">{welcome().body}</p>
        <Show when={failed}>
          <ErrorText>Sign-in did not finish. Try again.</ErrorText>
        </Show>
        {/* The Worker answers this address, so the router must let the browser follow it. */}
        <a class="button primary large" href={`/auth/google?next=${next}`} rel="external">
          Continue with Google
        </a>
        <p class="muted small-print">
          Only the lesson room is recorded, and it tells you before you first enter.{" "}
          <a href="/privacy">Privacy policy</a>
        </p>
      </section>
    </main>
  );
}
