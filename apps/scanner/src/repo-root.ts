import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const currentDirectory = dirname(fileURLToPath(import.meta.url));

export const repoRoot = resolve(currentDirectory, "../../..");
export const migrationsDirectory = resolve(repoRoot, "db/migrations");
export const fixtureDirectory = resolve(repoRoot, "fixtures/pilot-chain");

/**
 * Resolve a path typed by the user.
 *
 * `pnpm --filter <pkg> exec` runs the script with the package directory as the
 * working directory, so a relative path would resolve inside `apps/scanner`
 * instead of where the user invoked the command. `INIT_CWD` preserves the
 * original directory; fall back to `process.cwd()` outside pnpm.
 */
export function resolveUserPath(
  path: string,
  base: string = process.env.INIT_CWD ?? process.cwd(),
): string {
  return isAbsolute(path) ? path : resolve(base, path);
}
