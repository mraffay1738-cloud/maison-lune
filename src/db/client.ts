import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/*
 * One database handle for the whole app.
 *
 * - DATABASE_URL set   → hosted Postgres (Supabase, Neon, …) via postgres.js
 * - DATABASE_URL unset → PGlite, a real Postgres compiled to WebAssembly that
 *                        stores its files in ./.data/pglite. No install needed.
 *
 * This file is shared by the Next.js app and the scripts in /scripts, so it
 * must not import "server-only".
 */

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

type Handle = {
  db: Db;
  /** Runs raw SQL that may contain several statements (used by migrations). */
  execRaw: (sql: string) => Promise<void>;
  close: () => Promise<void>;
};

const PGLITE_DIR = "./.data/pglite";

async function connect(): Promise<Handle> {
  // USE_PGLITE=1 forces the local database even when .env.local has a hosted
  // DATABASE_URL, so development never touches production data.
  const url = process.env.USE_PGLITE === "1" ? undefined : process.env.DATABASE_URL;

  if (url) {
    const { default: postgres } = await import("postgres");
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const client = postgres(url, {
      // Serverless hosts open many short-lived instances; keep each one small.
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      prepare: false, // required by transaction-mode poolers (Supabase, Neon)
    });
    return {
      db: drizzle({ client, schema }) as unknown as Db,
      execRaw: async (sql) => {
        await client.unsafe(sql);
      },
      close: () => client.end(),
    };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  const { btree_gist } = await import("@electric-sql/pglite/contrib/btree_gist");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(PGLITE_DIR, { recursive: true });
  const client = await PGlite.create({
    dataDir: PGLITE_DIR,
    extensions: { btree_gist },
  });
  return {
    db: drizzle({ client, schema }) as unknown as Db,
    execRaw: async (sql) => {
      await client.exec(sql);
    },
    close: () => client.close(),
  };
}

// Reuse one connection across hot reloads in development.
const globalForDb = globalThis as unknown as { __maisonLuneDb?: Promise<Handle> };

export function getHandle(): Promise<Handle> {
  globalForDb.__maisonLuneDb ??= connect().catch((error) => {
    globalForDb.__maisonLuneDb = undefined;
    throw error;
  });
  return globalForDb.__maisonLuneDb;
}

export async function getDb(): Promise<Db> {
  return (await getHandle()).db;
}

/** Postgres error code raised by the bookings_no_overlap constraint. */
export const EXCLUSION_VIOLATION = "23P01";

/** Finds the Postgres error code, which drivers may wrap in other errors. */
export function pgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === "string") return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}
