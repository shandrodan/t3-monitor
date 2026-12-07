import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const APP_ID = "io.github.shandrodan.t3-monitor";
export const DEFAULT_BAR_HOST = "10.0.4.20";
/** BUSY Bar Emulator on this computer. `--emulator` or `T3_MONITOR_BAR=emulator` picks it. */
export const EMULATOR_HOST = "127.0.0.1:8640";
export const DEFAULT_INTERVAL_SECONDS = 5;
export const MIN_INTERVAL_SECONDS = 2;
export const DEFAULT_HEARTBEAT_SECONDS = 60;
export const MAX_PEOPLE = 8;

export function getConfigDir() {
  const override = process.env.T3_MONITOR_HOME;
  if (override && override.trim() !== "") {
    return path.resolve(override.trim());
  }
  return path.join(os.homedir(), ".config", "t3-monitor");
}

export function getStatePath(dir = getConfigDir()) {
  return path.join(dir, "state.json");
}

export function writeJsonAtomic(filePath, data, mode = 0o600) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const suffix = `${process.pid}.${crypto.randomBytes(6).toString("hex")}`;
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp.${suffix}`);
  const payload = JSON.stringify(data, null, 2) + "\n";

  try {
    fs.writeFileSync(tmpPath, payload, { encoding: "utf8", mode });
    if (process.platform !== "win32") {
      fs.chmodSync(tmpPath, mode);
    }
    fs.renameSync(tmpPath, filePath);
    if (process.platform !== "win32") {
      fs.chmodSync(filePath, mode);
    }
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Best-effort cleanup of temp file.
    }
    throw err;
  }

  return filePath;
}

export function createEmptyState() {
  return { since: {} };
}

export function readState({ dir = getConfigDir() } = {}) {
  const statePath = getStatePath(dir);
  if (!fs.existsSync(statePath)) {
    return createEmptyState();
  }
  try {
    const raw = JSON.parse(fs.readFileSync(statePath, "utf8"));
    return {
      since: raw?.since && typeof raw.since === "object" && !Array.isArray(raw.since) ? raw.since : {},
    };
  } catch {
    return createEmptyState();
  }
}

export function writeState(state, { dir = getConfigDir() } = {}) {
  return writeJsonAtomic(getStatePath(dir), state, 0o600);
}

/** "emulator" means BUSY Bar Emulator on this computer; anything else is a host or URL. */
function hostOf(value) {
  const v = value.trim();
  return v.toLowerCase() === "emulator" ? EMULATOR_HOST : v;
}

export function resolveBarHost(explicitHost, { emulator = false } = {}) {
  if (emulator) return EMULATOR_HOST;
  if (typeof explicitHost === "string" && explicitHost.trim() !== "") {
    return hostOf(explicitHost);
  }
  const envHost = process.env.T3_MONITOR_BAR;
  if (typeof envHost === "string" && envHost.trim() !== "") {
    return hostOf(envHost);
  }
  return DEFAULT_BAR_HOST;
}

export function isEmulatorHost(host) {
  return /^(https?:\/\/)?(127\.0\.0\.1|localhost):8640\/?$/i.test(String(host ?? "").trim());
}

export function resolveBarKey(explicitKey) {
  if (typeof explicitKey === "string" && explicitKey !== "") {
    return explicitKey;
  }
  const envKey = process.env.T3_MONITOR_BAR_KEY;
  if (typeof envKey === "string" && envKey !== "") {
    return envKey;
  }
  return undefined;
}
