import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { runLoop } from "../lib/runner.mjs";

describe("run loop with fake provider and fake bar", () => {
  const servers = [];
  const dirs = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      await new Promise((resolve) => s.close(resolve));
    }
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop(), { recursive: true, force: true });
    }
  });

  it("pushes on initial change, skips unchanged within heartbeat, pushes on heartbeat and on state change", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-loop-"));
    dirs.push(dir);

    const receivedFeeds = [];
    const barServer = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        receivedFeeds.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      });
    });

    await new Promise((resolve) => barServer.listen(0, "127.0.0.1", resolve));
    servers.push(barServer);
    const barHost = `127.0.0.1:${barServer.address().port}`;

    // Deterministic fake clock:
    // round 0: t=0s (push: changed)
    // round 1: t=10s (same 20s fake bucket, < 60s heartbeat -> skip!)
    // round 2: t=65s (different 20s fake bucket -> push: changed, or if same -> heartbeat)
    // round 3: t=70s (same 20s bucket as 65s, < 60s since 65s -> skip!)
    // round 4: t=135s -> abort after push!
    // Let's also test explicit heartbeat with same bucket:
    // t=0s (bucket 0 -> initial push), t=15s (bucket 0 -> skipped), t=19s (Wait: to hit heartbeat in same 20s bucket, use heartbeatMs=10_000!)
    const timesMs = [0, 5_000, 11_000, 21_000];
    let idx = 0;
    const controller = new AbortController();
    const pushReasons = [];

    await runLoop({
      config: {
        provider: "fake",
        bar: { host: barHost },
        intervalSeconds: 30,
        heartbeatSeconds: 10,
        people: [],
      },
      dir,
      barHost,
      intervalMs: 10,
      heartbeatMs: 10_000,
      nowMs: () => timesMs[Math.min(idx, timesMs.length - 1)],
      sleep: async () => {
        idx += 1;
        if (idx >= timesMs.length) {
          controller.abort();
        }
      },
      onPush: (_feed, { reason }) => {
        pushReasons.push(reason);
      },
      signal: controller.signal,
    });

    // t=0s: changed (initial)
    // t=5s: same bucket 0, elapsed 5s < 10s -> skipped
    // t=11s: same bucket 0, elapsed 11s >= 10s -> heartbeat
    // t=21s: bucket 1 (1 person changed) -> changed
    assert.deepEqual(pushReasons, ["changed", "heartbeat", "changed"]);
    assert.equal(receivedFeeds.length, 3);
    assert.equal(receivedFeeds[0].people.length, 6);

    // Exactly one person changed between t=11s and t=21s
    const diffs = receivedFeeds[2].people.filter(
      (p, i) => p.state !== receivedFeeds[1].people[i].state,
    );
    assert.equal(diffs.length, 1);
  });

  it("dedupes repeated errors and backs off until recovery", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-err-"));
    dirs.push(dir);

    let failCount = 2;
    const barServer = http.createServer((_req, res) => {
      if (failCount > 0) {
        failCount -= 1;
        res.writeHead(403);
        res.end();
        return;
      }
      res.writeHead(200);
      res.end();
    });

    await new Promise((resolve) => barServer.listen(0, "127.0.0.1", resolve));
    servers.push(barServer);
    const barHost = `127.0.0.1:${barServer.address().port}`;

    const errors = [];
    const sleepMs = [];
    let recovered = false;
    const controller = new AbortController();

    await runLoop({
      config: {
        provider: "fake",
        bar: { host: barHost },
        intervalSeconds: 30,
        heartbeatSeconds: 60,
        people: [],
      },
      dir,
      barHost,
      intervalMs: 25,
      heartbeatMs: 60_000,
      maxBackoffMs: 200,
      sleep: async (ms) => {
        sleepMs.push(ms);
        if (recovered) {
          controller.abort();
        }
      },
      onError: (_err, msg) => errors.push(msg),
      onRecover: () => {
        recovered = true;
      },
      signal: controller.signal,
    });

    // Two identical 403 errors should only emit 1 deduplicated error line
    assert.equal(errors.length, 1);
    assert.match(errors[0], /403/);
    assert.equal(recovered, true);
    assert.deepEqual(sleepMs, [25, 50, 25]);
  });
});
