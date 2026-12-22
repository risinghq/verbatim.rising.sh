import { createMemo, createSignal, For, Match, refresh, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import {
  applyReview,
  cardStage,
  formatInterval,
  takesRetry,
  type AnnotationType,
  type DueCard,
  type Grade,
  type ReviewQueue,
} from "@verbatim/contract";
import { deck as loadDeck, grade, queue as loadQueue, removeRetry } from "../data/study";
import { useAccount } from "../lib/account";
import { saveRetry } from "../lib/api";
import { createPoll, createRead, createTask } from "../lib/data";
import { formatDate, formatDueIn } from "../lib/format";
import { createKeys } from "../lib/keys";
import { CARD_PROMPTS, CARD_STAGE, GRADES, NOTE_TYPES } from "../lib/labels";
import { createPlayer } from "../lib/player";
import { ModelPlayer } from "../review/ModelTake";
import { Practice } from "../review/Practice";
import { SyllableMarks } from "../review/Syllables";
import { isScoring, TakeRecorder, TakeRow } from "../review/Takes";
import { AnkiPanel } from "../study/AnkiPanel";
import { DeckPanel } from "../study/DeckPanel";
import { Badge, ErrorText, MarkedLine, PageHeader, Ready, WhenLoaded } from "../ui";

const SCORING_POLL_MS = 4000;
const FLASHCARD_MODE_KEY = "verbatim:flashcard-mode";
const NOTHING_DUE: ReviewQueue = { due: [], upcoming: { total: 0, withinWeek: 0, nextDueAt: null } };

type ReviewTab = "study" | "deck" | "anki";

function loadFlashcardMode(): boolean {
  try {
    return localStorage.getItem(FLASHCARD_MODE_KEY) !== "all";
  } catch {
    return true;
  }
}

function saveFlashcardMode(enabled: boolean) {
  try {
    localStorage.setItem(FLASHCARD_MODE_KEY, enabled ? "flashcard" : "all");
  } catch {
    // Ignore storage errors in private browsing.
  }
}

/**
 * Spaced-repetition flashcard study queue, full deck browser, and Anki export.
 * The cards are the student's to study, so the tutor gets the deck and the export only.
 */
export default function ReviewPage() {
  const account = useAccount();
  const isTutor = () => account.me().role === "tutor";
  const saved = createRead(loadQueue);
  const queue = () => saved() ?? NOTHING_DUE;
  const [chosen, setTab] = createSignal<ReviewTab | null>(null);
  const tab = (): ReviewTab => chosen() ?? (isTutor() ? "deck" : "study");
  const [done, setDone] = createSignal(0);
  const [flashcardMode, setFlashcardMode] = createSignal(loadFlashcardMode());

  const toggleFlashcardMode = () => {
    const next = !flashcardMode();
    setFlashcardMode(next);
    saveFlashcardMode(next);
  };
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
          <Show when={tab() === "study" && done() + queue().due.length > 0}>
            <span class="muted">
              {done()} of {done() + queue().due.length} done today
            </span>
          </Show>
          <Show when={tab() === "study" && queue().due.length > 0}>
            <button
              type="button"
              class="button quiet small"
              aria-pressed={flashcardMode() ? "true" : "false"}
              onClick={toggleFlashcardMode}
            >
              {flashcardMode() ? "Flashcard mode" : "Show all"}
            </button>
          </Show>
        </WhenLoaded>
      </PageHeader>
      <Ready>
        <div class="tabs" role="tablist" aria-label="Review sections">
          <Show when={!isTutor()}>
            <TabButton selected={tab() === "study"} onSelect={() => setTab("study")}>
              Study <span class="tab-count">{queue().due.length}</span>
            </TabButton>
          </Show>
          <TabButton selected={tab() === "deck"} onSelect={() => setTab("deck")}>
            Deck <span class="tab-count">{queue().due.length + queue().upcoming.total}</span>
          </TabButton>
          <TabButton selected={tab() === "anki"} onSelect={() => setTab("anki")}>
            Anki
          </TabButton>
        </div>
        <Switch>
          <Match when={tab() === "study"}>
            <Study
              queue={queue()}
              done={done()}
              flashcardMode={flashcardMode()}
              reload={reload}
              onGraded={graded}
              onTab={setTab}
            />
          </Match>
          <Match when={tab() === "deck"}>
            <DeckTab onQueueChanged={reload} />
          </Match>
          <Match when={tab() === "anki"}>
            <AnkiTab />
          </Match>
        </Switch>
      </Ready>
    </>
  );
}

function TabButton(props: { selected: boolean; onSelect: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      role="tab"
      class="tab"
      aria-selected={props.selected ? "true" : "false"}
      onClick={() => props.onSelect()}
    >
      {props.children}
    </button>
  );
}

