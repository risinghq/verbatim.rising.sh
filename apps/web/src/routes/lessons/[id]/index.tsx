import { Show } from "solid-js";
import { useNavigate } from "@solidjs/router";
import { removePlan } from "../../../data/lessons";
import { createTask } from "../../../lib/data";
import { AgendaPanel } from "../../../review/AgendaPanel";
import { LessonFrame, LessonHeader, type LessonViewProps } from "../../../review/LessonFrame";
import { LessonReview } from "../../../review/LessonReview";
import { Button } from "../../../ui/Button";
import { ErrorText } from "../../../ui/ErrorText";

export default function LessonPage() {
  return <LessonFrame view={LessonView} wide />;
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
        <Button variant="quiet-danger" disabled={removing.busy()} onClick={remove}>
          Delete plan
        </Button>
      </div>
      <ErrorText>{removing.error()}</ErrorText>
    </>
  );
}
