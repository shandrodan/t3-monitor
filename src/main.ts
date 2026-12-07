import { registerFontMaps } from "@busy-app/busy-lib";
import { extra_large, large, normal, small } from "@busy-app/busy-lib/fonts";
import { device } from "@shared/device";
import { computeTiming, parseFeed, parseSettings } from "@shared/feed";
import {
  BURST_MS,
  FLASH_MS,
  HIT_MS,
  MAX_STAGGER,
  OUT_MS,
  SETTLE_MS,
  THREAD_IDLE_MS,
  iconX,
  inLength,
  type Burst,
  type IconPlay,
  type Leaving,
} from "@shared/motion";
import { buildElements, burstFor } from "@shared/screens";
import { loadValues } from "@shared/settings";
import type { AppSettings, MemberState, OneShot, TeamFeed, ThreadStep, ViewPhase } from "@shared/types";
import manifest from "./appmeta/manifest.json";

registerFontMaps(small);
registerFontMaps(large);
registerFontMaps(normal);
registerFontMaps(extra_large);

const APP = manifest.id;
const FEED_URL = "http://localhost/api/storage/read?path=/ext/data/feed.json";
const POLL_INTERVAL_MS = 10_000;
const WATCHED_STORAGE_KEY = "t3-monitor.watched.v1";

function errMsg(err: unknown): string {
  if (err && typeof err === "object" && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (msg !== undefined && msg !== null) return String(msg);
  }
  return String(err);
}

const report = (err: unknown): void => {
  console.error(`${APP}: ${errMsg(err)}`);
};

function readStoredWatched(): { id: string | null; raw: string } {
  try {
    const val = localStorage.getItem(WATCHED_STORAGE_KEY);
    if (typeof val === "string" && val.length > 0) return { id: val, raw: val };
  } catch (err) {
    report(err);
  }
  return { id: null, raw: "" };
}

type Timer = ReturnType<typeof setTimeout> | null;

