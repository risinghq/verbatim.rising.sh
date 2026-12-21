import { expect, test } from "bun:test";
import { encodeWav, fromPcm16 } from "../src/wav";

test("a WAV file holds a mono 16-bit header and the clamped samples", () => {
  const bytes = encodeWav(Float32Array.from([0, 0.5, -1, 2]), 16_000);
  const view = new DataView(bytes.buffer);
  const text = (at: number) => new TextDecoder().decode(bytes.subarray(at, at + 4));
  expect([text(0), text(8), text(12), text(36)]).toEqual(["RIFF", "WAVE", "fmt ", "data"]);
  expect(view.getUint32(4, true)).toBe(36 + 8);
  expect(view.getUint16(22, true)).toBe(1);
  expect(view.getUint32(24, true)).toBe(16_000);
  expect(view.getUint16(34, true)).toBe(16);
  expect(view.getUint32(40, true)).toBe(8);
  expect([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true))).toEqual([0, 16384, -32767, 32767]);
});

test("PCM from the page comes back as samples in [-1, 1)", () => {
  expect(Array.from(fromPcm16(Int16Array.from([0, 16384, -32768])))).toEqual([0, 0.5, -1]);
});
