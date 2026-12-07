// `t3-monitor service install|uninstall|status`: keeps `t3-monitor run` going in the background on
// macOS with launchd. It starts at login, restarts if it stops, and logs to ~/Library/Logs.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_ID } from "./config.mjs";

export const LABEL = APP_ID;
const SOURCE = fileURLToPath(new URL("..", import.meta.url));
/** Env the service passes on, when set in the shell that installs it. */
const PASSED_ENV = ["T3_BIN", "T3CODE_HOME", "T3_MONITOR_HOME"];

export const plistPath = (home = os.homedir()) => path.join(home, "Library", "LaunchAgents", `${LABEL}.plist`);
export const logPath = (home = os.homedir()) => path.join(home, "Library", "Logs", "t3-monitor.log");
/**
 * Where the service runs from. macOS keeps background jobs out of Downloads, Documents and Desktop,
 * where a clone often lives, so the job runs a copy of the companion from Application Support.
 */
export const installDir = (home = os.homedir()) => path.join(home, "Library", "Application Support", "t3-monitor", "companion");

/** Copies bin/, lib/ and package.json (for "type": "module") to the install folder. */
export function copyCompanion(dest, source = SOURCE) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  for (const part of ["bin", "lib"]) fs.cpSync(path.join(source, part), path.join(dest, part), { recursive: true });
  fs.copyFileSync(path.join(source, "package.json"), path.join(dest, "package.json"));
  return path.join(dest, "bin", "t3-monitor.mjs");
}

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The launchd job. Pure, so the tests check it without touching launchd. */
export function buildPlist({ nodePath, scriptPath, host, env = {}, log }) {
  const args = [nodePath, scriptPath, "run", "--bar", host];
  // launchd starts with a bare PATH: add the usual places for sqlite3 and Homebrew, and node's own folder.
  const PATH = [path.dirname(nodePath), "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"].join(":");
  const allEnv = { PATH, ...env };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${xml(a)}</string>`).join("\n")}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(allEnv).map(([k, v]) => `    <key>${xml(k)}</key>\n    <string>${xml(v)}</string>`).join("\n")}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`;
}

function launchctl(args) {
  return new Promise((resolve) => {
    execFile("launchctl", args, { timeout: 10000 }, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}${stderr}` }));
  });
}

const domain = () => `gui/${process.getuid()}`;

function macOnly() {
  if (process.platform !== "darwin") {
    throw new Error("The background service is macOS only. Elsewhere, run `t3-monitor run` from your own service manager");
  }
}

export async function installService({ host, key, home = os.homedir(), nodePath = process.execPath }) {
  macOnly();
  const env = {};
  for (const name of PASSED_ENV) if (process.env[name]) env[name] = process.env[name];
  if (key) env.T3_MONITOR_BAR_KEY = key;
  const scriptPath = copyCompanion(installDir(home));
  const file = plistPath(home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(logPath(home)), { recursive: true });
  // 0600: the file can hold the bar's Wi-Fi key.
  fs.writeFileSync(file, buildPlist({ nodePath, scriptPath, host, env, log: logPath(home) }), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  await launchctl(["bootout", `${domain()}/${LABEL}`]);
  const res = await launchctl(["bootstrap", domain(), file]);
  if (!res.ok) throw new Error(`launchctl could not start it: ${res.out.trim()}`);
  return { file, log: logPath(home) };
}

export async function uninstallService({ home = os.homedir() } = {}) {
  macOnly();
  await launchctl(["bootout", `${domain()}/${LABEL}`]);
  const file = plistPath(home);
  const had = fs.existsSync(file);
  if (had) fs.unlinkSync(file);
  fs.rmSync(path.dirname(installDir(home)), { recursive: true, force: true });
  return { removed: had };
}

/** null when there is no launchd (not macOS). */
export async function serviceStatus({ home = os.homedir() } = {}) {
  if (process.platform !== "darwin") return null;
  const file = plistPath(home);
  if (!fs.existsSync(file)) return { installed: false, running: false, host: null, log: logPath(home) };
  const text = fs.readFileSync(file, "utf8");
  const host = text.match(/<string>--bar<\/string>\s*<string>([^<]*)<\/string>/)?.[1] ?? null;
  const res = await launchctl(["print", `${domain()}/${LABEL}`]);
  return { installed: true, running: res.ok && /state = running/.test(res.out), host, log: logPath(home) };
}
