import type { DisplayElements } from "@busy-app/busy-lib";

function apiBase(): string {
  const raw = typeof __BUSY_ADDR__ === "string" && __BUSY_ADDR__.trim() ? __BUSY_ADDR__.trim() : "localhost";
  const base = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
  return `${base.replace(/\/+$/, "")}/api`;
}

async function apiJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    ...(body !== undefined
      ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : {}) as T;
}

export type AudioPlayParams =
  | { application_name: string; path: string }
  | { application_name: string; stock_path: string };

/** Lightweight device client using direct fetch to minimize JerryScript heap usage. */
export const device = {
  AppsSettingsGet(params: { app_id: string }): Promise<{ version?: number; values?: Record<string, unknown> }> {
    return apiJson("GET", `/apps/settings?app_id=${encodeURIComponent(params.app_id)}`);
  },
  DisplayDraw(params: DisplayElements): Promise<unknown> {
    return apiJson("POST", "/display/draw", { priority: 50, ...params });
  },
  DisplayClear(params: { application_name?: string; element_ids?: string[] }): Promise<unknown> {
    return apiJson("DELETE", "/display/draw", params);
  },
  AudioPlay(params: AudioPlayParams): Promise<unknown> {
    return apiJson("POST", "/audio/play", params);
  },
  AudioStop(): Promise<unknown> {
    return apiJson("DELETE", "/audio/play");
  },
};
