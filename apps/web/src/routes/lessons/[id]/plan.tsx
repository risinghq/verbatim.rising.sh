import { AgendaPanel } from "../../../review/AgendaPanel";
import { LessonFrame, type LessonViewProps, titleOf } from "../../../review/LessonFrame";
import { PageHeader } from "../../../ui/PageHeader";

/** What the pair planned for a lesson that was held, apart from its transcript. */
export default function PlanPage() {
  return <LessonFrame view={Plan} />;
}

function Plan(props: LessonViewProps) {
  return (
    <>
      <PageHeader
        title="Plan"
        back={{ href: `/lessons/${props.review.lesson.id}`, label: titleOf(props.review) }}
      />
      <AgendaPanel review={props.review} reload={props.reload} />
    </>
  );
}
