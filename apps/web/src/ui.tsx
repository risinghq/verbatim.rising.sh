import { createSignal, Errored, For, Loading, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { ChevronLeft } from "@lucide/solid";
import { errorMessage } from "./lib/api";
import type { Tone } from "./lib/labels";
import { splitByRanges } from "./lib/textRange";

export function Badge(props: { tone: Tone; title?: string; children: JSX.Element }) {
  return (
    <span class="badge" data-tone={props.tone} title={props.title}>
      {props.children}
    </span>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");

/** The Google photo, or the person's initials without one or when it fails to load. */
export function Avatar(props: { name: string; picture: string | null; large?: boolean }) {
  const [broken, setBroken] = createSignal<string | null>(null);
  const photo = () => (props.picture === broken() ? null : props.picture);
  const size = () => (props.large ? "avatar large" : "avatar");
  return (
    <Show
      when={photo()}
      fallback={
        <span class={size()} aria-hidden="true">
          {initials(props.name)}
        </span>
      }
    >
      {(src) => (
        <img
          class={size()}
          src={src()}
          alt=""
          referrerpolicy="no-referrer"
          onError={() => setBroken(props.picture)}
        />
      )}
    </Show>
  );
}

export function ErrorText(props: { children: JSX.Element }) {
  return (
    <Show when={props.children}>
      {(text) => (
        <p class="error" role="alert">
          {text()}
        </p>
      )}
    </Show>
  );
}

/** Loads the page again. A deploy may have replaced the files it needs, so a retry in place is not enough. */
export function Reload() {
  return (
    <div>
      <button type="button" class="button" onClick={() => window.location.reload()}>
        Try again
      </button>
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

/** A page's title bar. A page under another one names it in `back`. */
export function PageHeader(props: {
  title: string;
  back?: { href: string; label: string };
  /** Said beside the title, or under it where the bar is narrow. */
  detail?: string;
  children?: JSX.Element;
}) {
  return (
    <header class="page-header">
      <Show when={props.back}>
        {(back) => (
          <a
            class="button quiet small"
            href={back().href}
            aria-label={`Back to ${back().label}`}
            title={`Back to ${back().label}`}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </a>
        )}
      </Show>
      <div class="page-title">
        <h1>{props.title}</h1>
        <Show when={props.detail}>{(detail) => <span class="muted">{detail()}</span>}</Show>
      </div>
      {props.children}
    </header>
  );
}

/** A transcript line with one noted stretch marked. */
export function MarkedLine(props: { text: string; start: number | null; end: number | null }) {
  const pieces = () =>
    splitByRanges(
      props.text,
      props.start === null || props.end === null ? [] : [{ start: props.start, end: props.end }],
    );
  return (
    <For each={pieces()}>
      {(piece) => (piece.covering.length > 0 ? <mark>{piece.text}</mark> : piece.text)}
    </For>
  );
}

export function Empty(props: { title: string; children?: JSX.Element }) {
  return (
    <div class="empty">
      <p class="empty-title">{props.title}</p>
      {props.children}
    </div>
  );
}
