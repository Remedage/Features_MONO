import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projects = ["platform_api", "MedDocs_api", "PtManage_api", "sched_api", "stock_api", "lab_report_api"];

for (const project of projects) {
  const projectDirectory = path.join(repositoryRoot, "apps", project);
  const python = path.join(
    projectDirectory,
    ".venv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  if (!existsSync(python)) {
    console.error(`${project}: ${python} is missing. Restore the API environment before migrating.`);
    process.exit(1);
  }

  console.log(`Applying ${project} Alembic migrations...`);
  const result = spawnSync(python, ["-m", "alembic", "upgrade", "head"], {
    cwd: projectDirectory,
    env: process.env,
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) {
    console.error(`${project}: could not start Alembic: ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`${project}: migration failed with exit code ${result.status ?? "unknown"}.`);
    process.exit(result.status ?? 1);
  }
}

console.log("All service databases are at their migration heads.");
