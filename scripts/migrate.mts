/**
 * Applies every db/migrations/*.sql file that hasn't run yet, in name order.
 * Usage: npm run db:migrate
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pgTable, text } from "drizzle-orm/pg-core";
import { getHandle } from "../src/db/client";

const migrations = pgTable("_migrations", { name: text("name").primaryKey() });

const dir = path.join(process.cwd(), "db", "migrations");
const { execRaw, db, close } = await getHandle();

try {
  await execRaw(`
    create table if not exists _migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  const applied = new Set(
    (await db.select().from(migrations)).map((row) => row.name),
  );
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  let count = 0;

  for (const file of files) {
    if (applied.has(file)) continue;
    const body = await readFile(path.join(dir, file), "utf8");
    // Each file runs in one transaction: it applies completely or not at all.
    try {
      await execRaw(
        `begin;\n${body}\ninsert into _migrations (name) values ('${file.replace(/'/g, "''")}');\ncommit;`,
      );
    } catch (error) {
      await execRaw("rollback;").catch(() => {});
      throw new Error(`Migration ${file} failed`, { cause: error });
    }
    console.log(`  applied ${file}`);
    count++;
  }

  console.log(count ? `Done: ${count} migration(s).` : "Database already up to date.");
} finally {
  await close();
}
