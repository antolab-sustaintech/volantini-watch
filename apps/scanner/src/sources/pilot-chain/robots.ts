interface RobotsRule {
  allow: boolean;
  path: string;
}

interface RobotsGroup {
  userAgents: string[];
  rules: RobotsRule[];
}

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
      current.rules.push({ allow: field === "allow", path: value });
    }
  }

  return groups;
}

/**
 * Small robots evaluator for User-agent: * rules. Longest matching path wins;
 * Allow wins a tie. Wildcards and explicit named-agent groups are out of scope.
 */
export function isPathAllowedByRobots(
  robotsTxt: string,
  targetPath: string,
): boolean {
  const path = new URL(targetPath, "https://robots.invalid");
  const target = `${path.pathname}${path.search}`;
  const matches = parseRobotsGroups(robotsTxt)
    .filter((group) => group.userAgents.includes("*"))
    .flatMap((group) => group.rules)
    .filter((rule) => target.startsWith(rule.path))
    .sort((left, right) => right.path.length - left.path.length);

  const longest = matches[0];
  if (!longest) return true;
  return matches
    .filter((rule) => rule.path.length === longest.path.length)
    .some((rule) => rule.allow);
}
