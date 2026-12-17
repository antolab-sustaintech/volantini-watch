import postgres from "postgres";
import { parseCliArgs } from "./cli-args.js";
import { loadLocalEnv } from "./config.js";
import { databaseUrlFromEnvironment, migrateFromEnvironment } from "./db/migrate.js";
import { importCapCsvFile } from "./db/cap-import.js";
import {
  configureRegisteredSource,
  inspectSources,
  setRegisteredSourceEnabled,
} from "./source-config.js";
import { runScan } from "./run-scan.js";
import { scanExitCode } from "./scan-health.js";
import { operationalScanSummary } from "./scan-summary.js";
import { configureTelegramWebhook } from "./telegram-webhook.js";
import { resolveUserPath } from "./repo-root.js";

async function main(): Promise<void> {
  loadLocalEnv();
  const command = parseCliArgs(process.argv.slice(2));
  switch (command.kind) {
    case "scan": {
      const summary = await runScan({
        dryRun: command.dryRun,
        fixture: command.fixture,
        productFilter: command.productFilter,
        sourceId: command.sourceId,
      });
      const output = command.summaryOnly ? operationalScanSummary(summary) : summary;
      console.log(JSON.stringify(output, null, 2));
      process.exitCode = scanExitCode(summary.health);
      return;
    }
    case "migrate": {
      const applied = await migrateFromEnvironment();
      console.log(JSON.stringify({ applied }, null, 2));
      return;
    }
    case "import-cap": {
      const sql = postgres(databaseUrlFromEnvironment(), { max: 1, prepare: false });
      try {
        const imported = await importCapCsvFile(sql, resolveUserPath(command.path));
        console.log(JSON.stringify({ imported }, null, 2));
      } finally {
        await sql.end();
      }
      return;
    }
    case "source-configure": {
      const sql = postgres(databaseUrlFromEnvironment(), { max: 1, prepare: false });
      try {
        const result = await configureRegisteredSource(sql, {
          sourceId: command.sourceId,
          url: command.url,
          reviewed: command.reviewed,
          displayName: command.displayName,
        });
        console.log(JSON.stringify(result, null, 2));
      } finally {
        await sql.end();
      }
      return;
    }
    case "source-list": {
      const sql = postgres(databaseUrlFromEnvironment(), { max: 1, prepare: false });
      try {
        console.log(JSON.stringify(await inspectSources(sql, process.env, command.sourceId), null, 2));
      } finally {
        await sql.end();
      }
      return;
    }
    case "source-enable":
    case "source-disable": {
      const sql = postgres(databaseUrlFromEnvironment(), { max: 1, prepare: false });
      try {
        const result = await setRegisteredSourceEnabled(
          sql,
          command.sourceId,
          command.kind === "source-enable",
        );
        console.log(JSON.stringify(result, null, 2));
      } finally {
        await sql.end();
      }
      return;
    }
    case "set-webhook": {
      await configureTelegramWebhook(process.env);
      console.log(JSON.stringify({ webhookConfigured: true }));
      return;
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
