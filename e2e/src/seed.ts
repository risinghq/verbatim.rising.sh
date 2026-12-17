import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { STATE_DIR, WEB, run } from "./site";

/**
 * The seeded world. tina tutors sam; pa and pb are a second pair. `new` has
 * no role, `norole` has a role and an invite but no partner. Lesson l1 is
 * ready with audio, l2 is incomplete, l3 is planned.
 */
export const users = {
  tutor: "tina",
  student: "sam",
  fresh: "new",
  unpaired: "norole",
  otherTutor: "pa",
  otherStudent: "pb",
} as const;

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 10, 2, 15, 0, 0);

const TRANSCRIPT = [
  "Tell me how you would design a rate limiter.",
  "I would to start with the requirements and um the expected traffic.",
  "Good. What happens when one node fails?",
  "The others nodes takes the keys, so we use consistent hashing.",
  "How would you explain the trade-off to a product manager?",
  "Basically, uh, we accept small errors for have a faster answer.",
  "Let us read the passage together now.",
];

type Row = Record<string, unknown>;

function literal(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "1" : "0";
  const text = typeof value === "object" ? JSON.stringify(value) : String(value);
  return `'${text.replaceAll("'", "''")}'`;
}

/** The character span of `phrase` inside transcript line `line`. */
function span(line: number, phrase: string) {
  const start = TRANSCRIPT[line]!.indexOf(phrase);
  if (start < 0) throw new Error(`"${phrase}" is not in line ${line}`);
  return { char_start: start, char_end: start + phrase.length };
}

