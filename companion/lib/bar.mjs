import { APP_ID, DEFAULT_BAR_HOST, isEmulatorHost } from "./config.mjs";

export const FEED_PATH = `/ext/apps_data/js_apps/${APP_ID}/feed.json`;
export const DEFAULT_PUSH_TIMEOUT_MS = 5000;

function normalizeBarBase(host) {
  const raw = typeof host === "string" && host.trim() !== "" ? host.trim() : DEFAULT_BAR_HOST;
  const trimmed = raw.replace(/\/+$/, "");
  if (/^https?:\/\//i.test(trimmed)) {
    const url = new URL(trimmed);
    return { baseUrl: trimmed, displayHost: url.host };
  }
  return { baseUrl: `http://${trimmed}`, displayHost: trimmed };
}

function scrubSecret(text, key) {
  if (!key || typeof text !== "string") return text;
  return text.split(key).join("[redacted]");
}

/**
 * Push the T3 Monitor feed JSON to the BUSY Bar storage endpoint.
 * Never includes the HTTP API key in thrown error messages.
 */
export async function pushFeed(
  host,
  feedOrJson,
  { key, timeoutMs = DEFAULT_PUSH_TIMEOUT_MS, fetchImpl = fetch } = {},
) {
  const { baseUrl, displayHost } = normalizeBarBase(host);
  const url = `${baseUrl}/api/storage/write?path=${FEED_PATH}`;
  const body = typeof feedOrJson === "string" ? feedOrJson : JSON.stringify(feedOrJson);

  const headers = {
    "Content-Type": "application/octet-stream",
  };
  if (typeof key === "string" && key.length > 0) {
    headers["X-API-Token"] = key;
  }

  let res;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    if (isEmulatorHost(displayHost)) {
      throw new Error(`BUSY Bar Emulator not reachable at ${displayHost}: is the emulator open?`);
    }
    throw new Error(`BUSY Bar not reachable at ${displayHost}: is it on USB?`);
  }

  if (res.status === 401 || res.status === 403) {
    throw new Error(`BUSY Bar refused the write (${res.status}): set T3_MONITOR_BAR_KEY for Wi-Fi`);
  }

  if (res.status === 404) {
    throw new Error(
      "Firmware too old: T3 Monitor needs BUSY Bar firmware 1.4.1 or newer (404 on /api/storage)",
    );
  }

  if (!res.ok) {
    const detail = scrubSecret((await res.text().catch(() => "")).trim(), key).slice(0, 120);
    throw new Error(
      `BUSY Bar write failed (HTTP ${res.status})${detail ? `: ${detail}` : ""}`,
    );
  }
}