function Study(props: {
  queue: ReviewQueue;
  done: number;
  flashcardMode: boolean;
  reload: () => void;
  onGraded: () => void;
  onTab: (tab: ReviewTab) => void;
}) {
  const [chosenType, setChosenType] = createSignal<AnnotationType | "all">("all");
  const types = createMemo(() => [...new Set(props.queue.due.map((card) => card.annotation.type))]);
  const ofType = (type: AnnotationType) => props.queue.due.filter((card) => card.annotation.type === type);
  // A type whose last card was graded falls back to every card.
  const filter = () => {
    const type = chosenType();
    return type !== "all" && types().includes(type) ? type : "all";
  };
  const current = () => {
    const type = filter();
    return (type === "all" ? props.queue.due : ofType(type)).slice(0, 1);
  };
  const deckTotal = () => props.queue.due.length + props.queue.upcoming.total;

  createPoll(
    () => props.reload(),
    () => (current().some((card) => isScoring(card.retries)) ? SCORING_POLL_MS : null),
  );

  return (
    <>
      <Show when={types().length > 1}>
        <div class="row wrap" role="radiogroup" aria-label="Filter due cards">
          <button
            type="button"
            role="radio"
            class="chip"
            aria-checked={filter() === "all" ? "true" : "false"}
            onClick={() => setChosenType("all")}
          >
            All ({props.queue.due.length})
          </button>
          <For each={types()}>
            {(type) => (
              <button
                type="button"
                role="radio"
                class="chip"
                data-tone={NOTE_TYPES[type].tone}
                aria-checked={filter() === type ? "true" : "false"}
                onClick={() => setChosenType(type)}
              >
                {NOTE_TYPES[type].label} ({ofType(type).length})
              </button>
            )}
          </For>
        </div>
      </Show>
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
            <Show when={deckTotal() > 0}>
              <div class="row wrap">
                <button type="button" class="button" onClick={() => props.onTab("deck")}>
                  Browse the deck
                </button>
                <button type="button" class="button quiet" onClick={() => props.onTab("anki")}>
                  Export to Anki
                </button>
              </div>
            </Show>
          </section>
        }
      >
        {(card) => (
          <CardView
            card={card()}
            flashcardMode={props.flashcardMode}
            reload={() => props.reload()}
            onGraded={() => props.onGraded()}
          />
        )}
      </For>
      <Practice />
    </>
  );
}

/** Loads the full deck only when the Deck tab is opened. */
function DeckTab(props: { onQueueChanged: () => void }) {
  const deck = createRead(() => loadDeck());
  return (
    <Ready>
      <DeckPanel
        deck={deck()}
        onReset={() => {
          refresh(deck);
          props.onQueueChanged();
        }}
      />
    </Ready>
  );
}

/** Loads the full deck only when the Anki export tab is opened. */
function AnkiTab() {
  const deck = createRead(() => loadDeck());
  return (
    <Ready>
      <AnkiPanel deck={deck()} />
    </Ready>
  );
}

function CardView(props: {
  card: DueCard;
  flashcardMode: boolean;
  reload: () => void;
  onGraded: () => void;
}) {
  const now = Date.now();
  const player = createPlayer(() => props.card.lesson.audio);
  const grading = createTask();
  const [revealed, setRevealed] = createSignal(false);

  const note = () => props.card.annotation;
  const type = () => NOTE_TYPES[note().type];
  const stage = () => CARD_STAGE[cardStage(props.card)];
  const showBack = () => !props.flashcardMode || revealed();
  const canPlay = () => player.status() === "ready" && player.available(props.card.line);
  const nextInterval = (value: Grade) => formatInterval(applyReview(props.card, value, now).interval);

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
    if (!showBack()) {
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
        <Badge tone={stage().tone}>{stage().label}</Badge>
        <span class="muted">
          From{" "}
          <a href={`/lessons/${props.card.lesson.id}`}>
            {props.card.lesson.title || formatDate(props.card.lesson.startedAt)}
          </a>
          <Show when={note().authorName}>{(name) => <>, noted by {name()}</>}</Show>
        </span>
      </header>

      <blockquote class="card-line">
        <MarkedLine text={props.card.line.text} start={note().charStart} end={note().charEnd} />
      </blockquote>

      <Show when={!showBack()}>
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
          <Match when={player.status() === "absent"}>
            <span class="muted">This lesson has no recording.</span>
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
        when={showBack()}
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
                    <span class="grade-interval">{nextInterval(option.grade)}</span>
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
    <section class="stack-sm takes">
      <h2>Say it again</h2>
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
