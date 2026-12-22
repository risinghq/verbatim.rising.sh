import { createMemo, createSignal, flush, For, Match, onSettled, Show, Switch } from "solid-js";
import { useLocation, useNavigate } from "@solidjs/router";
import type { Review } from "@verbatim/contract";
import { removePlan } from "../../../data/lessons";
import { createTask } from "../../../lib/data";
import { formatDateTime, formatLength } from "../../../lib/format";
import { createKeys } from "../../../lib/keys";
import { LESSON_STATUS } from "../../../lib/labels";
import { createMedia } from "../../../lib/media";
import { createPlayer, RECORDING_KEY } from "../../../lib/player";
import { AgendaPanel } from "../../../review/AgendaPanel";
import { InterviewPanel, type Span } from "../../../review/InterviewPanel";
import { LessonFrame, LessonHeader, type LessonViewProps } from "../../../review/LessonFrame";
import type { Composer } from "../../../review/Notes";
import { NotesPanel } from "../../../review/NotesPanel";
import { PlayerBar } from "../../../review/PlayerBar";
import { ReadingPanel } from "../../../review/ReadingPanel";
import { FindSlips, SuggestedNotes } from "../../../review/SuggestionsPanel";
import { Transcript } from "../../../review/Transcript";
import { TurnsPanel } from "../../../review/TurnsPanel";
import { Badge, ErrorText } from "../../../ui";

/** Up to this width app.css no longer places the side pane beside the transcript. */
const ONE_PANE = "(max-width: 64rem)";

export default function LessonPage() {
  return <LessonFrame view={LessonView} />;
}

function LessonView(props: LessonViewProps) {
  return (
    <Show when={props.review.lesson.status === "planned"} fallback={<LessonReview {...props} />}>
      <PlannedLesson {...props} />
    </Show>
  );
}

