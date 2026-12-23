#!/usr/bin/env node
/**
 * Restores a pg_dump custom-format backup created by scripts/backup.mjs into a
 * service database. This replaces the target database's contents — confirm the
 * target service before running.
 *
 * Usage: node scripts/restore.mjs <path-to-dump> <meddocs-db|ptmanage-db|scheduler-db|platform-db>
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const composeFile = path.join(repositoryRoot, "infra", "ui-kitt", "docker-compose.yml");
const envFile = path.join(repositoryRoot, "infra", "ui-kitt", ".env");

const targets = {
  "meddocs-db": { user: "meddocs", database: "meddocs" },
  "ptmanage-db": { user: "ptmanage", database: "ptmanage" },
  "scheduler-db": { user: "scheduler_app", database: "remedage_scheduler" },
  "platform-db": { user: "platform_app", database: "platform" },
};

const [dumpArgument, container] = process.argv.slice(2);
if (!dumpArgument || !container || !targets[container]) {
  console.error("Usage: node scripts/restore.mjs <path-to-dump> <service-container>");
  console.error(`Services: ${Object.keys(targets).join(", ")}`);
  process.exit(1);
}
const dumpPath = path.resolve(dumpArgument);
if (!existsSync(dumpPath)) {
  console.error(`Dump file not found: ${dumpPath}`);
  process.exit(1);
}
const target = targets[container];

function compose(args, input) {
  return execFileSync(
    "docker",
    ["compose", "--env-file", envFile, "-f", composeFile, ...args],
    { cwd: repositoryRoot, input, stdio: ["pipe", "inherit", "inherit"] },
  );
}

console.log(`Restoring ${path.basename(dumpPath)} into ${target.database} on ${container}...`);
// pg_restore cannot seek inside stdin for the custom format, so copy the dump
// into the container first, restore it, then remove the temporary copy.
const remotePath = `/tmp/remedage-restore-${Date.now()}.dump`;
execFileSync("docker", [
  "compose", "--env-file", envFile, "-f", composeFile,
  "cp", dumpPath, `${container}:${remotePath}`,
], { cwd: repositoryRoot, stdio: "inherit" });
try {
  compose([
    "exec", "-T", container,
    "pg_restore", "-U", target.user, "-d", target.database,
    "--clean", "--if-exists", "--no-owner", remotePath,
  ]);
} finally {
  try {
    compose(["exec", "-T", container, "rm", "-f", remotePath]);
  } catch {
    console.error(`Warning: could not remove ${remotePath} inside ${container}.`);
  }
}
console.log(`Restore into ${target.database} finished. Re-run node scripts/migrate.mjs if the dump predates current migrations.`);
