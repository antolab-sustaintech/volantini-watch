export type CliCommand =
  | {
      kind: "scan";
      dryRun: boolean;
      fixture: boolean;
      productFilter: string | null;
      summaryOnly: boolean;
      sourceId: string | null;
    }
  | { kind: "migrate" }
  | { kind: "import-cap"; path: string }
  | {
      kind: "source-configure";
      sourceId: string | null;
      url: string;
      reviewed: boolean;
      displayName: string | null;
    }
  | { kind: "source-list"; sourceId: string | null }
  | { kind: "source-enable"; sourceId: string }
  | { kind: "source-disable"; sourceId: string }
  | { kind: "set-webhook" };

const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

function parseSourceId(value: string | undefined, label: string): string {
  const trimmed = value?.trim();
  if (!trimmed || !SOURCE_ID_PATTERN.test(trimmed)) {
    throw new Error(`${label} must be a lowercase source id such as my-chain`);
  }
  return trimmed;
}

export function parseCliArgs(args: string[]): CliCommand {
  const [command, ...rest] = args;
  if (command === "scan") {
    let dryRun = false;
    let fixture = false;
    let productFilter: string | null = null;
    let summaryOnly = false;
    let sourceId: string | null = null;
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
      } else if (argument === "--source") {
        sourceId = parseSourceId(rest[index + 1], "--source");
        index += 1;
      } else {
        throw new Error(`Unknown scan argument: ${argument}`);
      }
    }
    return { kind: "scan", dryRun, fixture, productFilter, summaryOnly, sourceId };
  }
  if (command === "db:migrate" && rest.length === 0) return { kind: "migrate" };
  if (command === "db:import-cap" && rest.length === 1 && rest[0]) {
    return { kind: "import-cap", path: rest[0] };
  }
  if (command === "source:configure") {
    let sourceId: string | null = null;
    let url: string | null = null;
    let reviewed = false;
    let displayName: string | null = null;
    for (let index = 0; index < rest.length; index += 1) {
      const argument = rest[index];
      if (argument === "--reviewed") {
        reviewed = true;
      } else if (argument === "--name") {
        const value = rest[index + 1]?.trim();
        if (!value || value.startsWith("--")) {
          throw new Error("--name requires a non-empty supermarket name");
        }
        if (value.length > 120) throw new Error("--name must be at most 120 characters");
        displayName = value;
        index += 1;
      } else if (argument === "--source") {
        sourceId = parseSourceId(rest[index + 1], "--source");
        index += 1;
      } else if (
        argument !== undefined
        && !argument.startsWith("--")
        && url === null
        && /^https?:\/\//i.test(argument)
      ) {
        url = argument;
      } else if (argument !== undefined && !argument.startsWith("--") && sourceId === null && url === null) {
        sourceId = parseSourceId(argument, "source id");
      } else {
        throw new Error(`Unknown source:configure argument: ${argument}`);
      }
    }
    if (!url) throw new Error("source:configure requires the reviewed source URL");
    return {
      kind: "source-configure",
      sourceId,
      url,
      reviewed,
      displayName,
    };
  }
  if (command === "source:list") {
    if (rest.length > 1) throw new Error("source:list accepts at most one source id");
    const sourceId = rest[0] ? parseSourceId(rest[0], "source id") : null;
    return { kind: "source-list", sourceId };
  }
  if (command === "source:enable" || command === "source:disable") {
    if (rest.length !== 1) {
      throw new Error(`${command} requires exactly one registered source id`);
    }
    const sourceId = parseSourceId(rest[0], "source id");
    return command === "source:enable"
      ? { kind: "source-enable", sourceId }
      : { kind: "source-disable", sourceId };
  }
  if (command === "telegram:set-webhook" && rest.length === 0) return { kind: "set-webhook" };
  throw new Error(
    "Usage: scan [--dry] [--fixture] [--summary-only] [--source <id>] | db:migrate | db:import-cap <cap,lat,lon CSV> | source:configure [source-id] <https origin> [--reviewed] [--name <supermarket>] | source:list [source-id] | source:enable <source-id> | source:disable <source-id> | telegram:set-webhook",
  );
}
