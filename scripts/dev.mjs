import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";
const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const activePorts = new Set();
const children = new Set();

function findAvailablePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen({ host, port: 0, exclusive: true }, () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        if (!port || activePorts.has(port)) {
          findAvailablePort().then(resolve, reject);
          return;
        }
        activePorts.add(port);
        resolve(port);
      });
    });
  });
}

function startProcess(label, executable, args, cwd, env) {
  const child = spawn(executable, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: "inherit",
    windowsHide: true,
  });
  children.add(child);
  child.once("error", (error) => {
    console.error(`${label} could not start: ${error.message}`);
    children.delete(child);
  });
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (!shuttingDown) {
      console.log(`${label} stopped${signal ? ` (${signal})` : code === 0 ? "" : ` (exit ${code})`}.`);
    }
  });
  return child;
}

let shuttingDown = false;
function stopChildren() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill();
  if (children.size > 0) {
    setTimeout(() => process.exit(process.exitCode ?? 0), 3000).unref();
  }
}

process.on("SIGINT", () => {
  process.exitCode = 130;
  stopChildren();
});
process.on("SIGTERM", () => {
  process.exitCode = 143;
  stopChildren();
});

async function main() {
  const services = [
    { key: "platformApi", label: "Project portal API", project: "platform_api" },
    { key: "medDocsApi", label: "MedDocs API", project: "MedDocs_api" },
    { key: "ptManageApi", label: "PtManage API", project: "PtManage_api" },
    { key: "schedulerApi", label: "Scheduler API", project: "sched_api" },
    { key: "stockApi", label: "Stock API", project: "stock_api" },
    { key: "labReportApi", label: "Lab Report API", project: "lab_report_api" },
    { key: "platformWeb", label: "Project portal", project: "platform_portal" },
    { key: "creatorConsole", label: "Creator console", project: "creator_console" },
    { key: "hospitalConsole", label: "Hospital console", project: "hospital_console" },
    { key: "medDocsWeb", label: "MedDocs", project: "MedDocs" },
    { key: "ptManageWeb", label: "PtManage", project: "PtManage" },
    { key: "schedulerWeb", label: "Scheduler", project: "sched" },
    { key: "stockWeb", label: "StockManager", project: "stock" },
    { key: "labReportWeb", label: "LabReport", project: "lab_report" },
  ];

  for (const service of services) {
    service.port = await findAvailablePort();
    service.url = `http://${host}:${service.port}`;
  }

  const byKey = Object.fromEntries(services.map((service) => [service.key, service]));
  console.log("Available localhost ports selected:");
  for (const service of services) console.log(`  ${service.label}: ${service.url}`);
  console.log("  Identity provider: Auth0 (configured in apps/platform_api/.env)");
  console.log(`  Project portal: ${byKey.platformWeb.url}/`);
  console.log(`  Creator console: ${byKey.creatorConsole.url}/`);
  console.log(`  Hospital console: ${byKey.hospitalConsole.url}/`);
  console.log(`  Project portal API: ${byKey.platformApi.url}/`);
  console.log(`  Portal OIDC callback: ${byKey.platformApi.url}/auth/callback`);
  console.log("Press Ctrl+C to stop the services.\n");

  const apiDefinitions = [
    { key: "medDocsApi", corsKey: "MEDDOCS_ALLOWED_ORIGINS", webKey: "medDocsWeb" },
    { key: "ptManageApi", corsKey: "PATIENT_CORS_ORIGINS", webKey: "ptManageWeb" },
    { key: "schedulerApi", corsKey: "FRONTEND_ORIGINS", webKey: "schedulerWeb" },
    { key: "stockApi", corsKey: "STOCK_CORS_ORIGINS", webKey: "stockWeb" },
    { key: "labReportApi", corsKey: "LAB_REPORT_CORS_ORIGINS", webKey: "labReportWeb" },
  ];

  const webOrigins = [
    byKey.platformWeb.url,
    byKey.creatorConsole.url,
    byKey.hospitalConsole.url,
    byKey.medDocsWeb.url,
    byKey.ptManageWeb.url,
    byKey.schedulerWeb.url,
    byKey.stockWeb.url,
    byKey.labReportWeb.url,
  ].join(",");
  const platformApi = byKey.platformApi;
  const platformDirectory = path.join(repositoryRoot, "apps", platformApi.project);
  const platformPython = path.join(
    platformDirectory,
    ".venv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  if (!existsSync(platformPython)) {
    console.error(`Project portal API: ${platformPython} is missing. Restore its environment before launching the portal.`);
  } else {
    startProcess(
      "Project portal API",
      platformPython,
      ["-m", "uvicorn", "main:app", "--host", host, "--port", String(platformApi.port)],
      platformDirectory,
      {
        PORT: String(platformApi.port),
        AUTH0_REDIRECT_URI: `${platformApi.url}/auth/callback`,
        PLATFORM_ALLOWED_ORIGINS: webOrigins,
        PLATFORM_MEDDOCS_URL: byKey.medDocsWeb.url,
        PLATFORM_PTMANAGE_URL: byKey.ptManageWeb.url,
        PLATFORM_SCHEDULER_URL: byKey.schedulerWeb.url,
        PLATFORM_STOCK_URL: byKey.stockWeb.url,
        PLATFORM_LAB_REPORT_URL: byKey.labReportWeb.url,
        PLATFORM_PORTAL_URL: byKey.platformWeb.url,
        PLATFORM_HOSPITAL_CONSOLE_URL: byKey.hospitalConsole.url,
      },
    );
  }

  for (const definition of apiDefinitions) {
    const api = byKey[definition.key];
    const web = byKey[definition.webKey];
    const apiDirectory = path.join(repositoryRoot, "apps", api.project);
    const python = path.join(
      apiDirectory,
      ".venv",
      process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
    );
    if (!existsSync(python)) {
      console.error(`${api.label}: ${python} is missing. Install this API's locked environment first.`);
      continue;
    }

    const apiEnvironment = {
      PORT: String(api.port),
      [definition.corsKey]: web.url,
      PLATFORM_API_URL: platformApi.url,
    };
    if (definition.key === "ptManageApi") {
      apiEnvironment.PATIENT_FRONTEND_URL = `${web.url}/`;
      apiEnvironment.MEDDOCS_API_URL = byKey.medDocsApi.url;
    }
    if (definition.key === "schedulerApi") apiEnvironment.PTMANAGE_API_URL = byKey.ptManageApi.url;
    if (definition.key === "labReportApi") {
      apiEnvironment.PTMANAGE_API_URL = byKey.ptManageApi.url;
      apiEnvironment.MEDDOCS_API_URL = byKey.medDocsApi.url;
    }

    startProcess(
      api.label,
      python,
      ["-m", "uvicorn", "main:app", "--host", host, "--port", String(api.port)],
      apiDirectory,
      apiEnvironment,
    );
  }

  for (const [apiKey, webKey] of [
    ["platformApi", "platformWeb"],
    ["platformApi", "creatorConsole"],
    ["platformApi", "hospitalConsole"],
    ["medDocsApi", "medDocsWeb"],
    ["ptManageApi", "ptManageWeb"],
    ["schedulerApi", "schedulerWeb"],
    ["stockApi", "stockWeb"],
    ["labReportApi", "labReportWeb"],
  ]) {
    const api = byKey[apiKey];
    const web = byKey[webKey];
    const webDirectory = path.join(repositoryRoot, "apps", web.project);
    const viteCli = path.join(webDirectory, "node_modules", "vite", "bin", "vite.js");
    if (!existsSync(viteCli)) {
      console.error(`${web.label}: frontend dependencies are missing. Run npm ci in ${webDirectory}.`);
      continue;
    }

    startProcess(
      `${web.label} frontend`,
      process.execPath,
      [viteCli, "--host", host, "--port", String(web.port), "--strictPort"],
      webDirectory,
      {
        ...(apiKey === "platformApi" ? { VITE_PLATFORM_API_URL: api.url } : { VITE_API_BASE_URL: api.url }),
        VITE_PLATFORM_API_URL: platformApi.url,
        VITE_STAFF_PORTAL_URL: byKey.platformWeb.url,
        VITE_CREATOR_CONSOLE_URL: byKey.creatorConsole.url,
        VITE_HOSPITAL_CONSOLE_URL: byKey.hospitalConsole.url,
        DEVFRAME_DISABLE_INSTANCE_REGISTRY: "1",
      },
    );
  }
}

main().catch((error) => {
  process.exitCode = 1;
  console.error(error.message);
  stopChildren();
});
