import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import type { Query, SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";

export type Db = DrizzleD1Database & { $client: D1Database };

export const connect = (env: Env): Db => drizzle(env.DB);

/** Whether a statement failed with this message. Drizzle wraps the driver's error. */
function failedWith(error: unknown, message: RegExp): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (message.test(e.message)) return true;
  }
  return false;
}

/** Whether a statement failed on a UNIQUE or PRIMARY KEY constraint. */
export const isUniqueViolation = (error: unknown) => failedWith(error, /UNIQUE constraint failed/i);

export const isNullViolation = (error: unknown) => failedWith(error, /NOT NULL constraint failed/i);

const dialect = new SQLiteSyncDialect();

export type Statement = SQL | { toSQL(): Query };

/**
 * Runs statements as one D1 batch, which D1 executes as a transaction: one that
 * fails undoes the others. Returns each statement's result in order.
 */
export async function batch(db: Db, statements: Statement[]): Promise<D1Result[]> {
  const prepared = statements.map((statement) => {
    const { sql: text, params } = "toSQL" in statement ? statement.toSQL() : dialect.sqlToQuery(statement);
    return db.$client.prepare(text).bind(...params);
  });
  return db.$client.batch(prepared);
}
