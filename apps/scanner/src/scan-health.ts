export type ScanHealth = "ok" | "partial" | "failed";

export interface ScanHealthInput {
  fatalReasons: readonly string[];
  errors: readonly string[];
  rejected: number;
}

/**
 * A scan is failed only when it could not complete its core work. Individual
 * rejected items or failed stores remain visible as a partial scan.
 */
export function scanHealth(input: ScanHealthInput): ScanHealth {
  if (input.fatalReasons.length > 0) return "failed";
  if (input.errors.length > 0 || input.rejected > 0) return "partial";
  return "ok";
}

export function scanExitCode(health: ScanHealth): number {
  return health === "failed" ? 1 : 0;
}