function PlannedLesson(props: LessonViewProps) {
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
      <LessonHeader review={props.review} reload={props.reload} />
      <p class="muted">
        Your next lesson records into this plan.
        {props.review.lesson.viewerRole === "student" &&
          " Until then, you can record yourself practising each part."}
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

type Tab = "transcript" | "notes" | "answers" | "reading";

const counted = (label: string, total: number) => (total > 0 ? `${label} ${total}` : label);

/** The side pane's tabs. Answers and Reading show only in a lesson that has them. */
function tabsOf(
  { annotations, agenda, turns, segments }: Review,
  tagging: boolean,
): { id: Tab; label: string }[] {
  const answers = turns.length + segments.length;
  const readings = agenda.filter((item) => item.kind === "reading").length;
  return [
    { id: "notes", label: counted("Notes", annotations.length) },
    ...(answers > 0 || tagging ? [{ id: "answers" as const, label: counted("Answers", answers) }] : []),
    ...(readings > 0 ? [{ id: "reading" as const, label: counted("Reading", readings) }] : []),
  ];
}

function LessonReview(props: LessonViewProps) {
  const lesson = () => props.review.lesson;
  const lines = () => props.review.lines;
  const editable = () => !lesson().readOnly;
  const canTag = () => lesson().viewerRole === "tutor" && editable();
  const analysis = () => (editable() ? props.review.analysis : null);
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
      ? "answers"
      : "transcript",
  );
  const [chosen, setChosen] = createSignal<Tab>(() => opensOn());
  // A narrow screen shows one pane at a time, so the transcript is a tab there.
  // A wide one always shows the transcript, and the notes stand in for that tab.
  const onePane = createMedia(ONE_PANE);
  const tabs = createMemo(() => [
    ...(onePane() ? [{ id: "transcript" as const, label: "Transcript" }] : []),
    ...tabsOf(props.review, span() !== null),
  ]);
  // Removing the last answer takes its tab away, and the notes stand in for it too.
  const tab = (): Tab => (tabs().some((item) => item.id === chosen()) ? chosen() : "notes");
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

  const [follow, setFollow] = createSignal(true);
  const playingOn = () => player.playing() && player.activeKey() === RECORDING_KEY;
  // Scrolling by hand means the reader is looking elsewhere, so the page stops moving under them.
  const letGo = (event: Event) => {
    const onPlayer = event.target instanceof Element && event.target.closest(".player-bar") !== null;
    if (playingOn() && !onPlayer) setFollow(false);
  };
  onSettled(() => {
    window.addEventListener("wheel", letGo, { passive: true });
    window.addEventListener("touchmove", letGo, { passive: true });
    return () => {
      window.removeEventListener("wheel", letGo);
      window.removeEventListener("touchmove", letGo);
    };
  });

  const playOn = (recordingMs: number) => {
    setFollow(true);
    player.playFrom(recordingMs);
  };
  /** Plays the recording from a line on, or stops at a second press of the line being said. */
  const playFromLine = (index: number) => {
    const line = lines()[index];
    if (!line) return;
    const stops = playingOn() && index === current();
    setCurrent(index);
    if (stops) player.stop();
    else playOn(line.startMs - player.offsetMs());
  };
  const playLine = (index: number) => {
    const line = lines()[index];
    if (!line) return;
    if (player.playing() && player.activeKey() === line.id) player.stop();
    else if (player.status() === "ready" && player.available(line)) player.play(line.id, line);
  };
  const move = (by: number) => {
    setFollow(false);
    setCurrent((index) => Math.max(0, Math.min(lines().length - 1, index + by)));
  };

  const jump = (lineId: string) => {
    const index = lines().findIndex((line) => line.id === lineId);
    if (index < 0) return;
    setFollow(false);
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
    flush();
    show("answers");
  };

  createKeys((key) => {
    if (key === "j" || key === "ArrowDown") {
      move(1);
      return true;
    }
    if (key === "k" || key === "ArrowUp") {
      move(-1);
      return true;
    }
    if (key === " ") {
      playLine(current());
      return true;
    }
    if (key === "p" && player.status() === "ready") {
      if (playingOn()) player.stop();
      else playOn(player.position());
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
      <LessonHeader review={props.review} reload={props.reload}>
        <span class="muted">
          {formatDateTime(lesson().startedAt)}
          <Show when={length()}>{(text) => <> · {text()}</>}</Show>
        </span>
        <Show when={lesson().status !== "ready"}>
          <Badge tone={LESSON_STATUS[lesson().status].tone}>{LESSON_STATUS[lesson().status].label}</Badge>
        </Show>
        <Show when={editable() || props.review.agenda.length > 0}>
          <a class="button small" href={`/lessons/${lesson().id}/plan`}>
            {counted("Plan", props.review.agenda.length)}
          </a>
        </Show>
      </LessonHeader>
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
          <PlayerBar
            player={player}
            lines={lines()}
            follow={follow()}
            onFollow={() => setFollow(true)}
            onPlay={playOn}
            onLine={setCurrent}
          />
          <ErrorText>{player.error()}</ErrorText>
          <Transcript
            review={props.review}
            player={player}
            current={current()}
            isTutor={canTag()}
            composer={composer()}
            onPlay={playFromLine}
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
            <Match when={tab() === "notes"}>
              <Show when={analysis()}>
                {(found) => (
                  <SuggestedNotes
                    review={props.review}
                    analysis={found()}
                    onJump={jump}
                    reload={props.reload}
                  />
                )}
              </Show>
              <NotesPanel review={props.review} onJump={jump} reload={props.reload} />
              <Show when={props.review.audio !== null && analysis()}>
                {(found) => <FindSlips lessonId={lesson().id} run={found().run} reload={props.reload} />}
              </Show>
            </Match>
            <Match when={tab() === "answers"}>
              <Show when={props.review.turns.length > 0}>
                <TurnsPanel review={props.review} onJump={jump} reload={props.reload} />
              </Show>
              <InterviewPanel
                review={props.review}
                isTutor={canTag()}
                span={span()}
                onSpanDone={() => setSpan(null)}
                onJump={jump}
                reload={props.reload}
              />
            </Match>
            <Match when={tab() === "reading"}>
              <ReadingPanel review={props.review} player={player} onNote={compose} onJump={jump} />
            </Match>
          </Switch>
        </aside>
      </div>
    </>
  );
}
