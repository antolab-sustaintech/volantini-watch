import type { SourceBootstrap } from "../config.js";
import type { SourceAdapter, SourceDefinition } from "./contract.js";
import { embeddedJsonSource } from "./embedded-json/index.js";
import { nuxtPayloadSource } from "./nuxt-payload/index.js";
import { structuredJsonSource } from "./structured-json/index.js";

/** A type-erased registry entry; registry entries are added through defineSource. */
export interface RegisteredSource {
  readonly sourceId: string;
  readonly envPrefix: string;
  readonly requiredPaths: readonly string[];
  createAdapter(
    env: NodeJS.ProcessEnv,
    bootstrap: SourceBootstrap | null,
    options?: { allowEnvBaseUrl?: boolean },
  ): SourceAdapter;
  createRobotsProbe(baseUrl: string): {
    assertPublicPathAllowed(path: string | URL): Promise<void>;
  };
  runFixture?: SourceDefinition<unknown>["runFixture"];
}

export function defineSource<TSettings>(
  definition: SourceDefinition<TSettings>,
): RegisteredSource {
  return {
    sourceId: definition.sourceId,
    envPrefix: definition.envPrefix,
    requiredPaths: definition.requiredPaths,
    createAdapter: (env, bootstrap, options) =>
      definition.createAdapter(
        definition.parseSettings(env, bootstrap, options),
      ),
    createRobotsProbe: (baseUrl) => definition.createRobotsProbe(baseUrl),
    ...(definition.runFixture ? { runFixture: definition.runFixture } : {}),
  };
}

const definitions: readonly RegisteredSource[] = [
  defineSource(structuredJsonSource),
  defineSource(nuxtPayloadSource),
  defineSource(embeddedJsonSource),
];

export function listSourceDefinitions(): readonly RegisteredSource[] {
  return definitions;
}

export function getSourceDefinition(sourceId: string): RegisteredSource {
  const definition = definitions.find((entry) => entry.sourceId === sourceId);
  if (!definition) {
    throw new Error(
      `Unknown source id "${sourceId}"; registered sources: ${definitions.map((entry) => entry.sourceId).join(", ")}`,
    );
  }
  return definition;
}

/** Legacy `source:configure <url>` without an id targets the original registered source. */
export function resolveSourceDefinition(sourceId: string | null): RegisteredSource {
  if (sourceId) return getSourceDefinition(sourceId);
  const first = definitions[0];
  if (!first) throw new Error("No source adapters are registered");
  return first;
}
