import { createSignal, For, Match, refresh, Show, Switch } from "solid-js";
import {
  applyReview,
  formatInterval,
  takesRetry,
  type DueCard,
  type Grade,
  type ReviewQueue,
} from "@verbatim/contract";
import { grade, queue as loadQueue, removeRetry } from "../../data/study";
import { useAccount } from "../../lib/account";
import { saveRetry } from "../../lib/api";
import { createPoll, createRead, createTask } from "../../lib/data";
import { formatDate, formatDueIn } from "../../lib/format";
import { createKeys } from "../../lib/keys";
import { CARD_PROMPTS, GRADES, NOTE_TYPES } from "../../lib/labels";
import { createPlayer } from "../../lib/player";
import { ModelPlayer } from "../../review/ModelTake";
import { SyllableMarks } from "../../review/Syllables";
import { isScoring, TakeRecorder, TakeRow } from "../../review/Takes";
import { DeckPage } from "../../study/DeckPanel";
import { Badge, ErrorText, MarkedLine, PageHeader, Ready, WhenLoaded } from "../../ui";

const SCORING_POLL_MS = 4000;
const NOTHING_DUE: ReviewQueue = { due: [], upcoming: { total: 0, withinWeek: 0, nextDueAt: null } };

/** The cards are the student's to study, so the tutor gets their deck here. */
export default function ReviewPage() {
  const { me } = useAccount();
  return (
    <Show when={me().role === "tutor"} fallback={<StudyPage />}>
      <DeckPage title="Review" />
    </Show>
  );
}

/** One due card at a time. */
function StudyPage() {
  const account = useAccount();
  const saved = createRead(loadQueue);
  const queue = () => saved() ?? NOTHING_DUE;
  const [done, setDone] = createSignal(0);
  const reload = () => refresh(saved);
  const graded = () => {
    reload();
    // The Review tab's due count comes with the account.
    account.reload();
    setDone((count) => count + 1);
  };

  return (
    <>
      <PageHeader title="Review">
        <WhenLoaded>
          <Show when={queue().due.length > 0}>
            <span class="muted">
              {done()} of {done() + queue().due.length} done today
            </span>
          </Show>
          <Show when={queue().due.length + queue().upcoming.total > 0}>
            <a class="button small" href="/review/deck">
              All cards
            </a>
          </Show>
        </WhenLoaded>
      </PageHeader>
      <Ready>
        <Study queue={queue()} done={done()} reload={reload} onGraded={graded} />
      </Ready>
    </>
  );
}

function Study(props: { queue: ReviewQueue; done: number; reload: () => void; onGraded: () => void }) {
  const current = () => props.queue.due.slice(0, 1);

  createPoll(
    () => props.reload(),
    () => (current().some((card) => isScoring(card.retries)) ? SCORING_POLL_MS : null),
  );

  return (
    <>
      {/* Keyed by card, so each one starts hidden and a poll leaves the open one as it is. */}
      <For
        each={current()}
        keyed={(card) => card.id}
        fallback={
          <section class="panel stack-sm">
            <h2>{props.done > 0 ? "All done for today" : "No cards due"}</h2>
            <p class="muted">
              <Show
                when={props.queue.upcoming.nextDueAt}
                fallback="Cards come from the notes on your lessons."
              >
                {(at) => (
                  <>
                    The next card is due {formatDueIn(at(), Date.now())}. {props.queue.upcoming.withinWeek}{" "}
                    due this week.
                  </>
                )}
              </Show>
            </p>
            <div>
              <a class="button" href="/questions">
                Practise a question
              </a>
            </div>
          </section>
        }
      >
        {(card) => <CardView card={card()} reload={() => props.reload()} onGraded={() => props.onGraded()} />}
      </For>
    </>
  );
}

