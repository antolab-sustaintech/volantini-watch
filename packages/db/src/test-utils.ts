import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import postgres, { type Sql } from "postgres";

export interface TestDatabase {
  sql: Sql;
  schema: string;
  migrate: (only?: string) => Promise<void>;
  close: () => Promise<void>;
}

export async function createTestDatabase(url: string): Promise<TestDatabase> {
  if (!new URL(url).pathname.toLowerCase().includes("test")) {
    throw new Error("TEST_DATABASE_URL must identify a test database");
  }
  const schema = `m2_${randomUUID().replaceAll("-", "")}`;
  const admin = postgres(url, { max: 1, prepare: false });
  await admin`select pg_advisory_lock(741852963)`;
  try {
    await admin`create extension if not exists pgcrypto`;
    await admin.unsafe(`create schema ${schema}`);
  } finally {
    await admin`select pg_advisory_unlock(741852963)`;
  }
  const sql = postgres(url, {
    max: 1,
    prepare: false,
    connection: { search_path: schema },
  });
  const migrationsDirectory = fileURLToPath(new URL("../../../db/migrations/", import.meta.url));
  const migrate = async (only?: string): Promise<void> => {
    await sql`create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())`;
    await sql`alter table schema_migrations enable row level security`;
    const applied = new Set((await sql<{ version: string }[]>`select version from schema_migrations`).map((row) => row.version));
    const files = (await readdir(migrationsDirectory)).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files) {
      if (applied.has(file) || (only !== undefined && file > only)) continue;
      const contents = await readFile(`${migrationsDirectory}${file}`, "utf8");
      await sql.begin(async (transaction) => {
        await transaction.unsafe(contents);
        await transaction`insert into schema_migrations (version) values (${file})`;
      });
    }
  };
  return {
    sql,
    schema,
    migrate,
    close: async () => {
      await sql.end();
      await admin.unsafe(`drop schema ${schema} cascade`);
      await admin.end();
    },
  };
}