function statements(): string[] {
  const sql: string[] = [];
  const insert = (table: string, row: Row) => {
    const columns = Object.keys(row).map((c) => (c === "interval" ? '"interval"' : c));
    sql.push(
      `INSERT INTO ${table} (${columns.join(",")}) VALUES (${Object.values(row).map(literal).join(",")});`,
    );
  };
  const pair = (a: string, b: string) =>
    sql.push(
      `UPDATE users SET partner_id='${b}' WHERE id='${a}';`,
      `UPDATE users SET partner_id='${a}' WHERE id='${b}';`,
    );

  const user = (id: string, name: string, extra: Row = {}) =>
    insert("users", { id, email: `${id}@example.com`, name, ...extra });
  user("tina", "Tina Tutor", { role: "tutor", recording_consent: "yes" });
  user("sam", "Sam Student", { role: "student", recording_consent: "yes" });
  user("new", "Nora New");
  user("norole", "Rita Role", { role: "tutor", invite_code: "ABCD2345" });
  user("pa", "Pat Answer", { role: "tutor" });
  user("pb", "Bea Partner", { role: "student", recording_consent: "yes" });
  pair("tina", "sam");
  pair("pa", "pb");
  insert("api_tokens", {
    id: "tok1",
    user_id: "tina",
    name: "Chrome on laptop",
    token_hash: "seeded",
    created_at: T0,
    last_used_at: T0 + DAY,
  });

  const lesson = (id: string, day: number, extra: Row = {}) =>
    insert("lessons", {
      id,
      tutor_id: "tina",
      student_id: "sam",
      title: null,
      started_at: T0 + day * DAY,
      ended_at: T0 + day * DAY + 600_000,
      status: "ready",
      consent_tutor: 1,
      consent_student: 1,
      ...extra,
    });
  lesson("l1", 0, {
    title: "System design warm-up",
    audio_key: "seed/lesson.webm",
    audio_type: "audio/webm",
    audio_duration_ms: 30_000,
    audio_offset_ms: 500,
  });
  lesson("l2", 7, { status: "incomplete" });
  lesson("l3", 14, { title: "Planned: behavioural stories", status: "planned", ended_at: null });

  for (const id of ["l1", "l2"]) {
    TRANSCRIPT.forEach((text, i) =>
      insert("lines", {
        id: `${id}-${i}`,
        lesson_id: id,
        speaker_id: i % 2 ? "sam" : "tina",
        speaker_label: i % 2 ? "Sam Student" : "Tina Tutor",
        text,
        start_ms: 1000 + i * 4000,
        end_ms: 4600 + i * 4000,
        ord: i,
      }),
    );
  }

  const agenda = (
    id: string,
    lessonId: string,
    author: string,
    kind: string,
    text: string,
    n: number,
    body?: string,
  ) =>
    insert("agenda_items", {
      id,
      lesson_id: lessonId,
      author_id: author,
      kind,
      text,
      body,
      created_at: T0 + n,
    });
  agenda("a1", "l1", "tina", "topic", "Rate limiters at scale", 0);
  agenda(
    "a2",
    "l1",
    "tina",
    "reading",
    "The library",
    1,
    "The old library stood at the corner. Its doors were thick and heavy.\n\nEvery morning the librarian thought about the weather before she opened them.",
  );
  agenda("a3", "l3", "sam", "topic", "A conflict with a teammate", 2);
  agenda(
    "a4",
    "l3",
    "tina",
    "reading",
    "Short story",
    3,
    "She walked through the thin fog. Nobody knew why the birds were quiet.",
  );

  const note = (id: string, lessonId: string, line: number, type: string, text: string, extra: Row = {}) =>
    insert("annotations", {
      id,
      lesson_id: lessonId,
      line_id: `${lessonId}-${line}`,
      type,
      note: text,
      author_id: "tina",
      source: "tutor",
      created_at: T0 + DAY,
      ...extra,
    });
  note("n1", "l1", 1, "grammar", "After would, use the bare verb.", {
    ...span(1, "would to start"),
    correction: "would start",
  });
  note("n2", "l1", 1, "filler", "um", span(1, "um"));
  note("n3", "l1", 3, "pronunciation", "hashing: stress the first syllable", {
    ...span(3, "hashing"),
    model_audio_key: "seed/take.webm",
    model_duration_ms: 3000,
  });
  note("n4", "l1", 5, "word-choice", "to have, not for have", {
    ...span(5, "for have"),
    correction: "to have",
  });
  note("n5", "l1", 5, "filler", "uh", { ...span(5, "uh"), source: "auto" });
  note("n6", "l2", 3, "grammar", "other nodes take", {
    ...span(3, "others nodes takes"),
    correction: "other nodes take",
  });
  note("n7", "l2", 1, "technical", "Say which traffic you mean: requests per second or users.");

  const card = (id: string, annotation: string, lessonId: string, extra: Row = {}) =>
    insert("cards", {
      id,
      lesson_id: lessonId,
      annotation_id: annotation,
      student_id: "sam",
      due_at: T0 + DAY,
      interval: 0,
      ease: 2.5,
      repetitions: 0,
      lapses: 0,
      ...extra,
    });
  card("c1", "n1", "l1");
  card("c3", "n3", "l1", { due_at: T0 + DAY + 1 });
  card("c4", "n4", "l1", {
    due_at: T0 + DAY + 2,
    interval: 6,
    repetitions: 2,
    last_reviewed_at: T0 + DAY,
    last_grade: 4,
  });
  card("c6", "n6", "l2", {
    due_at: Date.UTC(2027, 5, 1),
    interval: 30,
    repetitions: 4,
    lapses: 1,
    ease: 2.3,
    last_reviewed_at: T0 + 8 * DAY,
    last_grade: 5,
  });
  card("c7", "n7", "l2", {
    due_at: Date.UTC(2027, 6, 1),
    interval: 12,
    repetitions: 3,
    last_reviewed_at: T0 + 8 * DAY,
    last_grade: 3,
  });

  const take = {
    audio_key: "seed/take.webm",
    audio_type: "audio/webm",
    recorded_by: "sam",
    duration_ms: 3000,
    created_at: T0 + 2 * DAY,
  };
  const words = [{ word: "would", expected: "wʊd", heard: "wʊl", confidence: 0.41 }];
  insert("retries", { id: "r1", card_id: "c1", ...take });
  insert("retry_scores", {
    retry_id: "r1",
    expected_text: "would start",
    status: "complete",
    score: 82,
    transcript: "wool start",
    words,
    created_at: T0 + 2 * DAY,
    completed_at: T0 + 2 * DAY,
  });
  insert("practice_takes", {
    id: "p1",
    agenda_item_id: "a2",
    expected_text: "The old library stood at the corner. Its doors were thick and heavy.",
    ...take,
    score_status: "complete",
    score: 74,
    transcript: "The old library stood at the corner. Its doors were tick and heavy.",
    words,
    scored_at: T0 + 2 * DAY,
  });
  insert("practice_takes", { id: "p2", agenda_item_id: "a1", ...take });

  const question = (
    id: string,
    topic: string,
    difficulty: string,
    prompt: string,
    tags: string[],
    n: number,
  ) =>
    insert("questions", {
      id,
      topic,
      difficulty,
      prompt,
      tags,
      created_by: "tina",
      created_at: T0 + n,
      updated_at: T0 + n,
    });
  question(
    "q1",
    "system-design",
    "medium",
    "Design a rate limiter for a public API.",
    ["scaling", "redis"],
    1,
  );
  question("q2", "behavioral", "easy", "Tell me about a conflict with a teammate.", [], 2);
  question("q3", "algorithms", "hard", "Find the median of two sorted arrays.", ["binary-search"], 3);
  insert("segments", {
    id: "s1",
    lesson_id: "l1",
    question_id: "q1",
    start_line_id: "l1-0",
    end_line_id: "l1-3",
    start_ord: 0,
    end_ord: 3,
    created_by: "tina",
    created_at: T0 + DAY,
    rubric: {
      structure: { rating: "strong", note: "Clear steps" },
      conciseness: { rating: "developing" },
      tradeoffs: {},
      vocabulary: { rating: "needs-work" },
    },
    rubric_author_id: "tina",
    rubric_updated_at: T0 + DAY,
  });

  insert("runs", {
    id: "run1",
    lesson_id: "l1",
    requested_by: "tina",
    requested_at: T0 + DAY,
    status: "complete",
    words_read: 60,
    suggestions_created: 2,
    words_key: "seed/words.json",
    completed_at: T0 + DAY,
  });
  const suggestion = (id: string, line: number, word: string, status: string, extra: Row = {}) =>
    insert("suggestions", {
      id,
      lesson_id: "l1",
      run_id: "run1",
      line_id: `l1-${line}`,
      note: `"${word}" was unclear`,
      ...span(line, word),
      confidence: 0.21,
      status,
      created_at: T0 + DAY,
      ...extra,
    });
  suggestion("g1", 3, "consistent", "pending");
  suggestion("g2", 5, "accept", "pending");
  suggestion("g3", 1, "traffic", "dismissed", { reviewed_by: "tina", reviewed_at: T0 + DAY });
  return sql;
}

