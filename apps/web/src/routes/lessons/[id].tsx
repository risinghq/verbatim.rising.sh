import {
  createMemo,
  createSignal,
  Errored,
  flush,
  For,
  Loading,
  Match,
  refresh,
  Show,
  Switch,
} from "solid-js";
import { useLocation, useNavigate, useParams } from "@solidjs/router";
import { MAX_TITLE_LENGTH, type Review } from "@verbatim/contract";
import { removePlan, renameLesson, review as loadReview } from "../../data/lessons";
import { errorMessage } from "../../lib/api";
import { createPoll, createRead, createTask, type Read } from "../../lib/data";
import { formatDateTime, formatLength } from "../../lib/format";
import { createKeys } from "../../lib/keys";
import { isRunActive, LESSON_STATUS } from "../../lib/labels";
import { createMedia } from "../../lib/media";
import { createPlayer, RECORDING_KEY } from "../../lib/player";
import { AgendaPanel } from "../../review/AgendaPanel";
import { InterviewPanel, type Span } from "../../review/InterviewPanel";
import { NotesPanel } from "../../review/NotesPanel";
import { PlayerBar } from "../../review/PlayerBar";
import { ReadingPanel } from "../../review/ReadingPanel";
import { SuggestionsPanel } from "../../review/SuggestionsPanel";
import { isScoring } from "../../review/Takes";
import type { Composer } from "../../review/Notes";
import { Transcript } from "../../review/Transcript";
import { TurnsPanel } from "../../review/TurnsPanel";
import { Badge, ErrorText, PageHeader } from "../../ui";

const POLL_MS = 4000;
/** Up to this width app.css no longer places the side pane beside the transcript. */
const ONE_PANE = "(max-width: 64rem)";

export default function LessonPage() {
  const params = useParams();
  return (
    <Show when={params.id} keyed>
      {(id) => <Lesson id={id} />}
    </Show>
  );
}

function Lesson(props: { id: string }) {
  const review = createRead(() => loadReview(props.id));
  return (
    <Errored
      fallback={(cause) => (
        <>
          <PageHeader title="Lesson" />
          <ErrorText>{errorMessage(cause())}</ErrorText>
          <p>
            <a href="/">Go to your lessons</a>
          </p>
        </>
      )}
    >
      <Loading
        fallback={
          <>
            <PageHeader title="Lesson" />
            <p class="muted">Loading…</p>
          </>
        }
      >
        <LoadedLesson review={review} />
      </Loading>
    </Errored>
  );
}

/** Whether the server is still working on something this page shows. */
function isWaiting({ lesson, analysis, agenda }: Review): boolean {
  return (
    lesson.status === "recording" ||
    lesson.status === "processing" ||
    (analysis?.run != null && isRunActive(analysis.run.status)) ||
    agenda.some((item) => isScoring(item.takes))
  );
}

function LoadedLesson(props: { review: Read<Review> }) {
  const reload = () => refresh(props.review);
  createPoll(reload, () => (isWaiting(props.review()) ? POLL_MS : null));
  return (
    <Show
      when={props.review().lesson.status === "planned"}
      fallback={<LessonReview review={props.review()} reload={reload} />}
    >
      <PlannedLesson review={props.review()} reload={reload} />
    </Show>
  );
}

function titleOf({ lesson }: Review): string {
  if (lesson.title) return lesson.title;
  if (lesson.status === "planned") return "Next lesson";
  const partner = lesson.viewerRole === "tutor" ? lesson.studentName : lesson.tutorName;
  return partner ? `Lesson with ${partner}` : "Lesson";
}

function PlannedLesson(props: { review: Review; reload: () => void }) {
  const navigate = useNavigate();
  const removing = createTask();
  const remove = () => {
    if (window.confirm("Delete this plan and everything on it?"))
      void removing.run(
        () => removePlan(props.review.lesson.id),
        () => navigate("/"),
      );
  };
  return (
    <>
      <PageHeader title={titleOf(props.review)}>
        <Badge tone={LESSON_STATUS.planned.tone}>{LESSON_STATUS.planned.label}</Badge>
      </PageHeader>
      <TitleEditor review={props.review} reload={props.reload} />
      <p class="notice">
        Your next lesson room records into this plan. Until then, both of you can add topics and readings, and
        record yourselves practising each one.
      </p>
      <AgendaPanel review={props.review} reload={props.reload} />
      <div class="row">
        <button type="button" class="button quiet danger" disabled={removing.busy()} onClick={remove}>
          Delete plan
        </button>
      </div>
      <ErrorText>{removing.error()}</ErrorText>
    </>
  );
}

