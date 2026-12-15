export type CliCommand =
  | {
      kind: "scan";
      dryRun: boolean;
      fixture: boolean;
      productFilter: string | null;
      summaryOnly: boolean;
    }
  | { kind: "migrate" }
  | { kind: "import-cap"; path: string }
  | { kind: "source-configure"; url: string; reviewed: boolean }
  | { kind: "set-webhook" };

export function parseCliArgs(args: string[]): CliCommand {
  const [command, ...rest] = args;
  if (command === "scan") {
    let dryRun = false;
    let fixture = false;
    let productFilter: string | null = null;
    let summaryOnly = false;
    for (let index = 0; index < rest.length; index += 1) {
      const argument = rest[index];
      if (argument === "--dry") {
        dryRun = true;
      } else if (argument === "--fixture") {
        fixture = true;
      } else if (argument === "--summary-only") {
        summaryOnly = true;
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
    return { kind: "scan", dryRun, fixture, productFilter, summaryOnly };
  }
  if (command === "db:migrate" && rest.length === 0) return { kind: "migrate" };
  if (command === "db:import-cap" && rest.length === 1 && rest[0]) {
    return { kind: "import-cap", path: rest[0] };
  }
  if (command === "source:configure") {
    let url: string | null = null;
    let reviewed = false;
    for (const argument of rest) {
      if (argument === "--reviewed") {
        reviewed = true;
      } else if (!argument.startsWith("--") && url === null) {
        url = argument;
      } else {
        throw new Error(`Unknown source:configure argument: ${argument}`);
      }
    }
    if (!url) throw new Error("source:configure requires the reviewed source URL");
    return { kind: "source-configure", url, reviewed };
  }
  if (command === "telegram:set-webhook" && rest.length === 0) return { kind: "set-webhook" };
  throw new Error(
    "Usage: scan [--dry] [--fixture] [--summary-only] | db:migrate | db:import-cap <cap,lat,lon CSV> | source:configure <https origin> [--reviewed] | telegram:set-webhook",
  );
}
