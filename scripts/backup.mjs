#!/usr/bin/env node
/**
 * Creates compressed pg_dump backups of every service database in the
 * infra/ui-kitt Docker Compose stack. Dumps are written to backups/ at the
 * repository root and are git-ignored (*.dump).
 *
 * Usage: node scripts/backup.mjs [output-directory]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const composeFile = path.join(repositoryRoot, "infra", "ui-kitt", "docker-compose.yml");
const envFile = path.join(repositoryRoot, "infra", "ui-kitt", ".env");
const outputDirectory = path.resolve(process.argv[2] ?? path.join(repositoryRoot, "backups"));

const services = [
  { container: "meddocs-db", user: "meddocs", database: "meddocs" },
  { container: "ptmanage-db", user: "ptmanage", database: "ptmanage" },
  { container: "scheduler-db", user: "scheduler_app", database: "remedage_scheduler" },
  { container: "platform-db", user: "platform_app", database: "platform" },
];

function compose(args) {
  return execFileSync(
    "docker",
    ["compose", "--env-file", envFile, "-f", composeFile, ...args],
    { cwd: repositoryRoot, stdio: ["ignore", "pipe", "inherit"] },
  );
}

mkdirSync(outputDirectory, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");

for (const service of services) {
  const dumpPath = path.join(outputDirectory, `${service.container}-${stamp}.dump`);
  process.stdout.write(`Backing up ${service.database}... `);
  const dump = compose([
    "exec", "-T", service.container,
    "pg_dump", "-U", service.user, "-Fc", service.database,
  ]);
  writeFileSync(dumpPath, dump);
  console.log(`written to ${path.relative(repositoryRoot, dumpPath)}`);
}

console.log(`\nAll database backups completed in ${outputDirectory}`);
console.log("Store backups outside this repository and follow docs/backup-restore.md for retention.");
