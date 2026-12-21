import { expect, test } from "bun:test";
import { readFrames } from "../src/sound";

async function* reads(...chunks: number[][]) {
  for (const chunk of chunks) yield Uint8Array.from(chunk);
}

test("a sample split across two reads arrives whole in the next frame", async () => {
  const frames: number[][] = [];
  // Little-endian samples 1, -2 and 3, with -2 split between the reads.
  await readFrames(reads([0x01, 0x00, 0xfe], [0xff, 0x03, 0x00]), (pcm) => frames.push([...pcm]));
  expect(frames).toEqual([[1], [-2, 3]]);
});

test("a read of one byte waits for the rest of its sample", async () => {
  const frames: number[][] = [];
  await readFrames(reads([0x05], [0x00]), (pcm) => frames.push([...pcm]));
  expect(frames).toEqual([[5]]);
});
