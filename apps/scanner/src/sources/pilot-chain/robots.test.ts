import { describe, expect, it } from "vitest";
import { PilotChainClient } from "./client.js";
import { isPathAllowedByRobots } from "./robots.js";

describe("robots.txt evaluation", () => {
  const robots = `
# Synthetic rules
User-agent: AnotherAgent
Disallow: /

User-agent: *
Disallow: /private/
Allow: /private/public/
Disallow: /services/private
Allow: /services/private
`;

  it("uses only wildcard groups and applies longest-match Allow/Disallow", () => {
    expect(isPathAllowedByRobots(robots, "/services/public.json")).toBe(true);
    expect(isPathAllowedByRobots(robots, "/private/offers")).toBe(false);
    expect(isPathAllowedByRobots(robots, "/private/public/offers")).toBe(true);
    expect(isPathAllowedByRobots(robots, "/private-publicity")).toBe(true);
    expect(isPathAllowedByRobots(robots, "/services/private")).toBe(true);
  });

  it("allows paths when no wildcard rule matches", () => {
    expect(isPathAllowedByRobots("User-agent: Other\nDisallow: /", "/x")).toBe(
      true,
    );
    expect(isPathAllowedByRobots("User-agent: *\nDisallow:", "/x")).toBe(
      true,
    );
  });

  it("treats a missing robots.txt as allow", async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response("not found", { status: 404 });
    const client = new PilotChainClient({
      baseUrl: "https://source.invalid",
      fetchImpl,
      minIntervalMs: 0,
    });

    await expect(
      client.isPathAllowedByRobots("/services/public.json"),
    ).resolves.toBe(true);
  });
});