/** Word timings for l1, as the analysis run would have stored them. */
function heardWords() {
  return TRANSCRIPT.flatMap((text, i) => {
    const words = text.split(" ");
    const at = (j: number) => 1000 + i * 4000 + Math.round((j * 3600) / words.length);
    return words.map((word, j) => ({ word, startMs: at(j), endMs: at(j + 1), score: 0.9 }));
  });
}

function wrangler(...args: string[]) {
  return run("bunx", ["wrangler", ...args, "--local", "--persist-to", STATE_DIR], { cwd: WEB });
}

/** Fills the e2e site's empty D1 and R2. Needs ffmpeg for the audio. */
export async function seed(): Promise<void> {
  const dir = resolve(STATE_DIR, "seed");
  await mkdir(dir, { recursive: true });
  await writeFile(resolve(dir, "seed.sql"), statements().join("\n"));
  await writeFile(resolve(dir, "words.json"), JSON.stringify(heardWords()));
  // Distinct tones keep the lesson and a take apart by ear.
  for (const [file, hz, seconds] of [
    ["lesson.webm", 330, 30],
    ["take.webm", 440, 3],
  ] as const) {
    const tone = `sine=frequency=${hz}:duration=${seconds}`;
    await run("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      tone,
      "-c:a",
      "libopus",
      "-b:a",
      "32k",
      resolve(dir, file),
    ]);
  }

  await wrangler("d1", "execute", "DB", "--file", resolve(dir, "seed.sql"));
  for (const [file, type] of [
    ["lesson.webm", "audio/webm"],
    ["take.webm", "audio/webm"],
    ["words.json", "application/json"],
  ] as const) {
    await wrangler(
      "r2",
      "object",
      "put",
      `verbatim-audio/seed/${file}`,
      "--file",
      resolve(dir, file),
      "--content-type",
      type,
    );
  }
}
