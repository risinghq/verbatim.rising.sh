import { and, eq, sql } from "drizzle-orm";
import {
  MAX_READING_LENGTH,
  MAX_TOPIC_LENGTH,
  type AgendaItemView,
  type AgendaKind,
} from "../../shared/agenda";
import { liveLesson, ownCard, requireTutor, type Lesson } from "../people/access";
import type { Db } from "../db/client";
import { agendaItems, annotations, lines, questions, takes, users } from "../db/schema";
import { forbidden, notFound, Refused } from "../errors";
import { takeAudioKeys, takesOn } from "../study/takes";
import type { User } from "../people/users";

/** Agenda items per lesson; a lesson covers a handful of topics, not a syllabus. */
const MAX_AGENDA_ITEMS = 30;

/** Insertion order: two items added in one millisecond tie on createdAt, and ids are random. */
export const agendaOrder = sql`"agenda_items"."rowid"`;

export type AgendaInput = { kind: AgendaKind; text: string; body?: string | null };

type AgendaFields = { text: string; body: string | null };

function normalizeItem(kind: AgendaKind, text: string, body: string | null | undefined): AgendaFields {
  const title = text.trim();
  if (title === "")
    throw new Refused(kind === "topic" ? "A topic cannot be empty" : "A reading needs a title");
  if (title.length > MAX_TOPIC_LENGTH) {
    throw new Refused(`A topic or reading title cannot be longer than ${MAX_TOPIC_LENGTH} characters`);
  }
  if (kind === "topic") return { text: title, body: null };
  const passage = body?.trim() ?? "";
  if (passage === "") throw new Refused("A reading needs the passage the student reads");
  if (passage.length > MAX_READING_LENGTH) {
    throw new Refused(`A reading cannot be longer than ${MAX_READING_LENGTH} characters`);
  }
  return { text: title, body: passage };
}

/** The lesson's agenda in the order it was written. `editable` is false on a past partnership's lesson. */
export async function agendaOf(
  db: Db,
  user: User,
  lessonId: string,
  editable: boolean,
): Promise<AgendaItemView[]> {
  const rows = await db
    .select({ item: agendaItems, authorName: users.name })
    .from(agendaItems)
    .leftJoin(users, eq(users.id, agendaItems.authorId))
    .where(eq(agendaItems.lessonId, lessonId))
    .orderBy(agendaOrder);
  const itemTakes = await takesOn(
    db,
    "agendaItemId",
    rows.map(({ item }) => item.id),
  );
  return rows.map(({ item, authorName }) => ({
    id: item.id,
    kind: item.kind,
    text: item.text,
    body: item.body,
    questionId: item.questionId,
    cardId: item.cardId,
    authorId: item.authorId,
    authorName,
    isOwn: editable && item.authorId === user.id,
    createdAt: item.createdAt,
    takes: itemTakes.get(item.id) ?? [],
  }));
}

/** What a topic can point at. */
type AgendaLink = { questionId: string } | { cardId: string };

async function insertItem(
  db: Db,
  user: User,
  lesson: Lesson,
  item: AgendaFields & { kind: AgendaKind } & Partial<AgendaLink>,
): Promise<{ id: string }> {
  const count = await db.$count(agendaItems, eq(agendaItems.lessonId, lesson.id));
  if (count >= MAX_AGENDA_ITEMS) {
    throw new Refused(`A lesson can hold at most ${MAX_AGENDA_ITEMS} agenda items`);
  }
  const id = crypto.randomUUID();
  await db
    .insert(agendaItems)
    .values({ id, lessonId: lesson.id, authorId: user.id, ...item, createdAt: Date.now() });
  return { id };
}

/** Either person adds to the agenda, before the lesson or after it. */
export async function addAgendaItem(
  db: Db,
  user: User,
  lessonId: string,
  { kind, text, body }: AgendaInput,
): Promise<{ id: string }> {
  const lesson = await liveLesson(db, user, lessonId);
  return insertItem(db, user, lesson, { kind, ...normalizeItem(kind, text, body) });
}

/** Adds a topic that points at a bank question or a card, or returns the one already there. */
async function addLinkedTopic(
  db: Db,
  user: User,
  lesson: Lesson,
  text: string,
  link: AgendaLink,
): Promise<{ id: string }> {
  const sameLink =
    "cardId" in link ? eq(agendaItems.cardId, link.cardId) : eq(agendaItems.questionId, link.questionId);
  const existing = await db
    .select({ id: agendaItems.id })
    .from(agendaItems)
    .where(and(eq(agendaItems.lessonId, lesson.id), sameLink))
    .get();
  return existing ?? insertItem(db, user, lesson, { kind: "topic", text, body: null, ...link });
}

/** The tutor puts a question of the bank on the agenda. The topic copies its prompt. */
export async function addBankQuestion(
  db: Db,
  user: User,
  lessonId: string,
  questionId: string,
): Promise<{ id: string }> {
  requireTutor(user);
  const lesson = await liveLesson(db, user, lessonId);
  const question = await db.select().from(questions).where(eq(questions.id, questionId)).get();
  if (!question) throw notFound("Question not found");
  return addLinkedTopic(db, user, lesson, question.prompt, { questionId: question.id });
}

/** The tutor puts one of the student's review cards on the agenda. The topic copies the noted line. */
export async function addCard(db: Db, user: User, lessonId: string, cardId: string): Promise<{ id: string }> {
  requireTutor(user);
  const lesson = await liveLesson(db, user, lessonId);
  const { card } = await ownCard(db, user, cardId);
  if (card.studentId !== lesson.studentId) throw notFound("Review card not found");
  const noted = await db
    .select({ text: lines.text })
    .from(annotations)
    .innerJoin(lines, eq(lines.id, annotations.lineId))
    .where(eq(annotations.id, card.annotationId))
    .get();
  if (!noted) throw notFound("Review card not found");
  return addLinkedTopic(db, user, lesson, noted.text, { cardId: card.id });
}

/** Both people read the agenda; only an item's author changes or removes it. */
async function authoredItem(db: Db, user: User, itemId: string) {
  const item = await db.select().from(agendaItems).where(eq(agendaItems.id, itemId)).get();
  if (!item) throw notFound("Agenda item not found");
  await liveLesson(db, user, item.lessonId);
  if (item.authorId !== user.id) throw forbidden("That agenda item was written by someone else");
  return item;
}

export async function updateAgendaItem(
  db: Db,
  user: User,
  itemId: string,
  patch: { text?: string; body?: string | null },
): Promise<void> {
  const item = await authoredItem(db, user, itemId);
  const fields = normalizeItem(
    item.kind,
    patch.text ?? item.text,
    patch.body === undefined ? item.body : patch.body,
  );
  await db.update(agendaItems).set(fields).where(eq(agendaItems.id, item.id));
}

/** Removes an item. Its practice takes cascade; their audio is deleted from R2. */
export async function removeAgendaItem(db: Db, bucket: R2Bucket, user: User, itemId: string): Promise<void> {
  const item = await authoredItem(db, user, itemId);
  const keys = await takeAudioKeys(db, eq(takes.agendaItemId, item.id));
  await db.delete(agendaItems).where(eq(agendaItems.id, item.id));
  if (keys.length > 0) await bucket.delete(keys);
}
