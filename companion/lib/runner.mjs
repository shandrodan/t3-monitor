import { pushFeed } from "./bar.mjs";
import { createEmptyState, getConfigDir, readState, writeState } from "./config.mjs";
import { fetchFakePresence } from "./fake.mjs";
import { buildFeed, changed, updateSince } from "./feed.mjs";
import { fetchT3Threads } from "./t3.mjs";

export function defaultSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const e = new Error("Aborted");
      e.name = "AbortError";
      reject(e);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      const e = new Error("Aborted");
      e.name = "AbortError";
      reject(e);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function fetchRound({
  config,
  state,
  dir = getConfigDir(),
  t3Exec,
  nowSec = Math.floor(Date.now() / 1000),
} = {}) {
  const currentState = state ?? readState({ dir });
  const nextState = { since: { ...currentState.since } };
  let fetched;

  if (config.provider === "fake") {
    fetched = fetchFakePresence({ people: config.people, now: nowSec });
  } else {
    fetched = await fetchT3Threads(t3Exec ? { exec: t3Exec } : {});
  }

  const { people: peopleWithSince, sinceMap } = updateSince(
    fetched.people,
    nextState.since,
    nowSec,
  );
  nextState.since = sinceMap;
  writeState(nextState, { dir });

  const feed = buildFeed({ people: peopleWithSince, now: nowSec });
  return { feed, state: nextState };
}

export async function runLoop({
  config,
  dir = getConfigDir(),
  barHost,
  barKey,
  intervalMs = (config.intervalSeconds ?? 5) * 1000,
  heartbeatMs = (config.heartbeatSeconds ?? 60) * 1000,
  maxBackoffMs = 300_000,
  t3Exec,
  fetchImpl = fetch,
  sleep = defaultSleep,
  nowMs = () => Date.now(),
  onPush,
  onError,
  onRecover,
  signal,
} = {}) {
  let state = dir ? readState({ dir }) : createEmptyState();
  let lastPushedFeed = null;
  let lastPushAt = null;
  let consecutiveErrors = 0;
  let lastErrorMessage = null;

  while (!signal?.aborted) {
    let waitMs = intervalMs;

    try {
      const currentMs = nowMs();
      const nowSec = Math.floor(currentMs / 1000);
      const round = await fetchRound({
        config,
        state,
        dir,
        t3Exec,
        nowSec,
      });
      state = round.state;

      const isChanged = changed(lastPushedFeed, round.feed);
      const heartbeatDue = lastPushAt === null || currentMs - lastPushAt >= heartbeatMs;

      if (isChanged || heartbeatDue) {
        await pushFeed(barHost, round.feed, { key: barKey, fetchImpl });
        lastPushedFeed = round.feed;
        lastPushAt = currentMs;
        onPush?.(round.feed, { reason: isChanged ? "changed" : "heartbeat" });
      }

      if (consecutiveErrors > 0) {
        consecutiveErrors = 0;
        lastErrorMessage = null;
        onRecover?.();
      }
    } catch (err) {
      if (err?.name === "AbortError" && signal?.aborted) {
        break;
      }
      consecutiveErrors += 1;
      const msg = err?.message || String(err);
      if (msg !== lastErrorMessage) {
        lastErrorMessage = msg;
        onError?.(err, msg);
      }

      const expBackoff = Math.min(
        maxBackoffMs,
        intervalMs * Math.pow(2, Math.min(consecutiveErrors - 1, 4)),
      );
      const retryMs =
        typeof err?.retryAfterSeconds === "number" && err.retryAfterSeconds > 0
          ? err.retryAfterSeconds * 1000
          : 0;
      waitMs = Math.max(expBackoff, retryMs);
    }

    if (signal?.aborted) break;

    try {
      await sleep(waitMs, signal);
    } catch (err) {
      if (err?.name === "AbortError" && signal?.aborted) {
        break;
      }
      throw err;
    }
  }
}