function main(): void {
  let stopped = false;
  let settings: AppSettings = parseSettings(null);
  let loading = true;
  let feed: TeamFeed | null = null;
  let updatedFirstReadAtMs: number | null = null;
  let lastRawText: string | null = null;

  const initialWatch = readStoredWatched();
  let watchedId: string | null = initialWatch.id;
  let lastSavedWatched = initialWatch.raw;

  let view: ViewPhase = "row";
  let step: ThreadStep = "choose";
  let selectedId: string | null = null;

  // Motion: what is playing now, each with the time it ends. One timer wakes at the next end.
  const plays = new Map<string, IconPlay>();
  let leaving: Leaving[] = [];
  let burst: Burst | null = null;
  let flash: (OneShot & { until: number }) | null = null;
  let seq = 0;
  // The chime is 0.4 s: stop it on quit only while it can still be playing (the bar refuses a stop with nothing playing).
  let chimeUntil = 0;
  const CHIME_MS = 400;

  let pollTimer: Timer = null;
  let motionTimer: Timer = null;
  let settleTimer: Timer = null;
  let idleTimer: Timer = null;
  let staleTimer: Timer = null;

  const committed = new Map<string, string>();
  let drawing = false;
  let drawPending = false;
  // When the row changes length every icon moves: clear the old ones first, or both show for a frame.
  let clearFirst = false;

  function stop(t: Timer): null {
    if (t !== null) clearTimeout(t);
    return null;
  }

  function saveWatchedIfChanged(nextId: string | null): void {
    const nextRaw = nextId ?? "";
    if (nextRaw === lastSavedWatched) return;
    try {
      localStorage.setItem(WATCHED_STORAGE_KEY, nextRaw);
      lastSavedWatched = nextRaw;
    } catch (err) {
      report(err);
    }
  }

  function scheduleStaleTimer(): void {
    staleTimer = stop(staleTimer);
    if (stopped || feed === null || updatedFirstReadAtMs === null) return;
    const now = Date.now();
    if (computeTiming(feed, updatedFirstReadAtMs, now, settings.staleMinutes).isStale) return;
    const waitMs = Math.max(10, settings.staleMinutes * 60_000 + 1 - Math.max(0, now - updatedFirstReadAtMs));
    staleTimer = setTimeout(() => {
      staleTimer = null;
      if (!stopped) scheduleDraw();
    }, waitMs);
  }

  /** Ends every play whose time is up, redraws, and sleeps until the next one ends. */
  function motionTick(): void {
    motionTimer = stop(motionTimer);
    if (stopped) return;
    const now = Date.now();
    let changed = false;
    for (const [id, p] of plays) {
      if (p.until <= now) {
        plays.delete(id);
        changed = true;
      }
    }
    const keep = leaving.filter((l) => l.until > now);
    if (keep.length !== leaving.length) {
      leaving = keep;
      changed = true;
    }
    if (burst !== null && burst.until <= now) {
      burst = null;
      changed = true;
    }
    if (flash !== null && flash.until <= now) {
      flash = null;
      changed = true;
    }
    if (changed) scheduleDraw();

    let next = Infinity;
    for (const p of plays.values()) next = Math.min(next, p.until);
    for (const l of leaving) next = Math.min(next, l.until);
    if (burst) next = Math.min(next, burst.until);
    if (flash) next = Math.min(next, flash.until);
    if (next !== Infinity) motionTimer = setTimeout(motionTick, Math.max(10, next - now));
  }

  function backToRow(): void {
    settleTimer = stop(settleTimer);
    idleTimer = stop(idleTimer);
    selectedId = null;
    view = "row";
    step = "choose";
  }

  /** A wheel turn: show that thread, light the wheel, and after 1.2 s still, light Start. */
  function chooseThread(id: string): void {
    selectedId = id;
    view = "thread";
    step = "choose";
    settleTimer = stop(settleTimer);
    idleTimer = stop(idleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (stopped || view !== "thread") return;
      step = "confirm";
      scheduleDraw();
    }, SETTLE_MS);
    idleTimer = setTimeout(() => {
      idleTimer = null;
      if (stopped) return;
      backToRow();
      scheduleDraw();
    }, THREAD_IDLE_MS);
    scheduleDraw();
  }

  function scheduleDraw(): void {
    if (stopped) return;
    drawPending = true;
    if (!drawing) void flushDraw().catch(report);
  }

  async function flushDraw(): Promise<void> {
    drawing = true;
    try {
      while (drawPending && !stopped) {
        drawPending = false;
        const elements = buildElements({
          loading,
          feed,
          updatedFirstReadAtMs,
          nowMs: Date.now(),
          settings,
          view,
          step,
          selectedId,
          watchedId,
          flash,
          plays,
          leaving,
          burst,
        });

        const targetMap = new Map<string, string>();
        for (const el of elements) targetMap.set(el.id, JSON.stringify(el));
        const removedIds = [...committed.keys()].filter((id) => !targetMap.has(id));
        const changedElements = elements.filter((el) => committed.get(el.id) !== targetMap.get(el.id));

        // Draw first, then clear: an icon that swaps its animation never leaves a dark frame between.
        if (clearFirst && removedIds.length > 0) {
          clearFirst = false;
          try {
            await device.DisplayClear({ application_name: APP, element_ids: removedIds });
            for (const id of removedIds) committed.delete(id);
          } catch (err) {
            report(err);
          }
          removedIds.length = 0;
        }
        if (changedElements.length > 0) {
          try {
            await device.DisplayDraw({ application_name: APP, priority: 50, elements: changedElements });
            for (const el of changedElements) {
              const serialized = targetMap.get(el.id);
              if (serialized !== undefined) committed.set(el.id, serialized);
            }
          } catch (err) {
            report(err);
          }
        }
        if (stopped) break;
        if (removedIds.length > 0) {
          try {
            await device.DisplayClear({ application_name: APP, element_ids: removedIds });
            for (const id of removedIds) committed.delete(id);
          } catch (err) {
            report(err);
          }
        }
      }
    } finally {
      drawing = false;
    }
  }

  function play(id: string, p: { kind: "in"; k: number; until: number } | { kind: "hit"; until: number }): void {
    plays.set(id, { ...p, seq: ++seq });
  }

  function applyFeed(nextFeed: TeamFeed, nowMs: number): void {
    const prevFeed = feed;
    if (prevFeed === null || nextFeed.updated !== prevFeed.updated) updatedFirstReadAtMs = nowMs;

    const next = nextFeed.people;
    let newFlash = null as OneShot | null;
    let chime = false;

    if (prevFeed === null) {
      // The row arrives: each icon warms up 70 ms after the one before it.
      next.forEach((p, i) => play(p.id, { kind: "in", k: i, until: nowMs + inLength(i) }));
    } else {
      const before = new Map<string, { state: MemberState; x: number }>();
      prevFeed.people.forEach((p, i) => before.set(p.id, { state: p.state, x: iconX(prevFeed.people.length, i) }));

      let arrivals = 0;
      next.forEach((p, i) => {
        const was = before.get(p.id);
        if (was === undefined) {
          const k = Math.min(arrivals++, MAX_STAGGER);
          play(p.id, { kind: "in", k, until: nowMs + inLength(k) });
        } else if (was.state !== p.state) {
          if (p.state === "done") {
            play(p.id, { kind: "hit", until: nowMs + HIT_MS });
            if (burst === null || burst.until <= nowMs) burst = { cx: burstFor(next.length, i), seq: ++seq, until: nowMs + BURST_MS };
            if (newFlash === null || newFlash.kind === "done") newFlash = { kind: "done", initials: p.initials, name: p.name };
            if (p.id === watchedId) {
              chime = true;
              watchedId = null;
              saveWatchedIfChanged(null);
            }
          } else if (p.state === "approval" || p.state === "question") {
            play(p.id, { kind: "hit", until: nowMs + HIT_MS });
            if (newFlash === null || newFlash.kind === "done") newFlash = { kind: p.state, initials: p.initials, name: p.name };
            chime = true;
          } else {
            play(p.id, { kind: "in", k: 0, until: nowMs + inLength(0) });
          }
        }
      });

      const nextIds = new Set(next.map((p) => p.id));
      for (const [id, was] of before) {
        if (!nextIds.has(id)) {
          plays.delete(id);
          // Settled or archived: nothing left to watch.
          if (id === watchedId) {
            watchedId = null;
            saveWatchedIfChanged(null);
          }
          leaving.push({ id, state: was.state, x: was.x, seq: ++seq, until: nowMs + OUT_MS });
        }
      }
    }

    if (prevFeed !== null && prevFeed.people.length !== next.length) clearFirst = true;
    feed = nextFeed;
    loading = false;

    if (selectedId !== null && !next.some((p) => p.id === selectedId)) backToRow();

    if (newFlash !== null) {
      flash = { ...newFlash, until: nowMs + FLASH_MS };
      // Show the row, where the wave and the thread are.
      backToRow();
      if (chime && settings.sound) {
        chimeUntil = Date.now() + CHIME_MS;
        void device.AudioPlay({ application_name: APP, path: "sounds/free.snd" }).catch(report);
      }
    }

    scheduleStaleTimer();
    scheduleDraw();
    motionTick();
  }

  function scheduleNextPoll(): void {
    if (stopped || pollTimer !== null) return;
    pollTimer = setTimeout(() => {
      pollTimer = null;
      void pollFeed().catch(report);
    }, POLL_INTERVAL_MS);
  }

  async function pollFeed(): Promise<void> {
    if (stopped) return;
    try {
      const res = await fetch(FEED_URL);
      if (stopped) return;
      if (res.status === 200) {
        const text = await res.text();
        if (stopped) return;
        if (text !== lastRawText) {
          lastRawText = text;
          const parsed = parseFeed(text);
          if (parsed !== null) {
            applyFeed(parsed, Date.now());
            scheduleNextPoll();
            return;
          }
        }
      }
    } catch (err) {
      if (stopped) return;
      report(err);
    }
    if (loading) loading = false;
    scheduleDraw();
    scheduleNextPoll();
  }

  function quit(): void {
    stopped = true;
    pollTimer = stop(pollTimer);
    motionTimer = stop(motionTimer);
    settleTimer = stop(settleTimer);
    idleTimer = stop(idleTimer);
    staleTimer = stop(staleTimer);
    if (Date.now() < chimeUntil) void device.AudioStop().catch(() => {});
    setTimeout(unbind, 0);
  }

  const unbind = listen("input", (event) => {
    if (stopped) return;

    // Back cancels the thread view; a second Back quits (DESIGN.md rule 3).
    if (event.key === "back" && event.action === "short") {
      if (view === "thread") {
        backToRow();
        scheduleDraw();
        return;
      }
      quit();
      return;
    }

    if (loading || feed === null || feed.people.length === 0) return;
    const people = feed.people;

    // The wheel only turns: it picks a thread, it never confirms.
    if (event.key === "encoder") {
      const cur = selectedId !== null ? people.findIndex((p) => p.id === selectedId) : -1;
      const nextIdx = cur < 0 ? 0 : Math.max(0, Math.min(people.length - 1, cur + event.delta));
      chooseThread(people[nextIdx].id);
      return;
    }

    // Start confirms: watch this thread until it is done, or stop watching it.
    if (event.key === "start" && event.action === "short" && view === "thread" && selectedId !== null) {
      const target = people.find((p) => p.id === selectedId);
      if (!target) return;
      watchedId = watchedId === target.id ? null : target.id;
      saveWatchedIfChanged(watchedId);
      backToRow();
      scheduleDraw();
    }
  });

  async function init(): Promise<void> {
    scheduleDraw();
    const raw = await loadValues();
    if (stopped) return;
    settings = parseSettings(raw);
    void pollFeed().catch(report);
  }

  void init().catch(report);
}

main();
