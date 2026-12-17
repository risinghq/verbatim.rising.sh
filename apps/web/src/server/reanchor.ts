/** A line as the re-anchoring sees it: text on the lesson's timeline. */
export type Span = { id: string; text: string; startMs: number; endMs: number; ord: number };

const overlap = (a: Span, b: Span) => Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs);
const gap = (a: Span, b: Span) => Math.abs((a.startMs + a.endMs) / 2 - (b.startMs + b.endMs) / 2);

/**
 * The new lines that share time with the old one, most shared first. With
 * none, the nearest one. Caption times trail the speech by a second or two, so
 * the old line rarely matches one new line exactly.
 */
export function candidates(old: Span, next: Span[]): Span[] {
  const shared = next
    .filter((line) => overlap(old, line) > 0)
    .toSorted((a, b) => overlap(old, b) - overlap(old, a));
  if (shared.length > 0) return shared;
  const nearest = next.toSorted((a, b) => gap(old, a) - gap(old, b))[0];
  return nearest ? [nearest] : [];
}

export type Anchor = { lineId: string; charStart: number | null; charEnd: number | null };

/**
 * Where a note on the old line goes. A note on some words keeps them when one
 * of the new lines holds the same words, and covers the whole best line when
 * none does.
 */
export function moveNote(
  old: Span,
  range: { charStart: number | null; charEnd: number | null },
  next: Span[],
): Anchor | null {
  const lines = candidates(old, next);
  const best = lines[0];
  if (!best) return null;
  if (range.charStart === null || range.charEnd === null) {
    return { lineId: best.id, charStart: null, charEnd: null };
  }
  const words = old.text.slice(range.charStart, range.charEnd).trim().toLowerCase();
  for (const line of words ? lines : []) {
    const at = line.text.toLowerCase().indexOf(words);
    if (at >= 0) return { lineId: line.id, charStart: at, charEnd: at + words.length };
  }
  return { lineId: best.id, charStart: null, charEnd: null };
}

/** The new line that best stands in for the old one, for a tag's first or last line. */
export function moveLine(old: Span, next: Span[]): Span | null {
  return candidates(old, next)[0] ?? null;
}
