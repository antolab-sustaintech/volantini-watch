interface RobotsRule {
  allow: boolean;
  pattern: string;
}

interface RobotsGroup {
  userAgents: string[];
  rules: RobotsRule[];
}

const DEFAULT_USER_AGENT = "VolantiniWatch/0.1 (personal retail-offer monitor)";

function parseRobotsGroups(robotsTxt: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const separator = line.indexOf(":");
    if (separator < 0) continue;

    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();

    if (field === "user-agent") {
      if (!current || current.rules.length > 0) {
        current = { userAgents: [], rules: [] };
        groups.push(current);
      }
      current.userAgents.push(value.toLowerCase());
      continue;
    }

    if ((field === "allow" || field === "disallow") && current && value) {
      current.rules.push({ allow: field === "allow", pattern: value });
    }
  }

  return groups;
}

function productToken(userAgent: string): string {
  return userAgent.trim().split(/[\s/]/)[0]?.toLowerCase() ?? "";
}

function matchesUserAgent(agent: string, product: string): boolean {
  if (agent === "*") return false;
  return agent === product || product.startsWith(agent);
}

function escapeRegex(value: string): string {
  return value.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
}

function ruleMatches(pattern: string, target: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const regex = new RegExp(
    `^${body.split("*").map(escapeRegex).join(".*")}${anchored ? "$" : ""}`,
  );
  return regex.test(target);
}

/**
 * robots.txt evaluator for our declared User-Agent, falling back to the
 * wildcard group. Supports `*` wildcards, `$` end anchors, query strings, and
 * longest matching Allow/Disallow precedence (Allow wins equal specificity).
 */
export function isPathAllowedByRobots(
  robotsTxt: string,
  targetPath: string,
  userAgent: string = DEFAULT_USER_AGENT,
): boolean {
  const path = new URL(targetPath, "https://robots.invalid");
  const target = `${path.pathname}${path.search}`;
  const groups = parseRobotsGroups(robotsTxt);
  const product = productToken(userAgent);
  const specificGroups = groups.filter((group) =>
    group.userAgents.some((agent) => matchesUserAgent(agent, product)),
  );
  const applicableGroups = specificGroups.length > 0
    ? specificGroups
    : groups.filter((group) => group.userAgents.includes("*"));

  const matches = applicableGroups
    .flatMap((group) => group.rules)
    .filter((rule) => ruleMatches(rule.pattern, target))
    .sort((left, right) => right.pattern.length - left.pattern.length);

  const longest = matches[0];
  if (!longest) return true;
  return matches
    .filter((rule) => rule.pattern.length === longest.pattern.length)
    .some((rule) => rule.allow);
}
