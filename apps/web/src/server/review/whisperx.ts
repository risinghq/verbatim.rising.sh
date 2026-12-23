import { UNCLEAR_WORD_SCORE, type HeardWord } from "../../shared/analysis";

/** Short words align too noisily to review. */
const MIN_WORD_LENGTH = 2;
/** A run proposes at most this many words, lowest confidence first. */
const MAX_SUGGESTIONS_PER_RUN = 40;
/** How far a word's timestamp may fall outside a transcript line and still belong to it. */
const LINE_MATCH_TOLERANCE_MS = 1_500;

type AlignedWord = { word?: unknown; start?: unknown; end?: unknown; score?: unknown };
/** One segment of WhisperX's aligned output, unchecked. */
export type AlignedSegment = { words?: unknown };
type LineBounds = { id: string; text: string; startMs: number; endMs: number; speakerId: string | null };
type CharRange = { start: number; end: number };
type FlaggedWord = {
  lineId: string;
  word: string;
  confidence: number;
  charStart?: number;
  charEnd?: number;
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const alignedWords = (segments: readonly AlignedSegment[]): (AlignedWord & { word: string })[] =>
  segments
    .flatMap((segment) => (Array.isArray(segment.words) ? (segment.words as AlignedWord[]) : []))
    .filter((raw): raw is AlignedWord & { word: string } => typeof raw.word === "string");

const withoutPunctuation = (raw: string) =>
  raw.replace(/^[^\p{L}\p{N}']+/u, "").replace(/[^\p{L}\p{N}']+$/u, "");

const escapeForRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * An unused occurrence of a word in line text. The line and WhisperX's own
 * transcript can differ, so a miss leaves the suggestion on the whole line.
 */
function locateWord(text: string, word: string, taken: readonly CharRange[]): CharRange | null {
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeForRegExp(word)}(?![\\p{L}\\p{N}])`, "giu");
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    const end = start + match[0].length;
    if (!taken.some((range) => range.start < end && range.end > start)) return { start, end };
  }
  return null;
}

/**
 * The transcript line nearest a time. Time is more reliable than text here. A
 * word too far from any line is dropped rather than given to another speaker.
 */
function lineAt(lines: readonly LineBounds[], lessonMs: number): LineBounds | null {
  let nearest: LineBounds | null = null;
  let nearestMs = Number.POSITIVE_INFINITY;
  for (const line of lines) {
    const awayMs = Math.max(line.startMs - lessonMs, lessonMs - line.endMs, 0);
    if (awayMs < nearestMs) {
      nearestMs = awayMs;
      nearest = line;
    }
  }
  return nearestMs <= LINE_MATCH_TOLERANCE_MS ? nearest : null;
}

/** The student's words that aligned badly enough to propose to the tutor. */
export function flagWords(input: {
  segments: readonly AlignedSegment[];
  lines: readonly LineBounds[];
  /** From the lesson start to the first audio sample. */
  audioOffsetMs: number;
  studentId: string;
}): { flagged: FlaggedWord[]; wordsRead: number } {
  const words = alignedWords(input.segments);
  const unclear: { line: LineBounds; word: string; confidence: number }[] = [];
  for (const raw of words) {
    // WhisperX could not place this word, which says nothing about how it was said.
    if (!isFiniteNumber(raw.start) || !isFiniteNumber(raw.score)) continue;
    const word = withoutPunctuation(raw.word);
    if (word.length < MIN_WORD_LENGTH || raw.score >= UNCLEAR_WORD_SCORE) continue;
    const line = lineAt(input.lines, raw.start * 1000 + input.audioOffsetMs);
    if (line?.speakerId !== input.studentId) continue;
    unclear.push({ line, word, confidence: raw.score });
  }

  const takenByLine = new Map<string, CharRange[]>();
  const flagged = unclear
    .toSorted((a, b) => a.confidence - b.confidence)
    .slice(0, MAX_SUGGESTIONS_PER_RUN)
    .map(({ line, word, confidence }): FlaggedWord => {
      const taken = takenByLine.get(line.id) ?? [];
      const range = locateWord(line.text, word, taken);
      if (range === null) return { lineId: line.id, word, confidence };
      takenByLine.set(line.id, [...taken, range]);
      return { lineId: line.id, word, confidence, charStart: range.start, charEnd: range.end };
    });
  return { flagged, wordsRead: words.length };
}

/**
 * Every word WhisperX heard, on the lesson clock. A word it could not place
 * takes the previous word's end and no score.
 */
export function heardWords(segments: readonly AlignedSegment[], audioOffsetMs: number): HeardWord[] {
  const heard: HeardWord[] = [];
  let lastMs = audioOffsetMs;
  for (const raw of alignedWords(segments)) {
    if (raw.word.trim() === "") continue;
    const start = isFiniteNumber(raw.start) ? raw.start : null;
    const startMs = start === null ? lastMs : Math.round(start * 1000) + audioOffsetMs;
    const endMs =
      start !== null && isFiniteNumber(raw.end) ? Math.round(raw.end * 1000) + audioOffsetMs : startMs;
    lastMs = Math.max(startMs, endMs);
    heard.push({
      word: raw.word.trim(),
      startMs,
      endMs: lastMs,
      score: start !== null && isFiniteNumber(raw.score) ? raw.score : null,
    });
  }
  return heard;
}
