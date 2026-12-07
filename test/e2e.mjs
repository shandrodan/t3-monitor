// End to end: the real companion round (fake provider) pushes over real HTTP to a stand-in for the
// bar's /api/storage/write; the built app (in mockbar) reads it from its storage and draws the row.
// Run: node test/e2e.mjs   (after busy-cli build --emit dir)
import http from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createBar } from "../../../tools/mockbar/index.mjs";
import { fetchRound } from "../companion/lib/runner.mjs";
import { pushFeed, FEED_PATH } from "../companion/lib/bar.mjs";

const appDir = new URL("..", import.meta.url).pathname;
const bar = createBar({ appDir });
await bar.start();

// The bar's HTTP API: a write under the app's apps_data folder is what the app sees under /ext/data.
const APP_DIR = "/ext/apps_data/js_apps/io.github.shandrodan.t3-monitor/";
const writes = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://bar");
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const path = u.searchParams.get("path");
    if (req.method !== "POST" || u.pathname !== "/api/storage/write" || !path?.startsWith(APP_DIR)) { res.writeHead(404).end(); return; }
    const text = Buffer.concat(chunks).toString("utf8");
    writes.push({ path, text });
    bar.storageFiles.set("/ext/data/" + path.slice(APP_DIR.length), text);
    res.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const host = `127.0.0.1:${server.address().port}`;

const dir = mkdtempSync(join(tmpdir(), "tp-e2e-"));
const config = { provider: "fake", bar: { host }, intervalSeconds: 30, heartbeatSeconds: 60, people: [] };
const blocks = () => bar.elements("front").filter((e) => e.type === "animation" && e.id.startsWith("ic_"));

// Before any push: not set up (grey --).
await bar.advance(11000);
const round = await fetchRound({ config, dir, nowSec: 1_764_500_000 });
await pushFeed(host, round.feed);
assert.equal(writes.at(-1).path, FEED_PATH);
assert.ok(writes.at(-1).text.length < 1024, "feed under 1 KB");
await bar.advance(11000);
const names = bar.elements("back").filter((e) => e.type === "text").map((e) => e.text);
console.log("feed people:", round.feed.people.map((p) => `${p.name}:${p.state}`).join(", "));
for (const p of round.feed.people) assert.ok(names.some((t) => t.startsWith(p.name.slice(0, 4))), `back lists ${p.name}`);
assert.ok(blocks().length > 0, "front shows blocks");
await bar.screenshot("front", join(dir, "front.png"), { scale: 8 });
server.close();
console.log("e2e OK:", writes.length, "write(s),", writes.at(-1).text.length, "bytes");
process.exit(0);
