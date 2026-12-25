import { createSignal, flush, Match, Show, Switch } from "solid-js";
import { useLocation } from "@solidjs/router";
import { formatDateTime, formatLength } from "../lib/format";
import { createKeys } from "../lib/keys";
import { isUnderway, LESSON_STATUS } from "../lib/labels";
import { Badge } from "../ui/Badge";
import { Empty } from "../ui/Empty";
import { ErrorText } from "../ui/ErrorText";
import { Notice } from "../ui/Notice";
import { Tabs } from "../ui/Tabs";
import { InterviewPanel, type Span } from "./InterviewPanel";
import { LessonHeader, type LessonViewProps } from "./LessonFrame";
import { createInk } from "../marks/createInk";
import { DrawButton, InkTools } from "../marks/InkTools";
import type { Composer } from "../marks/Notes";
import { NotesPanel } from "./NotesPanel";
import { createPanes } from "./panes";
import { createPlayback } from "./playback";
import { PlayerBar } from "./PlayerBar";
import { ReadingPanel } from "./ReadingPanel";
import { FindSlips, SuggestedNotes } from "./SuggestionsPanel";
import { Transcript } from "./Transcript";
import { TurnsPanel } from "./TurnsPanel";
import styles from "./LessonReview.module.css";

/** Nothing was caught of the lesson yet, so there is nothing to read, play or note. */
const isBlank = ({ audio, lines, annotations, turns, segments }: LessonViewProps["review"]) =>
  audio === null && lines.length + annotations.length + turns.length + segments.length === 0;

/** A lesson that was held. */
export function LessonReview(props: LessonViewProps) {
  return (
    <>
      <HeldHeader {...props} />
      <LessonNotices lesson={props.review.lesson} />
      <Show
        when={!isBlank(props.review)}
        fallback={
          <Show when={!isUnderway(props.review.lesson.status)}>
            <Empty title="Nothing was recorded" />
          </Show>
        }
      >
        <LessonPanes {...props} />
      </Show>
    </>
  );
}

/** The transcript and recording, beside what the pair made of them. */
function LessonPanes(props: LessonViewProps) {
  const lesson = () => props.review.lesson;
  const editable = () => !lesson().readOnly;
  const canTag = () => lesson().viewerRole === "tutor" && editable();
  const analysis = () => (editable() ? props.review.analysis : null);

  const location = useLocation();
  // A search result links to its line with ?line=.
  const linkedLine = () => new URLSearchParams(location.search).get("line");
  const [composer, setComposer] = createSignal<Composer | null>(null);
  const [span, setSpan] = createSignal<Span | null>(null);
  const playback = createPlayback(() => props.review, linkedLine);
  const { player } = playback;
  const ink = createInk({
    lessonId: () => lesson().id,
    ink: () => props.review.ink,
    reload: () => props.reload(),
  });
  const drawing = () => ink.mode() !== "off";
  const panes = createPanes({ review: () => props.review, tagging: () => span() !== null, linkedLine });

  const jump = (lineId: string) => {
    if (playback.goTo(lineId)) panes.revealLine();
  };
  const compose = (next: Composer) => {
    jump(next.lineId);
    if (editable()) setComposer(next);
  };
  const tagSpan = (next: Span) => {
    setSpan(next);
    // The Answers tab may exist only once there is a span to tag.
    flush();
    panes.show("answers");
  };

  createKeys((key) => {
    switch (key) {
      case "j":
      case "ArrowDown":
        playback.move(1);
        return true;
      case "k":
      case "ArrowUp":
        playback.move(-1);
        return true;
      case " ":
        playback.toggleLine();
        return true;
      case "p":
        return playback.toggleRecording();
      case "n": {
        const line = props.review.lines[playback.current()];
        if (!line || !editable()) return false;
        setComposer({ lineId: line.id, range: null });
        return true;
      }
      default:
        return false;
    }
  });

  return (
    <>
      <audio ref={player.attach} preload="auto" hidden />
      <div class={styles.review} ref={panes.attach}>
        <section
          class={["stack-sm", styles.transcript]}
          aria-label="Transcript"
          hidden={panes.transcriptHidden()}
        >
          <div class={styles.pinned} data-drawing={drawing() ? "" : undefined}>
            <div class={styles.player}>
              <PlayerBar
                player={player}
                lines={props.review.lines}
                follow={playback.following()}
                onFollow={playback.follow}
                onPlay={playback.playOn}
                onLine={playback.setCurrent}
              >
                <Show when={editable() && props.review.lines.length > 0}>
                  <DrawButton ink={ink} />
                </Show>
              </PlayerBar>
            </div>
            <Show when={drawing()}>
              <InkTools ink={ink} class={styles.tools} />
            </Show>
          </div>
          <ErrorText>{player.error()}</ErrorText>
          <ErrorText>{ink.error()}</ErrorText>
          <Transcript
            review={props.review}
            player={player}
            current={playback.current()}
            isTutor={canTag()}
            composer={composer()}
            ink={ink}
            onPlay={playback.playFromLine}
            onCompose={setComposer}
            onSpan={tagSpan}
            reload={props.reload}
          />
        </section>
        <aside class={["stack", styles.side]}>
          <Tabs class={styles.tabs} tabs={panes.tabs()} current={panes.tab()} onPick={panes.show} />
          <Switch>
            <Match when={panes.tab() === "notes"}>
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
            <Match when={panes.tab() === "answers"}>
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
            <Match when={panes.tab() === "reading"}>
              <ReadingPanel review={props.review} player={player} onNote={compose} onJump={jump} />
            </Match>
          </Switch>
        </aside>
      </div>
    </>
  );
}

function HeldHeader(props: LessonViewProps) {
  const lesson = () => props.review.lesson;
  const length = () => {
    const { startedAt, endedAt } = lesson();
    return endedAt === null ? null : formatLength(endedAt - startedAt);
  };
  const planned = () => props.review.agenda.length;
  return (
    <LessonHeader
      review={props.review}
      reload={props.reload}
      scrolls
      wide
      mark={
        <Show when={lesson().status === "incomplete" && !isBlank(props.review)}>
          <Badge tone={LESSON_STATUS[lesson().status].tone}>{LESSON_STATUS[lesson().status].label}</Badge>
        </Show>
      }
      detail={
        <>
          {[formatDateTime(lesson().startedAt), length()].filter(Boolean).join(" · ")}
          <Show when={!lesson().readOnly || planned() > 0}>
            {" · "}
            <a class="line-link" href={`/lessons/${lesson().id}/plan`}>
              {planned() > 0 ? `Plan (${planned()})` : "Plan"}
            </a>
          </Show>
        </>
      }
    />
  );
}

/** Why the lesson cannot be changed, or why it is not all here yet. */
function LessonNotices(props: { lesson: LessonViewProps["review"]["lesson"] }) {
  return (
    <>
      <Show when={props.lesson.readOnly}>
        <Notice>
          This lesson is from a past partnership. You can read and replay it, and keep studying its cards, but
          nobody can change its notes or plan.
        </Notice>
      </Show>
      <Show when={props.lesson.status === "recording"}>
        <Notice>The lesson is still being captured. New lines appear as they arrive.</Notice>
      </Show>
      <Show when={props.lesson.status === "processing"}>
        <Notice>The recording is being processed. This page updates by itself.</Notice>
      </Show>
    </>
  );
}
