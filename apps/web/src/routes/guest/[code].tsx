import { useParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, Errored, refresh, Show } from "solid-js";
import { MAX_NAME_LENGTH } from "@verbatim/contract";
import { guestInvite, guestRoom, joinAsGuest } from "../../data/guests";
import { errorMessage, saveGuestPiece } from "../../lib/api";
import { createRead, createTask } from "../../lib/data";
import { type Call, createCall } from "../../room/call";
import { createBoardFeed } from "../../room/boardFeed";
import { ErrorText, Ready } from "../../ui";

type Entry = { pass: string; authToken: string };

/** The pass lives as long as the tab, so a reload comes back as the same speaker. */
const passKey = (code: string) => `verbatim.guest.${code}`;

/** Where a tutor's guest link leads. The visitor has no account. */
export default function GuestPage() {
  const params = useParams();
  return (
    <div class="document-shell">
      <header class="document-bar">
        <a href="/" class="brand">
          <span class="brand-mark" aria-hidden="true">
            V
          </span>
          Verbatim
        </a>
      </header>
      <main class="guest">
        <Ready>
          <Errored
            fallback={(cause) => (
              <Notice title="You can't join with this link">
                <p>{errorMessage(cause())}</p>
                <p>
                  <a href="/">Go to Verbatim</a>
                </p>
              </Notice>
            )}
          >
            <Show when={params.code} keyed>
              {(code) => <Guest code={code} />}
            </Show>
          </Errored>
        </Ready>
      </main>
    </div>
  );
}

function Notice(props: { title: string; children: JSX.Element }) {
  return (
    <section class="guest-notice stack">
      <h1>{props.title}</h1>
      {props.children}
    </section>
  );
}

function Guest(props: { code: string }) {
  const invite = createRead(() => guestInvite(props.code));
  const [entry, setEntry] = createSignal<Entry | null>(null);
  const [ended, setEnded] = createSignal(false);
  return (
    <Show
      when={invite().open && !ended()}
      fallback={
        <Notice title="This lesson has ended">
          <p>You can close this page.</p>
        </Notice>
      }
    >
      <Show
        when={entry()}
        fallback={<JoinForm code={props.code} tutorName={invite().tutorName} onJoined={setEntry} />}
      >
        {(joined) => (
          <GuestRoom entry={joined()} tutorName={invite().tutorName} onEnded={() => setEnded(true)} />
        )}
      </Show>
    </Show>
  );
}

function JoinForm(props: { code: string; tutorName: string; onJoined: (entry: Entry) => void }) {
  const joining = createTask();
  const join = (event: SubmitEvent) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget as HTMLFormElement).get("name") ?? "");
    const key = passKey(props.code);
    void joining.run(
      () => joinAsGuest(props.code, name, sessionStorage.getItem(key)),
      (joined) => {
        sessionStorage.setItem(key, joined.pass);
        props.onJoined(joined);
      },
    );
  };

  return (
    <Notice title={`Join ${props.tutorName}’s lesson`}>
      <form class="stack" onSubmit={join}>
        <label class="field">
          Your name
          <input
            class="input"
            name="name"
            required
            maxlength={MAX_NAME_LENGTH}
            autocomplete="name"
            enterkeyhint="go"
          />
        </label>
        <h2>This lesson is recorded</h2>
        <p>
          Verbatim records the lesson and transcribes it, so the transcript shows your name on the lines you
          say. The tutor and their student keep the recording.
        </p>
        <p>
          Joining means you agree to be recorded. <a href="/privacy">How recordings are kept</a>
        </p>
        <div class="row">
          <button type="submit" class="button primary" disabled={joining.busy()}>
            Join the lesson
          </button>
        </div>
        <ErrorText>{joining.error()}</ErrorText>
      </form>
    </Notice>
  );
}

function GuestRoom(props: { entry: Entry; tutorName: string; onEnded: () => void }) {
  const room = createRead(() => guestRoom(props.entry.pass));
  const call = createCall(
    createMemo((): Call => {
      const { pass, authToken } = props.entry;
      return { authToken, save: (piece, agoMs) => saveGuestPiece(pass, piece, agoMs) };
    }),
  );
  createBoardFeed(call.channel, () => refresh(room));
  createEffect(
    () => room().open,
    (open) => {
      if (!open) props.onEnded();
    },
  );
  return (
    <>
      <header class="row">
        <h1>{props.tutorName}’s lesson</h1>
        <span class="rec-mark" title="This room is being recorded">
          REC
        </span>
      </header>
      <ErrorText>{call.error()}</ErrorText>
      <div class="room">
        <div class="room-stage" ref={call.setStage} />
        <Ready>
          <section class="board-now" aria-live="polite">
            <Show
              when={room().question}
              fallback={<p class="board-idle">The question appears here when the lesson starts on one.</p>}
            >
              {(question) => <p class="board-question">{question()}</p>}
            </Show>
          </section>
        </Ready>
      </div>
    </>
  );
}