/** The lesson's name, editable by either side. */
function TitleEditor(props: { review: Review; reload: () => void }) {
  const saved = createMemo(() => props.review.lesson.title ?? "");
  const [title, setTitle] = createSignal(() => saved());
  const saving = createTask();
  const save = (event: SubmitEvent) => {
    event.preventDefault();
    const name = title().trim() || null;
    void saving.run(() => renameLesson(props.review.lesson.id, name), props.reload);
  };
  return (
    <form class="row" onSubmit={save}>
      <input
        class="input grow"
        aria-label="Lesson title"
        placeholder="Name this lesson, such as “Countries”"
        maxlength={MAX_TITLE_LENGTH}
        value={title()}
        onInput={(event) => setTitle(event.currentTarget.value)}
      />
      <Show when={title().trim() !== saved()}>
        <button type="submit" class="button small">
          Save title
        </button>
      </Show>
      <ErrorText>{saving.error()}</ErrorText>
    </form>
  );
}

type Tab = "transcript" | "questions" | "notes" | "plan" | "reading" | "interview" | "suggestions";

const counted = (label: string, total: number) => (total > 0 ? `${label} ${total}` : label);

function tabsOf({
  annotations,
  agenda,
  turns,
  segments,
  analysis,
  lesson,
}: Review): { id: Tab; label: string }[] {
  const readings = agenda.filter((item) => item.kind === "reading").length;
  return [
    ...(turns.length > 0 ? [{ id: "questions" as const, label: counted("Questions", turns.length) }] : []),
    { id: "notes", label: counted("Notes", annotations.length) },
    { id: "plan", label: counted("Plan", agenda.length) },
    ...(readings > 0 ? [{ id: "reading" as const, label: counted("Reading", readings) }] : []),
    { id: "interview", label: counted("Interview", segments.length) },
    ...(analysis && !lesson.readOnly
      ? [{ id: "suggestions" as const, label: counted("Suggestions", analysis.suggestions.length) }]
      : []),
  ];
}

