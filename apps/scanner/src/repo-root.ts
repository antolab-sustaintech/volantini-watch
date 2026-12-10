import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = dirname(fileURLToPath(import.meta.url));

export const repoRoot = resolve(currentDirectory, "../../..");
export const migrationsDirectory = resolve(repoRoot, "db/migrations");
export const fixtureDirectory = resolve(repoRoot, "fixtures/pilot-chain");
