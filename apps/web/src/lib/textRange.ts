/** Character ranges inside a transcript line, which never changes after capture. */

export type TextRange = { start: number; end: number };

/** Trims whitespace off a selection. A range that covers the whole line becomes null: a line note. */
export function trimRange(text: string, range: TextRange): TextRange | null {
  let start = Math.max(0, Math.min(range.start, range.end));
  let end = Math.min(text.length, Math.max(range.start, range.end));
  while (start < end && /\s/.test(text[start] ?? "")) start++;
  while (end > start && /\s/.test(text[end - 1] ?? "")) end--;
  if (start >= end || (start === 0 && end === text.length)) return null;
  return { start, end };
}

export type Piece<T> = { text: string; start: number; covering: T[] };

/** Cuts a line at every range boundary, so each piece knows the ranges over it. */
export function splitByRanges<T extends TextRange>(text: string, ranges: readonly T[]): Piece<T>[] {
  const usable = ranges.filter(
    (range) => range.start >= 0 && range.end <= text.length && range.start < range.end,
  );
  const cuts = [
    ...new Set([0, text.length, ...usable.flatMap((range) => [range.start, range.end])]),
  ].toSorted((a, b) => a - b);
  const pieces: Piece<T>[] = [];
  for (let index = 0; index < cuts.length - 1; index++) {
    const start = cuts[index] as number;
    const end = cuts[index + 1] as number;
    pieces.push({
      text: text.slice(start, end),
      start,
      covering: usable.filter((range) => range.start <= start && range.end >= end),
    });
  }
  return pieces;
}

function liveRange(): Range | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  return selection.getRangeAt(0);
}

/** The selection's offsets inside `container`, when the selection lies wholly inside it. */
export function selectionWithin(container: HTMLElement): TextRange | null {
  const range = liveRange();
  if (!range || !container.contains(range.startContainer) || !container.contains(range.endContainer)) {
    return null;
  }
  const before = document.createRange();
  before.selectNodeContents(container);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  return { start, end: start + range.toString().length };
}

/** Ids of the `[data-line]` elements whose text the selection overlaps. */
export function selectedLineIds(container: HTMLElement): string[] {
  const range = liveRange();
  if (!range || !container.contains(range.commonAncestorContainer)) return [];
  const ids: string[] = [];
  for (const element of container.querySelectorAll<HTMLElement>("[data-line]")) {
    const overlap = document.createRange();
    overlap.selectNodeContents(element);
    if (range.compareBoundaryPoints(Range.START_TO_START, overlap) > 0) {
      overlap.setStart(range.startContainer, range.startOffset);
    }
    if (range.compareBoundaryPoints(Range.END_TO_END, overlap) < 0) {
      overlap.setEnd(range.endContainer, range.endOffset);
    }
    if (!overlap.collapsed && overlap.toString().trim() !== "" && element.dataset.line) {
      ids.push(element.dataset.line);
    }
  }
  return ids;
}

/** What a selection covers: words of one line (null for all of it), or a run of lines. */
export type Picked =
  | { kind: "words"; lineId: string; range: TextRange | null }
  | { kind: "lines"; startLineId: string; endLineId: string };

export function pickedIn(container: HTMLElement): Picked | null {
  const ids = selectedLineIds(container);
  const first = ids[0];
  const last = ids.at(-1);
  if (!first || !last) return null;
  if (first !== last) return { kind: "lines", startLineId: first, endLineId: last };
  const element = container.querySelector<HTMLElement>(`[data-line="${CSS.escape(first)}"]`);
  const range = element ? selectionWithin(element) : null;
  if (!element || !range) return null;
  return { kind: "words", lineId: first, range: trimRange(element.textContent ?? "", range) };
}

/** The character range of each word in `text`. */
export function wordRanges(text: string): TextRange[] {
  return [...text.matchAll(/\S+/g)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** A DOM range over characters `start` to `end` of `element`'s text, across the marks that split it. */
export function charRange(element: HTMLElement, { start, end }: TextRange): Range | null {
  const range = document.createRange();
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let offset = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!started && start < offset + length) {
      range.setStart(node, start - offset);
      started = true;
    }
    if (started && end <= offset + length) {
      range.setEnd(node, end - offset);
      return range;
    }
    offset += length;
  }
  return null;
}
