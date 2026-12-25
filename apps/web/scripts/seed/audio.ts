import type { HeardWord } from "../../src/shared/analysis.ts";
import type { Role } from "../../src/shared/people.ts";
import type { SpokenLine } from "./transcript.ts";

export type TimedLine = { speaker: Role; text: string; startMs: number; endMs: number };

const WORD_MS = 380;
const PAUSE_MS = 700;
const SAMPLE_RATE = 8000;
const HEADER_BYTES = 44;
const PITCH: Record<Role, number> = { tutor: 180, student: 130 };

/** Places the lines one after another at the pace of speech. */
export function timed(lines: SpokenLine[], wordMs = WORD_MS): TimedLine[] {
  let clock = 0;
  return lines.map(([speaker, text]) => {
    const startMs = clock;
    const endMs = startMs + text.split(" ").length * wordMs;
    clock = endMs + PAUSE_MS;
    return { speaker, text, startMs, endMs };
  });
}

export const durationOf = (lines: TimedLine[]) => lines.at(-1)?.endMs ?? 0;

export const wordsOf = (lines: TimedLine[]): HeardWord[] =>
  lines.flatMap((line) =>
    line.text.split(" ").map((word, index) => ({
      word,
      startMs: line.startMs + index * WORD_MS,
      endMs: line.startMs + (index + 1) * WORD_MS,
      // Every ninth word reads as unclearly said.
      score: index % 9 === 8 ? 0.2 : 0.9,
    })),
  );

/** A WAV file with a hum where someone speaks, at a pitch of their own, and one beat per word. */
export function hum(lines: TimedLine[]): Uint8Array {
  const samples = Math.ceil((durationOf(lines) / 1000) * SAMPLE_RATE);
  const file = new Uint8Array(HEADER_BYTES + samples).fill(128, HEADER_BYTES);
  writeHeader(new DataView(file.buffer), samples);

  for (const { speaker, startMs, endMs } of lines) {
    for (let at = (startMs / 1000) * SAMPLE_RATE; at < (endMs / 1000) * SAMPLE_RATE; at++) {
      const second = at / SAMPLE_RATE;
      const beat = Math.abs(Math.sin((Math.PI * (second * 1000 - startMs)) / WORD_MS));
      const wave = Math.sin(2 * Math.PI * PITCH[speaker] * second);
      file[HEADER_BYTES + Math.floor(at)] = 128 + Math.round(30 * beat * wave);
    }
  }
  return file;
}

/** The header of 8-bit mono PCM. */
function writeHeader(view: DataView, samples: number): void {
  const text = (offset: number, value: string) =>
    [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));

  text(0, "RIFF");
  view.setUint32(4, HEADER_BYTES - 8 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
}