function LessonReview(props: { review: Review; reload: () => void }) {
  const lesson = () => props.review.lesson;
  const lines = () => props.review.lines;
  const editable = () => !lesson().readOnly;
  const canTag = () => lesson().viewerRole === "tutor" && editable();
  const length = () => {
    const { startedAt, endedAt } = lesson();
    return endedAt === null ? null : formatLength(endedAt - startedAt);
  };

  const player = createPlayer(() => props.review.audio);
  // The line a search result links to with ?line=, or the first one.
  const location = useLocation();
  const linked = createMemo(() => {
    const id = new URLSearchParams(location.search).get("line");
    return Math.max(
      0,
      lines().findIndex((line) => line.id === id),
    );
  });
  const [current, setCurrent] = createSignal(() => linked());
  const [composer, setComposer] = createSignal<Composer | null>(null);
  const [span, setSpan] = createSignal<Span | null>(null);
  // A lesson held around questions opens on them; a link to one line opens on the transcript.
  const opensOn = createMemo((): Tab =>
    props.review.turns.length > 0 && !new URLSearchParams(location.search).has("line")
      ? "questions"
      : "transcript",
  );
  const [chosen, setChosen] = createSignal<Tab>(() => opensOn());
  // A narrow screen shows one pane at a time, so the transcript is a tab there.
  // A wide one always shows the transcript, and the notes stand in for that tab.
  const onePane = createMedia(ONE_PANE);
  const tab = (): Tab => (chosen() === "transcript" && !onePane() ? "notes" : chosen());
  const tabs = () => [
    ...(onePane() ? [{ id: "transcript" as const, label: "Transcript" }] : []),
    ...tabsOf(props.review),
  ];
  let panes!: HTMLDivElement;
  let transcriptScroll: number | null = null;

  /** Shows a tab. On a narrow screen the transcript comes back at the reader's place. */
  const show = (next: Tab) => {
    if (next === tab()) return;
    if (onePane() && tab() === "transcript") transcriptScroll = window.scrollY;
    setChosen(next);
    // The new pane must be laid out before the page can scroll to it.
    flush();
    if (!onePane()) return;
    panes
      .querySelector('[role="tab"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (next === "transcript" && transcriptScroll !== null) window.scrollTo(0, transcriptScroll);
    else panes.scrollIntoView({ block: "start" });
  };
  const [renaming, setRenaming] = createSignal(false);
  const [follow, setFollow] = createSignal(true);

  const play = (index: number) => {
    const line = lines()[index];
    if (!line) return;
    setCurrent(index);
    if (player.playing() && player.activeKey() === line.id) player.stop();
    else if (player.status() === "ready" && player.available(line)) player.play(line.id, line);
  };

  const jump = (lineId: string) => {
    const index = lines().findIndex((line) => line.id === lineId);
    if (index < 0) return;
    setCurrent(index);
    if (!onePane() || tab() === "transcript") return;
    show("transcript");
    panes.querySelector(".line[data-current]")?.scrollIntoView({ block: "center" });
  };

  const compose = (next: Composer) => {
    jump(next.lineId);
    if (editable()) setComposer(next);
  };

  const tagSpan = (next: Span) => {
    setSpan(next);
    show("interview");
  };

  createKeys((key) => {
    if (key === "j" || key === "ArrowDown") {
      setCurrent((index) => Math.min(lines().length - 1, index + 1));
      return true;
    }
    if (key === "k" || key === "ArrowUp") {
      setCurrent((index) => Math.max(0, index - 1));
      return true;
    }
    if (key === " ") {
      play(current());
      return true;
    }
    if (key === "p" && player.status() === "ready") {
      if (player.playing() && player.activeKey() === RECORDING_KEY) player.stop();
      else player.playFrom(player.position());
      return true;
    }
    const line = lines()[current()];
    if (key === "n" && line && editable()) {
      setComposer({ lineId: line.id, range: null });
      return true;
    }
    return false;
  });

  return (
    <>
      <PageHeader title={titleOf(props.review)}>
        <span class="muted">
          {formatDateTime(lesson().startedAt)}
          <Show when={length()}>{(text) => <> · {text()}</>}</Show>
        </span>
        <Badge tone={LESSON_STATUS[lesson().status].tone}>{LESSON_STATUS[lesson().status].label}</Badge>
        <Show when={editable()}>
          <button type="button" class="button quiet small" onClick={() => setRenaming((on) => !on)}>
            {renaming() ? "Done" : "Rename"}
          </button>
        </Show>
      </PageHeader>
      <Show when={renaming()}>
        <TitleEditor review={props.review} reload={props.reload} />
      </Show>
      <Show when={lesson().readOnly}>
        <p class="notice">
          This lesson is from a past partnership. You can read and replay it, and keep studying its cards, but
          nobody can change its notes or plan.
        </p>
      </Show>
      <Show when={lesson().status === "recording"}>
        <p class="notice">The lesson is still being captured. New lines appear as they arrive.</p>
      </Show>
      <Show when={lesson().status === "processing"}>
        <p class="notice">The recording is being processed. This page updates by itself.</p>
      </Show>
      <audio ref={player.attach} preload="auto" hidden />
      <div class="review" ref={panes}>
        <section
          class="transcript-pane stack-sm"
          aria-label="Transcript"
          hidden={onePane() && tab() !== "transcript"}
        >
          <p class="muted keys">
            <span class="key-hints">
              <kbd>j</kbd> <kbd>k</kbd> move
              <Show when={props.review.audio !== null}>
                {" "}
                · <kbd>space</kbd> play the line · <kbd>p</kbd> play on
              </Show>
              <Show when={editable()}>
                {" "}
                · <kbd>n</kbd> note the line
              </Show>
              .{" "}
            </span>
            <Show when={editable()}>
              Select words to note them
              {canTag() && ", or select across lines to tag an answer"}.
            </Show>
          </p>
          <Show
            when={
              props.review.audio === null && !["recording", "processing"].includes(props.review.lesson.status)
            }
          >
            <p class="muted">This lesson has no recording, so lines do not play.</p>
          </Show>
          <PlayerBar
            player={player}
            lines={lines()}
            current={current()}
            follow={follow()}
            onFollow={setFollow}
            onLine={setCurrent}
          />
          <ErrorText>{player.error()}</ErrorText>
          <Transcript
            review={props.review}
            player={player}
            current={current()}
            isTutor={canTag()}
            composer={composer()}
            onPlay={play}
            onCompose={setComposer}
            onSpan={tagSpan}
            reload={props.reload}
          />
        </section>
        <aside class="side-pane stack">
          <div class="tabs" role="tablist">
            <For each={tabs()} keyed={(item) => item.id}>
              {(item) => (
                <button
                  type="button"
                  role="tab"
                  class="tab"
                  aria-selected={tab() === item().id ? "true" : "false"}
                  onClick={() => show(item().id)}
                >
                  {item().label}
                </button>
              )}
            </For>
          </div>
          <Switch>
            <Match when={tab() === "questions"}>
              <TurnsPanel review={props.review} onJump={jump} reload={props.reload} />
            </Match>
            <Match when={tab() === "notes"}>
              <NotesPanel review={props.review} onJump={jump} reload={props.reload} />
            </Match>
            <Match when={tab() === "plan"}>
              <AgendaPanel review={props.review} reload={props.reload} />
            </Match>
            <Match when={tab() === "reading"}>
              <ReadingPanel review={props.review} player={player} onNote={compose} onJump={jump} />
            </Match>
            <Match when={tab() === "interview"}>
              <InterviewPanel
                review={props.review}
                isTutor={canTag()}
                span={span()}
                onSpanDone={() => setSpan(null)}
                onJump={jump}
                reload={props.reload}
              />
            </Match>
            <Match when={tab() === "suggestions" && props.review.analysis}>
              {(analysis) => (
                <SuggestionsPanel
                  review={props.review}
                  analysis={analysis()}
                  onJump={jump}
                  reload={props.reload}
                />
              )}
            </Match>
          </Switch>
        </aside>
      </div>
    </>
  );
}
