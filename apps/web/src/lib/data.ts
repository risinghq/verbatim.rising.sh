import {
  type Accessor,
  action,
  createEffect,
  createMemo,
  createOptimistic,
  createSignal,
  type SourceAccessor,
} from "solid-js";
import { errorMessage } from "./api";

/** An accessor that `refresh` can load again. */
export type Read<T> = SourceAccessor<T>;

/**
 * Server data a page shows. `refresh(read)` loads it again. A reload that fails
 * keeps the value on screen, so one dropped poll does not take the page down.
 */
export function createRead<T>(load: () => Promise<T>): Read<T> {
  return createMemo<T>(async (shown?: T) => {
    try {
      return await load();
    } catch (cause) {
      if (shown !== undefined) return shown;
      throw cause;
    }
  });
}

export type Task = {
  busy: Accessor<boolean>;
  error: Accessor<string | null>;
  /** Runs the work, then `after` with its result. What `after` writes and refreshes shows in one step. */
  run: <T>(work: () => Promise<T>, after?: (result: T) => void) => Promise<void>;
};

/** One thing a person asks the app to do, with its busy flag and its failure. */
export function createTask(): Task {
  const [busy, setBusy] = createOptimistic(false);
  const [error, setError] = createSignal<string | null>(null);

  function run<T>(work: () => Promise<T>, after?: (result: T) => void): Promise<void> {
    const steps = action(function* (): Generator<Promise<T>, void, T> {
      setBusy(true);
      try {
        const result = yield work();
        setError(null);
        after?.(result);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    });
    return steps();
  }

  return { busy, error: () => (busy() ? null : error()), run };
}

/** Calls `tick` on an interval while `every` gives one. */
export function createPoll(tick: () => void, every: Accessor<number | null>): void {
  const interval = createMemo(every);
  createEffect(interval, (ms) => {
    if (ms === null) return;
    const timer = setInterval(tick, ms);
    return () => clearInterval(timer);
  });
}
