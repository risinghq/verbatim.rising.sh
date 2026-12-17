import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CaptionLine } from "@verbatim/contract";
import { CaptionCapture } from "../src/content/captions";

const STARTED_AT = Date.UTC(2026, 0, 1, 15, 0, 0);

/** Meet's caption panel as it renders today: classed rows in a labelled region. */
function meetPanel(label = "Captions"): HTMLElement {
  const region = document.createElement("div");
  region.setAttribute("role", "region");
  region.setAttribute("aria-label", label);
  const jump = document.createElement("button");
  jump.textContent = "Jump to bottom";
  region.append(jump);
  document.body.append(region);
  return region;
}

function addRow(region: Element, speaker: string, text: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "nMcdL";
  row.innerHTML = `<img src="a.png"><span class="NWpY1d"></span><div class="ygicle"></div>`;
  setRow(row, speaker, text);
  region.append(row);
  return row;
}

function setRow(row: Element, speaker: string, text: string): void {
  row.querySelector(".NWpY1d")!.textContent = speaker;
  row.querySelector(".ygicle")!.textContent = text;
}

/**
 * Runs the capture against fake time. `at(ms)` moves the clock to `ms` after the
 * lesson start, running Meet-independent polls on the way, then applies a DOM
 * change and lets the mutation observer react.
 */
function lesson() {
  const lines: CaptionLine[] = [];
  const capture = new CaptionCapture({ onLine: (line) => lines.push(line) });
  let elapsed = 0;
  return {
    lines,
    capture,
    start: () => capture.start(STARTED_AT),
    async at(ms: number, change: () => void = () => {}) {
      await vi.advanceTimersByTimeAsync(ms - elapsed);
      elapsed = ms;
      change();
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

const line = (
  speakerLabel: string,
  text: string,
  startMs: number,
  endMs: number,
  order: number,
): CaptionLine => ({ speakerLabel, text, startMs, endMs, order });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(STARTED_AT);
  document.body.innerHTML = "";
});

afterEach(() => {
  vi.useRealTimers();
});

describe("caption rows become transcript lines", () => {
  test("a row's finished sentences are emitted once its text has been still for 1.5 seconds", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    const row = addRow(region, "Ana", "Hello.");
    await l.at(600, () => setRow(row, "Ana", "Hello. How are"));
    await l.at(2000);
    expect(l.lines).toEqual([]);

    await l.at(3000);
    expect(l.lines).toEqual([line("Ana", "Hello.", 0, 600, 0)]);
    await l.at(6000);
    expect(l.lines).toHaveLength(1);
  });

  test("Meet rewriting a row's last sentence after a pause gives one line, as rewritten", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    const row = addRow(region, "Ana", "Así que en sí this.");
    await l.at(2500, () => setRow(row, "Ana", "Así que en sí this is."));
    await l.at(5000, () => setRow(row, "Ana", "Así que en sí this investigar ahora. Y luego."));
    await l.at(7000);
    await l.at(7500, () => row.remove());

    expect(l.lines).toEqual([
      line("Ana", "Así que en sí this investigar ahora.", 0, 5000, 0),
      line("Ana", "Y luego.", 5000, 5000, 1),
    ]);
  });

  test("Meet revising the last word or its punctuation does not repeat the emitted words", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    const row = addRow(region, "Ana", "La idea es esa, no? Entonces?");
    await l.at(2000);
    await l.at(2500, () => setRow(row, "Ana", "La idea es esa, no. Entonces qué documentos?"));
    await l.at(3000, () => row.remove());

    expect(l.lines.map((saved) => saved.text)).toEqual(["La idea es esa, no?", "Entonces qué documentos?"]);
  });

  test("a row on screen when the lesson starts gives only the words spoken after", async () => {
    const l = lesson();
    const region = meetPanel();
    addRow(region, "Ben", "Earlier.");
    const row = addRow(region, "Ana", "Before the lesson.");
    l.start();
    await l.at(2500, () => setRow(row, "Ana", "Before the lesson. And now during it."));
    await l.at(3000, () => setRow(row, "Ana", "Before the lesson. And now during it. Bye."));
    await l.at(5000);

    expect(l.lines).toEqual([line("Ana", "And now during it.", 2500, 3000, 0)]);
  });

  test("a new row closes the rows before it, so lines keep the order they were spoken in", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    addRow(region, "Ana", "Did you read it?");
    await l.at(2000);
    expect(l.lines).toEqual([]);

    await l.at(2500, () => addRow(region, "Ben", "Yes. Twice."));
    await l.at(4500);
    expect(l.lines).toEqual([line("Ana", "Did you read it?", 0, 0, 0), line("Ben", "Yes.", 2500, 2500, 1)]);
  });

  test("a row reused for another speaker closes the first speaker's line at once", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    const row = addRow(region, "Ana", "Hi");
    await l.at(500, () => setRow(row, "Ben", "Morning"));
    expect(l.lines).toEqual([line("Ana", "Hi", 0, 0, 0)]);

    await l.at(1000, () => l.capture.stop());
    expect(l.lines).toEqual([line("Ana", "Hi", 0, 0, 0), line("Ben", "Morning", 500, 500, 1)]);
  });

  test("a row Meet removes is emitted at once", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    const row = addRow(region, "Ana", "Bye");
    await l.at(400, () => row.remove());

    expect(l.lines).toEqual([line("Ana", "Bye", 0, 0, 0)]);
  });

  test("stopping the lesson emits every open row", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    const row = addRow(region, "Ana", "Wait");
    await l.at(300, () => setRow(row, "Ana", "Wait. One second"));
    await l.at(800, () => l.capture.stop());

    expect(l.lines).toEqual([line("Ana", "Wait. One second", 0, 300, 0)]);
  });

  test("a redrawn row is dropped within 10 seconds and kept after", async () => {
    const l = lesson();
    const region = meetPanel();
    l.start();
    const first = addRow(region, "Ana", "Okay");
    await l.at(2100, () => first.remove());
    const redrawn = addRow(region, "Ana", "Okay");
    await l.at(2200, () => redrawn.remove());
    expect(l.lines).toEqual([line("Ana", "Okay", 0, 0, 0)]);

    const later = addRow(region, "Ana", "Okay");
    await l.at(12_500, () => later.remove());
    expect(l.lines).toEqual([line("Ana", "Okay", 0, 0, 0), line("Ana", "Okay", 2200, 2200, 1)]);
  });
});

test("a localized panel without Meet's class names is read by its avatars", async () => {
  const l = lesson();
  const region = meetPanel("Subtítulos");
  l.start();
  region.insertAdjacentHTML(
    "beforeend",
    `<div><img src="a.png"><div>Lucía</div><div>Hola a todos. Empecemos</div></div>
		<div role="button"><img src="x.png"><span>Ir al final</span></div>`,
  );
  await l.at(2000);

  expect(l.capture.captionsFound).toBe(true);
  expect(l.lines).toEqual([line("Lucía", "Hola a todos.", 0, 0, 0)]);
});
