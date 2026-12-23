import type { JSX } from "@solidjs/web";
import { Errored, Loading } from "solid-js";
import { errorMessage } from "../lib/api";
import { Button } from "./Button";
import { ErrorText } from "./ErrorText";

/** Loads the page again. A deploy may have replaced the files it needs, so a retry in place is not enough. */
export function Reload() {
  return (
    <div>
      <Button onClick={() => window.location.reload()}>Try again</Button>
    </div>
  );
}

/** Shows its children once the data they read has loaded, or why it did not load. */
export function Ready(props: { children: JSX.Element }) {
  return (
    <Errored
      fallback={(cause) => (
        <div class="stack-sm">
          <ErrorText>{errorMessage(cause())}</ErrorText>
          <Reload />
        </div>
      )}
    >
      <Loading fallback={<p class="muted">Loading…</p>}>{props.children}</Loading>
    </Errored>
  );
}

/** For a detail that stays out until its data is there. The page's own `Ready` reports a failure. */
export function WhenLoaded(props: { children: JSX.Element }) {
  return (
    <Errored fallback={null}>
      <Loading>{props.children}</Loading>
    </Errored>
  );
}