function CardView(props: { card: DueCard; reload: () => void; onGraded: () => void }) {
  const now = Date.now();
  const player = createPlayer(() => props.card.lesson.audio);
  const grading = createTask();
  const [revealed, setRevealed] = createSignal(false);

  const note = () => props.card.annotation;
  const type = () => NOTE_TYPES[note().type];
  const canPlay = () => player.status() === "ready" && player.available(props.card.line);
  const nextInterval = (value: Grade) => formatInterval(applyReview(props.card, value, now).interval);
  /** A new card comes back tomorrow whatever the grade, so its intervals would say nothing. */
  const intervalsDiffer = () => new Set(GRADES.map((option) => nextInterval(option.grade))).size > 1;

  const playOriginal = () => {
    if (player.playing()) player.stop();
    else player.play(props.card.id, props.card.line);
  };
  const answer = (value: Grade) => {
    if (!grading.busy()) void grading.run(() => grade(props.card.id, value), props.onGraded);
  };

  createKeys((key) => {
    if (key === " " && canPlay()) {
      playOriginal();
      return true;
    }
    if (!revealed()) {
      if (key !== "Enter" && key !== "f") return false;
      setRevealed(true);
      return true;
    }
    const match = GRADES.find((option) => option.key === key);
    if (match) answer(match.grade);
    return match !== undefined;
  });

  return (
    <article class="panel stack">
      <audio ref={player.attach} preload="auto" hidden />
      <header class="row wrap">
        <Badge tone={type().tone} title={type().hint}>
          {type().label}
        </Badge>
        <span class="muted">
          <a class="line-link" href={`/lessons/${props.card.lesson.id}`}>
            From {props.card.lesson.title || formatDate(props.card.lesson.startedAt)}
          </a>
        </span>
      </header>

      <blockquote class="card-line">
        <MarkedLine text={props.card.line.text} start={note().charStart} end={note().charEnd} />
      </blockquote>

      <Show when={!revealed()}>
        <p class="muted small-print">{CARD_PROMPTS[note().type]}</p>
      </Show>

      <div class="row wrap">
        <Show when={player.status() !== "absent"}>
          <button type="button" class="button" disabled={!canPlay()} onClick={playOriginal}>
            {player.playing() ? "Stop" : "Play original"} <kbd>space</kbd>
          </button>
        </Show>
        <Switch>
          <Match when={player.status() === "loading"}>
            <span class="muted">Loading the recording…</span>
          </Match>
          <Match when={player.status() === "ready" && !canPlay()}>
            <span class="muted">This line falls outside the recording.</span>
          </Match>
        </Switch>
        <ErrorText>{player.error()}</ErrorText>
      </div>

      <Show when={takesRetry(note()) || props.card.retries.length > 0}>
        <Retries card={props.card} canRecord={takesRetry(note())} reload={props.reload} />
      </Show>

      <Show
        when={revealed()}
        fallback={
          <div class="card-reveal">
            <button type="button" class="button primary large" onClick={() => setRevealed(true)}>
              Show answer <kbd>Enter</kbd>
            </button>
          </div>
        }
      >
        <div class="stack card-back">
          <Show when={note().syllables}>
            {(syllables) => (
              <p class="card-correction">
                <SyllableMarks value={syllables()} tone={type().tone} />
              </p>
            )}
          </Show>
          <Show when={note().correction}>
            {(correction) => (
              <p class="card-correction">
                <span class="muted">Say:</span> “{correction()}”
              </p>
            )}
          </Show>
          <Show when={note().note}>{(text) => <p class="card-note">{text()}</p>}</Show>
          <Show when={!note().correction && !note().note}>
            <p class="muted">Compare your attempt with the original recording.</p>
          </Show>
          <ModelPlayer note={note()} intro="Hear it said" />
          <div class="stack-sm">
            <p class="muted">How well can you say it now?</p>
            <div class="grade-grid">
              <For each={GRADES}>
                {(option) => (
                  <button
                    type="button"
                    class="button grade"
                    disabled={grading.busy()}
                    title={option.hint}
                    onClick={() => answer(option.grade)}
                  >
                    <span>
                      {option.label} <kbd>{option.key}</kbd>
                    </span>
                    <Show when={intervalsDiffer()}>
                      <span class="grade-interval">{nextInterval(option.grade)}</span>
                    </Show>
                  </button>
                )}
              </For>
            </div>
            <ErrorText>{grading.error()}</ErrorText>
          </div>
        </div>
      </Show>
    </article>
  );
}

function Retries(props: { card: DueCard; canRecord: boolean; reload: () => void }) {
  const { me } = useAccount();
  return (
    <section class="stack-sm takes" aria-label="Say it again">
      <Show when={props.canRecord}>
        <TakeRecorder
          label="Record a take"
          save={(blob, durationMs) => saveRetry(props.card.id, blob, durationMs)}
          onSaved={() => props.reload()}
        />
      </Show>
      <Show when={props.card.retries.length > 0}>
        <ul class="list">
          <For each={props.card.retries} keyed={(retry) => retry.id}>
            {(retry) => (
              <TakeRow
                take={retry()}
                canDelete={retry().recordedBy === me().id}
                remove={() => removeRetry(retry().id)}
                onRemoved={() => props.reload()}
              />
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
