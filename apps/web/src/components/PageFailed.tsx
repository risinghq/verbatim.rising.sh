import { Show } from "solid-js";
import { errorMessage, isNotFound } from "../lib/api";
import { LinkButton } from "../ui/Button";
import { Empty } from "../ui/Empty";
import { PageHeader } from "../ui/PageHeader";
import { Reload } from "../ui/Ready";

/** Stands in for a page that is not there. */
export function PageMissing(props: { title: string; message: string }) {
  return (
    <>
      <PageHeader title={props.title} />
      <Empty title={props.message}>
        <LinkButton href="/">Go to your lessons</LinkButton>
      </Empty>
    </>
  );
}

/** Stands in for a page that did not open. The menu still leads to the others. */
export function PageFailed(props: { title: string; cause: unknown }) {
  return (
    <Show
      when={!isNotFound(props.cause)}
      fallback={<PageMissing title={props.title} message={errorMessage(props.cause)} />}
    >
      <PageHeader title={props.title} />
      <div role="alert">
        <Empty title={errorMessage(props.cause)}>
          <Reload />
        </Empty>
      </div>
    </Show>
  );
}
