import { z } from "zod";
import type { UnitPriceUnit, ProductFacets } from "@volantini-watch/shared";
import {
  defaultWatchOptions,
  type DiscoveryPolicy,
  type LocationMode,
  type TargetBehavior,
  type WatchChannel,
  type WatchOptions,
  type WatchRecurrence,
} from "@volantini-watch/db";

const unitSchema = z.enum(["eur_per_kg", "eur_per_l", "eur_per_wash", "eur_per_unit"]);
const idSchema = z.string().uuid();

export type WatchCommand =
  | {
      kind: "create";
      matchBasis: "exact" | "brand" | "generic";
      fields: string[];
      comparisonUnit: UnitPriceUnit;
      facets: ProductFacets;
      options: WatchOptions;
    }
  | { kind: "set"; watchId: string; flags: string[] }
  | { kind: "delete" | "pause" | "resume"; watchId: string }
  | { kind: "exclusion"; watchId: string; sourceId: string; excluded: boolean };

function validId(value: string | undefined): string {
  return idSchema.parse(value);
}

export function isWatchId(value: string): boolean {
  return idSchema.safeParse(value).success;
}

function enumValue<T extends string>(value: string, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw new Error("Invalid option");
  return value as T;
}

export function parseWatchOptions(flags: string[], base: WatchOptions): WatchOptions {
  const result: WatchOptions = { ...base };
  for (const flag of flags) {
    const match = /^--([a-z]+)\s+(\S+)$/.exec(flag.trim());
    if (!match) throw new Error("Invalid option syntax");
    const [, name, value] = match;
    if (name === undefined || value === undefined) throw new Error("Invalid option");
    switch (name) {
      case "recurrence":
        result.recurrence = enumValue<WatchRecurrence>(value, ["recurring", "one_time"]);
        break;
      case "target": {
        if (value === "none") {
          result.targetUnitPrice = null;
          result.targetBehavior = null;
          break;
        }
        const [rawPrice, rawBehavior, extra] = value.split(":");
        const price = Number(rawPrice);
        if (extra !== undefined || !Number.isFinite(price) || price <= 0 || price > 999999) {
          throw new Error("Invalid target");
        }
        result.targetUnitPrice = price;
        result.targetBehavior = enumValue<TargetBehavior>(rawBehavior ?? "", ["hard", "highlight"]);
        break;
      }
      case "channel":
        result.channel = enumValue<WatchChannel>(value, ["in_store", "online", "both"]);
        break;
      case "location": {
        if (value === "default" || value === "anywhere") {
          result.locationMode = enumValue<LocationMode>(value, ["default", "anywhere"]);
          result.customRadiusKm = null;
          break;
        }
        const [custom, rawRadius, extra] = value.split(":");
        const radius = Number(rawRadius);
        if (custom !== "custom" || extra !== undefined || !Number.isFinite(radius) || radius <= 0 || radius > 200) {
          throw new Error("Invalid location");
        }
        result.locationMode = "custom";
        result.customRadiusKm = radius;
        break;
      }
      case "discovery":
        result.discoveryPolicy = enumValue<DiscoveryPolicy>(value, ["strict", "curated", "open"]);
        break;
      default:
        throw new Error("Unknown option");
    }
  }
  return result;
}

function parseFacets(flags: string[]): { facets: ProductFacets; optionFlags: string[] } {
  const facets: ProductFacets = {};
  const optionFlags: string[] = [];
  for (const flag of flags) {
    const match = /^--facet\s+([a-zA-Z0-9_-]+)=(\S+)$/.exec(flag.trim());
    if (match) {
      const [, key, value] = match;
      if (!key || value === undefined) throw new Error("Invalid facet");
      facets[key] = value === "true" ? true : value === "false" ? false : value;
    } else {
      optionFlags.push(flag);
    }
  }
  return { facets, optionFlags };
}

export function parseWatchCommand(text: string): WatchCommand {
  const [operation, ...rest] = text.trim().split(/\s+/);
  if (operation === "delete" || operation === "pause" || operation === "resume") {
    if (rest.length !== 1) throw new Error("Watch id required");
    return { kind: operation, watchId: validId(rest[0]) };
  }
  if (operation === "exclude" || operation === "include") {
    if (rest.length !== 2 || !rest[1]) throw new Error("Watch and source required");
    return {
      kind: "exclusion",
      watchId: validId(rest[0]),
      sourceId: rest[1],
      excluded: operation === "exclude",
    };
  }
  const remainder = text.trim().slice((operation ?? "").length).trim();
  if (operation === "set") {
    const [watchId, ...optionText] = remainder.split(/\s+--/);
    const flags = optionText.map((value) => `--${value.trim()}`);
    if (flags.length === 0) throw new Error("No options supplied");
    return { kind: "set", watchId: validId(watchId), flags };
  }
  if (operation !== "exact" && operation !== "brand" && operation !== "generic") {
    throw new Error("Unknown watch operation");
  }
  const [fieldText, ...optionText] = remainder.split(/\s+--/);
  const fields = (fieldText ?? "").split("|").map((value) => value.trim());
  const expectedFields = operation === "exact" ? 5 : operation === "brand" ? 3 : 2;
  if (fields.length !== expectedFields || fields.some((value) => !value || value.length > 160)) {
    throw new Error("Invalid watch fields");
  }
  const comparisonUnit = unitSchema.parse(fields[fields.length - 1]);
  const { facets, optionFlags } = parseFacets(optionText.map((value) => `--${value.trim()}`));
  const base: WatchOptions = {
    ...defaultWatchOptions,
    discoveryPolicy: operation === "generic" ? "open" : "curated",
  };
  return {
    kind: "create",
    matchBasis: operation,
    fields: fields.slice(0, -1),
    comparisonUnit,
    facets,
    options: parseWatchOptions(optionFlags, base),
  };
}
