import type { SettingsValues } from "./settings";
import type { AppSettings, MemberState, TeamFeed, TeamMember } from "./types";

export const MAX_PEOPLE = 8;
/** Titles arrive up to 40 characters; screens cut them to their width with "..." (truncateWidth). */
export const MAX_NAME_LEN = 40;

/** Each state's colour, as baked into src/animations/icons.anim (tools/build-anims.mjs RAMPS). */
export const STATE_COLORS = {
  approval: "#FFB000",
  question: "#615FFF",
  working: "#00A6F4",
  waiting: "#888888",
  done: "#3DDC84",
  failed: "#E5484D",
} as const;

export function parseSettings(raw: SettingsValues | null): AppSettings {
  const v = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};

  const rawStale = typeof v.stale_minutes === "number"
    ? v.stale_minutes
    : typeof v.stale_minutes === "string"
      ? Number(v.stale_minutes)
      : NaN;
  const staleMinutes = Number.isFinite(rawStale)
    ? Math.max(1, Math.min(30, Math.round(rawStale)))
    : 3;

  return {
    sound: v.sound !== false,
    staleMinutes,
  };
}

/** Converts text to single-line printable ASCII for BUSY Bar bitmap fonts. */
export function toAscii(raw: unknown): string {
  const s = typeof raw === "string" ? raw : raw == null ? "" : String(raw);
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code === 10 || code === 13 || code === 9) {
      out += " ";
    } else if (code >= 32 && code <= 126) {
      out += s[i];
    } else {
      out += "?";
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

function asciiLettersUpper(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c >= 65 && c <= 90) {
      out += raw[i];
    } else if (c >= 97 && c <= 122) {
      out += raw[i].toUpperCase();
    }
    if (out.length >= 2) break;
  }
  return out;
}

export function normalizeInitials(raw: unknown, fallbackName: string): string {
  if (typeof raw === "string") {
    const fromRaw = asciiLettersUpper(raw);
    if (fromRaw.length >= 1) return fromRaw;
  }
  const fromName = asciiLettersUpper(fallbackName);
  if (fromName.length >= 1) return fromName;
  return "?";
}

function normalizeState(raw: unknown): MemberState {
  if (raw === "approval" || raw === "question" || raw === "working" || raw === "waiting" || raw === "done" || raw === "failed") {
    return raw;
  }
  return "failed";
}

export function parseFeed(rawText: string): TeamFeed | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return null;
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1) return null;
  if (typeof obj.updated !== "number" || !Number.isFinite(obj.updated) || obj.updated < 0) {
    return null;
  }
  if (!Array.isArray(obj.people)) return null;

  const people: TeamMember[] = [];
  const count = Math.min(obj.people.length, MAX_PEOPLE);
  for (let i = 0; i < count; i++) {
    const entry = obj.people[i];
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      return null;
    }
    const p = entry as Record<string, unknown>;
    if (typeof p.id !== "string" || p.id.trim().length === 0) {
      return null;
    }
    if (typeof p.name !== "string") {
      return null;
    }
    const cleanName = toAscii(p.name).slice(0, MAX_NAME_LEN).trim();
    const name = cleanName.length > 0 ? cleanName : toAscii(p.id).slice(0, MAX_NAME_LEN) || "?";
    const initials = normalizeInitials(p.initials, name);
    const state = normalizeState(p.state);
    const since = typeof p.since === "number" && Number.isFinite(p.since) && p.since >= 0
      ? p.since
      : obj.updated;

    people.push({
      id: p.id,
      name,
      initials,
      state,
      since,
    });
  }

  return {
    v: 1,
    updated: obj.updated,
    people,
  };
}

export interface FeedTiming {
  isStale: boolean;
  updateAgeSec: number;
  effectiveNowSec: number;
}

export function computeTiming(
  feed: TeamFeed,
  updatedFirstReadAtMs: number,
  nowMs: number,
  staleMinutes: number,
): FeedTiming {
  const elapsedMs = Math.max(0, nowMs - updatedFirstReadAtMs);
  const updateAgeSec = Math.floor(elapsedMs / 1000);
  const isStale = elapsedMs > staleMinutes * 60_000;
  return {
    isStale,
    updateAgeSec,
    effectiveNowSec: feed.updated + updateAgeSec,
  };
}

export function formatShortDuration(seconds: number): string {
  const sec = Math.max(0, Math.floor(seconds));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

export function formatLongDuration(seconds: number): string {
  const sec = Math.max(0, Math.floor(seconds));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  return `${Math.floor(hr / 24)}d`;
}

export function formatHeaderAge(ageSec: number, isStale: boolean): string {
  const sec = Math.max(0, Math.floor(ageSec));
  if (isStale) {
    if (sec < 3600) return `stale ${Math.floor(sec / 60)}m`;
    if (sec < 86400) return `stale ${Math.floor(sec / 3600)}h`;
    return `stale ${Math.floor(sec / 86400)}d`;
  }
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}
