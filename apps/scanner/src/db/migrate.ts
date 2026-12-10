import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import postgres, { type Sql } from "postgres";
import { migrationsDirectory } from "../repo-root.js";

export function databaseUrlFromEnvironment(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.DATABASE_URL?.trim();
  if (!value) {
    throw new Error("DATABASE_URL is required for database operations");
  }
  return value;
}

export async function migrateDatabase(sql: Sql): Promise<string[]> {
  await sql`
    create table if not exists schema_migrations (
      version text primary key,
      applied_at timestamptz not null default now()
    )
  `;
  await sql`alter table schema_migrations enable row level security`;

  const files = (await readdir(migrationsDirectory))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const applied = new Set(
    (await sql<{ version: string }[]>`select version from schema_migrations`).map(
      (row) => row.version,
    ),
  );
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const contents = await readFile(resolve(migrationsDirectory, file), "utf8");
    await sql.begin(async (transaction) => {
      await transaction.unsafe(contents);
      await transaction`insert into schema_migrations (version) values (${file})`;
    });
    newlyApplied.push(file);
  }

  return newlyApplied;
}

export async function migrateFromEnvironment(): Promise<string[]> {
  const sql = postgres(databaseUrlFromEnvironment(), { max: 1, prepare: false });
  try {
    return await migrateDatabase(sql);
  } finally {
    await sql.end();
  }
}
