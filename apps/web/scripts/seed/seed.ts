import { execFile } from "node:child_process";
import { globSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { AUDIO_BUCKET } from "../../resources.ts";
import * as schema from "../../src/server/db/schema.ts";
import { hum, timed, wordsOf } from "./audio.ts";
import { lessonRows, RECORDING_KEY, TAKE_KEY, WORDS_KEY } from "./lessons.ts";
import { people } from "./people.ts";
import { interview } from "./transcript.ts";

/**
 * Replaces everything in the local D1 with the people of people.ts and their
 * lessons, and puts their audio in the local R2. It never reaches the account:
 * the database is a file under .cloudflare, and every upload says --local.
 */
const app = join(import.meta.dirname, "../..");
const now = Date.now();

fillDatabase();
await storeFiles();
console.log("Seeded. Run `bun run dev` and open http://localhost:5173/as to sign in as someone.");

function fillDatabase(): void {
  const { questions, lessons, ...ofLessons } = lessonRows(now);
  const users = people.map((person) => ({
    id: person.id,
    name: person.name,
    email: `${person.id}@example.com`,
    role: person.role,
    partnerId: person.partnerId,
    inviteCode: person.inviteCode,
    roomNoticeAt: person.knowsRoom ? now : null,
    deletedAt: person.deleted ? now : null,
  }));
  const filled = Object.entries({ users, questions, lessons, ...ofLessons }) as [
    keyof typeof schema,
    object[],
  ][];

  drizzle(databaseFile()).transaction((tx) => {
    // The two tables with no seeded rows go first: they refer to lessons.
    for (const table of [schema.turns, schema.guests, schema.lessonTracks]) tx.delete(table).run();
    for (const [name] of filled.toReversed()) tx.delete(schema[name]).run();
    for (const [name, rows] of filled) {
      for (const row of rows)
        tx.insert(schema[name] as SQLiteTable)
          .values(row)
          .run();
    }
  });
}

function databaseFile(): string {
  const files = globSync(".cloudflare/state/v3/d1/*/*.sqlite", { cwd: app }).filter(
    (path) => !path.endsWith("metadata.sqlite"),
  );
  if (files.length !== 1) {
    throw new Error(`Expected one local database, found ${files.length}. Run db:migrate:local first.`);
  }
  return join(app, files[0]!);
}

async function storeFiles(): Promise<void> {
  const conversation = timed(interview);
  const folder = mkdtempSync(join(tmpdir(), "verbatim-seed-"));
  try {
    await Promise.all([
      store(folder, RECORDING_KEY, "audio/wav", hum(conversation)),
      store(folder, TAKE_KEY, "audio/wav", hum(timed([["student", "one two three four five"]]))),
      store(folder, WORDS_KEY, "application/json", JSON.stringify(wordsOf(conversation))),
    ]);
  } finally {
    rmSync(folder, { recursive: true });
  }
}

async function store(folder: string, key: string, type: string, content: string | Uint8Array): Promise<void> {
  const file = join(folder, key.replaceAll("/", "-"));
  writeFileSync(file, content);
  const args = [
    "r2",
    "objects",
    "put",
    key,
    "--bucket-name",
    AUDIO_BUCKET,
    "--file",
    file,
    "--content-type",
    type,
  ];
  await promisify(execFile)("cf", [...args, "--local"], { cwd: app });
}
