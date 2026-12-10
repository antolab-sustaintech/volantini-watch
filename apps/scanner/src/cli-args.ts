export type CliCommand =
  | { kind: "scan"; dryRun: boolean; fixture: boolean; productFilter: string | null }
  | { kind: "migrate" }
  | { kind: "import-cap"; path: string }
  | { kind: "set-webhook" };

export function parseCliArgs(args: string[]): CliCommand {
  const [command, ...rest] = args;
  if (command === "scan") {
    let dryRun = false;
    let fixture = false;
    let productFilter: string | null = null;
    for (let index = 0; index < rest.length; index += 1) {
      const argument = rest[index];
      if (argument === "--dry") {
        dryRun = true;
      } else if (argument === "--fixture") {
        fixture = true;
      } else if (argument === "--product") {
        const value = rest[index + 1]?.trim();
        if (!value || value.startsWith("--")) {
          throw new Error("--product requires a non-empty display filter");
        }
        productFilter = value;
        index += 1;
      } else {
        throw new Error(`Unknown scan argument: ${argument}`);
      }
    }
    return { kind: "scan", dryRun, fixture, productFilter };
  }
  if (command === "db:migrate" && rest.length === 0) return { kind: "migrate" };
  if (command === "db:import-cap" && rest.length === 1 && rest[0]) {
    return { kind: "import-cap", path: rest[0] };
  }
  if (command === "telegram:set-webhook" && rest.length === 0) return { kind: "set-webhook" };
  throw new Error("Usage: scan [--dry] [--fixture] | db:migrate | db:import-cap <cap,lat,lon CSV> | telegram:set-webhook");
}
