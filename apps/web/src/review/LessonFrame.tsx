import { type Component, createMemo, createSignal, Errored, Loading, refresh, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useParams } from "@solidjs/router";
import { Pencil } from "@lucide/solid";
import { MAX_TITLE_LENGTH } from "../shared/lesson";
import type { Review } from "../shared/review";
import { renameLesson, review as loadReview } from "../data/lessons";
import { errorMessage } from "../lib/api";
import { createPoll, createRead, createTask } from "../lib/data";
import { isRunActive, isUnderway } from "../lib/labels";
import { Button } from "../ui/Button";
import { ErrorText } from "../ui/ErrorText";
import { PageHeader } from "../ui/PageHeader";
import { isScoring } from "../components/Takes";

const POLL_MS = 4000;

export type LessonViewProps = { review: Review; reload: () => void };

/** Loads the lesson the address names and keeps it fresh while the server works on it. */
export function LessonFrame(props: { view: Component<LessonViewProps>; wide?: boolean }) {
  const params = useParams();
  return (
    <Show when={params.id} keyed>
      {(id) => <Lesson id={id} view={props.view} wide={props.wide} />}
    </Show>
  );
}

function Lesson(props: { id: string; view: Component<LessonViewProps>; wide?: boolean }) {
  const review = createRead(() => loadReview(props.id));
  return (
    <Errored
      fallback={(cause) => (
        <>
          <PageHeader title="Lesson" />
          <ErrorText>{errorMessage(cause())}</ErrorText>
          <p>
            <a class="line-link" href="/">
              Go to your lessons
            </a>
          </p>
        </>
      )}
    >
      <Loading
        fallback={
          <>
            <PageHeader title="Lesson" wide={props.wide} />
            <p class="muted">Loading…</p>
          </>
        }
      >
        <LoadedLesson review={review()} reload={() => refresh(review)} view={props.view} />
      </Loading>
    </Errored>
  );
}

/** Whether the server is still working on something a lesson's pages show. */
function isWaiting({ lesson, analysis, agenda }: Review): boolean {
  return (
    isUnderway(lesson.status) ||
    (analysis?.run != null && isRunActive(analysis.run.status)) ||
    agenda.some((item) => isScoring(item.takes))
  );
}

function LoadedLesson(props: LessonViewProps & { view: Component<LessonViewProps> }) {
  createPoll(
    () => props.reload(),
    () => (isWaiting(props.review) ? POLL_MS : null),
  );
  return <props.view review={props.review} reload={props.reload} />;
}

export function titleOf({ lesson }: Review): string {
  if (lesson.title) return lesson.title;
  if (lesson.status === "planned") return "Next lesson";
  const partner = lesson.viewerRole === "tutor" ? lesson.studentName : lesson.tutorName;
  return partner ? `Lesson with ${partner}` : "Lesson";
}

/** The lesson's title bar. Either side can rename the lesson from it. */
export function LessonHeader(
  props: LessonViewProps & { detail?: string; scrolls?: boolean; wide?: boolean; children?: JSX.Element },
) {
  const [renaming, setRenaming] = createSignal(false);
  return (
    <>
      <PageHeader
        title={titleOf(props.review)}
        detail={props.detail}
        scrolls={props.scrolls}
        wide={props.wide}
      >
        {props.children}
        <Show when={!props.review.lesson.readOnly && !renaming()}>
          <Button
            variant="quiet"
            aria-label="Rename the lesson"
            title="Rename the lesson"
            onClick={() => setRenaming(true)}
          >
            <Pencil size={16} aria-hidden="true" />
          </Button>
        </Show>
      </PageHeader>
      <Show when={renaming()}>
        <TitleEditor review={props.review} reload={props.reload} onClose={() => setRenaming(false)} />
      </Show>
    </>
  );
}

function TitleEditor(props: LessonViewProps & { onClose: () => void }) {
  const saved = createMemo(() => props.review.lesson.title ?? "");
  const [title, setTitle] = createSignal(() => saved());
  const saving = createTask();
  const save = (event: SubmitEvent) => {
    event.preventDefault();
    const name = title().trim() || null;
    void saving.run(
      () => renameLesson(props.review.lesson.id, name),
      () => {
        props.reload();
        props.onClose();
      },
    );
  };
  return (
    <form class="row wrap" onSubmit={save}>
      <input
        class="grow"
        aria-label="Lesson title"
        placeholder="Name this lesson, such as “Countries”"
        maxlength={MAX_TITLE_LENGTH}
        value={title()}
        onInput={(event) => setTitle(event.currentTarget.value)}
      />
      <Button type="submit" disabled={saving.busy()}>
        Save
      </Button>
      <Button variant="quiet" onClick={() => props.onClose()}>
        Cancel
      </Button>
      <ErrorText>{saving.error()}</ErrorText>
    </form>
  );
}
