import { describe, expect, test } from "bun:test";
import { type Chunk, Chunker, RATE } from "../src/chunker";

const FRAME_MS = 100;

/** Plays a script of [ms, voiced, speakers] spans through a chunker in 100 ms frames. */
function play(script: [number, boolean, string[]][]) {
  const chunks: Chunk[] = [];
  const chunker = new Chunker((chunk) => chunks.push(chunk));
  let at = 0;
  for (const [span, voiced, speakers] of script) {
    for (let done = 0; done < span; done += FRAME_MS) {
      const frame = new Float32Array((RATE * FRAME_MS) / 1000).fill(voiced ? 0.2 : 0);
      chunker.push(frame, at, speakers);
      at += FRAME_MS;
    }
  }
  chunker.flush();
  return chunks.map((chunk) => ({
    startedAt: chunk.startedAt,
    seconds: Math.round((chunk.samples.length / RATE) * 10) / 10,
    speaker: chunk.speaker,
  }));
}

describe("Chunker", () => {
  test("cuts a long turn at the pause after it", () => {
    expect(
      play([
        [4_000, true, ["Ana"]],
        [1_600, false, []],
        [4_000, true, ["Ana"]],
      ]),
    ).toEqual([
      { startedAt: 0, seconds: 4.3, speaker: "Ana" },
      { startedAt: 5_600, seconds: 4, speaker: "Ana" },
    ]);
  });

  test("holds a short phrase for the next one", () => {
    expect(
      play([
        [1_000, true, ["Ana"]],
        [1_600, false, []],
        [1_000, true, ["Ana"]],
      ]),
    ).toEqual([{ startedAt: 0, seconds: 3.6, speaker: "Ana" }]);
  });

  test("sends a short phrase alone after a long silence", () => {
    expect(
      play([
        [1_000, true, ["Ana"]],
        [9_000, false, []],
      ]),
    ).toEqual([{ startedAt: 0, seconds: 1.3, speaker: "Ana" }]);
  });

  test("starts a new piece when someone else speaks alone", () => {
    expect(
      play([
        [1_000, true, ["Ana"]],
        [500, false, []],
        [2_000, true, ["Luis"]],
      ]),
    ).toEqual([
      { startedAt: 0, seconds: 1.3, speaker: "Ana" },
      { startedAt: 1_500, seconds: 2, speaker: "Luis" },
    ]);
  });

  test("takes a name only from a speaker alone on screen", () => {
    expect(
      play([
        [1_000, true, []],
        [3_000, true, ["Ana", "Luis"]],
        [1_000, true, ["Luis"]],
      ]),
    ).toEqual([{ startedAt: 0, seconds: 5, speaker: "Luis" }]);
  });

  test("forces a cut at 20 seconds of talk", () => {
    const pieces = play([[30_000, true, ["Ana"]]]);
    expect(pieces.map((piece) => piece.seconds)).toEqual([20, 10]);
  });

  test("drops a click with almost no voice", () => {
    expect(
      play([
        [100, true, []],
        [9_000, false, []],
      ]),
    ).toEqual([]);
  });
});
