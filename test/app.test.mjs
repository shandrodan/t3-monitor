import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createBar } from "../../../tools/mockbar/index.mjs";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FEED_PATH = "/ext/data/feed.json";
const BASE_UPDATED = 1732890000;
const SECTIONS = JSON.parse(fs.readFileSync(path.join(APP_DIR, "tools/sections.json"), "utf8"));
const STATES = ["approval", "question", "working", "waiting", "done", "failed"];

function makeTeamFeed(updated = BASE_UPDATED, people = defaultPeople(updated)) {
  return JSON.stringify({ v: 1, updated, people });
}

function defaultPeople(updated = BASE_UPDATED) {
  return [
    { id: "u1", name: "Anna", initials: "AN", state: "done", since: updated - 12 * 60 },
    { id: "u2", name: "Ben", initials: "BE", state: "approval", since: updated - 40 * 60 },
    { id: "u3", name: "Chloe", initials: "CH", state: "working", since: updated - 60 * 60 },
    { id: "u4", name: "Dev", initials: "DV", state: "done", since: updated - 3 * 60 },
    { id: "u5", name: "Eli", initials: "EL", state: "failed", since: updated - 120 * 60 },
    { id: "u6", name: "Fay", initials: "FA", state: "question", since: updated - 8 * 60 },
    { id: "u7", name: "Gus", initials: "GU", state: "waiting", since: updated - 25 * 60 },
    { id: "u8", name: "Hana", initials: "HA", state: "working", since: updated - 15 * 60 },
  ];
}

const iconX = (n, i) => Math.floor((74 - 9 * n) / 2) + 9 * i;
const el = (bar, display, id) => bar.elements(display).find((e) => e.id === id);
/** A thread's icon cell in the row (ids carry the section, so find it by prefix). */
const icon = (bar, id) => bar.elements("front").find((e) => e.id.startsWith(`ic_${id}_`));
const burst = (bar) => bar.elements("front").find((e) => e.id.startsWith("burst_"));

async function quit(bar) {
  await bar.press("back");
  await bar.flush();
}

test("every section the app can ask for is baked into the .anim files", () => {
  const icons = new Set(SECTIONS.icons);
  for (const s of STATES) {
    for (const name of [s, `${s}-dim`, `${s}-out`, ...Array.from({ length: 8 }, (_, k) => `${s}-in${k}`)]) {
      assert.ok(icons.has(name), `icons.anim lacks ${name}`);
    }
  }
  for (const s of ["done", "approval", "question"]) assert.ok(icons.has(`${s}-hit`));
  const bursts = new Set(SECTIONS.burst);
  for (let n = 1; n <= 8; n++) for (let i = 0; i < n; i++) assert.ok(bursts.has(`g${iconX(n, i) + 3}`), `burst for ${n}/${i}`);
  assert.deepEqual(SECTIONS.glow, ["wheel", "start"]);
  for (const f of ["icons", "burst", "glow"]) assert.ok(fs.existsSync(path.join(APP_DIR, `src/animations/${f}.anim`)));
});

test("no feed: grey -- and words; the feed arriving brings the row; Back quits cleanly", async () => {
  const bar = createBar({ appDir: APP_DIR });
  await bar.start();
  assert.equal(el(bar, "front", "f_nd_big")?.text, "--");
  assert.equal(el(bar, "front", "f_nd_big")?.color, "#888888FF");
  assert.equal(el(bar, "front", "f_nd_word")?.text, "No feed");
  assert.equal(el(bar, "back", "b_hdr")?.text, "NOT SET UP");
  assert.match(bar.elements("back").map((e) => e.text).join(" | "), /2\. Install the companion/);

  bar.storageFiles.set(FEED_PATH, makeTeamFeed());
  await bar.advance(10_000);
  assert.equal(el(bar, "front", "f_nd_big"), undefined);
  assert.equal(icon(bar, "u1")?.x, 0);
  assert.equal(el(bar, "back", "b_hdr")?.text, "T3 MONITOR");

  await quit(bar);
  assert.equal(bar.audio.some((a) => a.action === "stop"), false, "nothing played, so nothing to stop");
  assert.deepEqual(bar.alive(), { listeners: 0, timers: 0, pendingFetches: 0 });
});

test("the row arrives one icon after another, then rests on looping sections", async () => {
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed() } });
  await bar.start();

  const draws = bar.requests.filter((r) => r.method === "POST" && r.url.endsWith("/api/display/draw"));
  assert.equal(draws[0].body.elements.find((e) => e.id === "f_nd_word")?.text, "Loading");

  const people = defaultPeople();
  people.forEach((p, i) => {
    const c = icon(bar, p.id);
    assert.ok(c, `icon for ${p.id}`);
    assert.equal(c.type, "animation");
    assert.equal(c.path, "animations/icons.anim");
    assert.equal(c.x, iconX(8, i) - 1);
    assert.equal(c.y, 3);
    assert.equal(c.section, `${p.state}-in${i}`, "staggered entrance");
    assert.equal(c.loop, false);
  });

  await bar.advance(1000);
  people.forEach((p) => {
    assert.equal(icon(bar, p.id).section, p.state);
    assert.equal(icon(bar, p.id).loop, true);
  });

  assert.equal(el(bar, "back", "b_age")?.text, "0s ago");
  assert.equal(el(bar, "back", "b_div")?.fill_colors?.[0], "#111111FF");
  assert.equal(el(bar, "back", "b_r0_n")?.y, 12);
  assert.equal(el(bar, "back", "b_r7_n")?.y, 61);
  assert.equal(el(bar, "back", "b_r1_s")?.text, "Allow");
  assert.equal(el(bar, "back", "b_r1_t")?.text, "40m");
  assert.equal(el(bar, "back", "b_foot"), undefined, "no footer under 8 rows");
  await quit(bar);
});

test("3 threads are centred", async () => {
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed(BASE_UPDATED, defaultPeople().slice(0, 3)) } });
  await bar.start();
  assert.deepEqual(["u1", "u2", "u3"].map((id) => icon(bar, id).x + 1), [23, 32, 41]);
  assert.equal(el(bar, "back", "b_foot")?.text, "TURN: PICK A THREAD");
  await quit(bar);
});

test("the wheel picks a thread under the wheel glow; 1.2 s still lights Start; Start watches; OK never confirms", async () => {
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed() } });
  await bar.start();
  await bar.advance(1000);

  await bar.up();
  assert.equal(el(bar, "front", "f_name")?.text, "AN");
  assert.equal(el(bar, "front", "f_big")?.text, "12");
  assert.equal(el(bar, "front", "f_big")?.font, "extra_large");
  assert.equal(el(bar, "front", "f_unit")?.text, "min");
  assert.equal(el(bar, "front", "f_glow_wheel")?.section, "wheel");
  assert.equal(el(bar, "front", "f_spark")?.x, 56);
  assert.equal(el(bar, "front", "f_glow_start"), undefined);
  const pv = bar.elements("front").find((e) => e.id.startsWith("pv_u1_"));
  assert.equal(pv?.x, 0);
  assert.equal(pv?.y, 4);
  assert.equal(el(bar, "back", "b_hdr")?.text, "1 OF 8");
  assert.equal(el(bar, "back", "b_foot")?.text, "TURN: NEXT   BACK: ALL");

  await bar.up();
  assert.equal(el(bar, "front", "f_name")?.text, "BE");
  assert.equal(el(bar, "front", "f_spark")?.x, 58);
  assert.equal(el(bar, "back", "b_pv_state")?.text, "Needs approval for 40 min");

  await bar.advance(1199);
  assert.ok(el(bar, "front", "f_glow_wheel"));
  await bar.advance(1);
  assert.equal(el(bar, "front", "f_glow_wheel"), undefined);
  assert.equal(el(bar, "front", "f_glow_start")?.section, "start");
  assert.equal(el(bar, "back", "b_foot")?.text, "START: WATCH UNTIL DONE");

  await bar.press("ok");
  await bar.flush();
  assert.equal(el(bar, "back", "b_pv_watch")?.text, "Not watched");

  await bar.press("start");
  await bar.flush();
  assert.equal(el(bar, "front", "f_name"), undefined, "back to the row");
  const mark = el(bar, "front", "f_watch");
  assert.equal(mark?.x, iconX(8, 1) + 2);
  assert.equal(mark?.y, 1);
  await quit(bar);
});

test("Back leaves the thread view first, a second Back quits; 8 s idle returns to the row", async () => {
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed() } });
  await bar.start();
  await bar.up();
  await bar.press("back");
  await bar.flush();
  assert.equal(el(bar, "front", "f_name"), undefined);
  assert.equal(el(bar, "back", "b_hdr")?.text, "T3 MONITOR");

  await bar.up();
  await bar.advance(7999);
  assert.ok(el(bar, "front", "f_name"));
  await bar.advance(1);
  assert.equal(el(bar, "front", "f_name"), undefined);

  await quit(bar);
  assert.deepEqual(bar.alive(), { listeners: 0, timers: 0, pendingFetches: 0 });
});

test("a watched thread finishing: green wave from its icon, white-hot check, FINISHED, chime, watch cleared", async () => {
  const bar = createBar({ appDir: APP_DIR, localStorage: { "t3-monitor.watched.v1": "u2" }, storage: { [FEED_PATH]: makeTeamFeed() } });
  await bar.start();
  assert.equal(el(bar, "front", "f_watch")?.x, iconX(8, 1) + 2);

  const next = defaultPeople(BASE_UPDATED + 10).map((p) => (p.id === "u2" ? { ...p, state: "done", since: BASE_UPDATED + 10 } : p));
  bar.storageFiles.set(FEED_PATH, makeTeamFeed(BASE_UPDATED + 10, next));
  await bar.advance(10_000);

  const b = burst(bar);
  assert.equal(b?.path, "animations/burst.anim");
  assert.equal(b?.section, `g${iconX(8, 1) + 3}`);
  assert.ok(b.z_index < icon(bar, "u2").z_index, "the wave runs under the icons");
  assert.equal(icon(bar, "u2").section, "done-hit");
  assert.equal(el(bar, "back", "b_hdr")?.text, "FINISHED");
  assert.equal(el(bar, "back", "b_fl_name")?.text, "Ben");
  assert.ok(bar.audio.some((a) => a.action === "play" && a.path === "sounds/free.snd"));
  assert.equal(el(bar, "front", "f_watch"), undefined);

  await bar.advance(1300);
  assert.equal(burst(bar), undefined);
  assert.equal(icon(bar, "u2").section, "done");
  await bar.advance(700);
  assert.equal(el(bar, "back", "b_hdr")?.text, "T3 MONITOR");
  await quit(bar);
});

test("an unwatched thread finishing gets the wave but no chime", async () => {
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed() } });
  await bar.start();
  const next = defaultPeople(BASE_UPDATED + 10).map((p) => (p.id === "u3" ? { ...p, state: "done" } : p));
  bar.storageFiles.set(FEED_PATH, makeTeamFeed(BASE_UPDATED + 10, next));
  await bar.advance(10_000);
  assert.equal(burst(bar)?.section, `g${iconX(8, 2) + 3}`);
  assert.equal(bar.audio.some((a) => a.action === "play"), false);
  await quit(bar);
});

for (const [state, header] of [["approval", "APPROVAL"], ["question", "QUESTION"]]) {
  test(`a thread turning ${state} flares and chimes, with no wave`, async () => {
    const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed() } });
    await bar.start();
    await bar.up(); // in the thread view: the flare brings the row back
    const next = defaultPeople(BASE_UPDATED + 10).map((p) => (p.id === "u1" ? { ...p, state } : p));
    bar.storageFiles.set(FEED_PATH, makeTeamFeed(BASE_UPDATED + 10, next));
    await bar.advance(10_000);
    assert.equal(el(bar, "front", "f_name"), undefined);
    assert.equal(icon(bar, "u1").section, `${state}-hit`);
    assert.equal(burst(bar), undefined);
    assert.equal(el(bar, "back", "b_hdr")?.text, header);
    assert.ok(bar.audio.some((a) => a.action === "play" && a.path === "sounds/free.snd"));
    await bar.advance(500);
    assert.equal(icon(bar, "u1").section, state);
    await quit(bar);
  });
}

test("a thread that leaves fades out where it was (and stops being watched); one that arrives warms up", async () => {
  const bar = createBar({ appDir: APP_DIR, localStorage: { "t3-monitor.watched.v1": "u1" }, storage: { [FEED_PATH]: makeTeamFeed(BASE_UPDATED, defaultPeople().slice(0, 3)) } });
  await bar.start();
  await bar.advance(1000);
  assert.ok(el(bar, "front", "f_watch"));
  const next = [...defaultPeople(BASE_UPDATED + 10).slice(1, 3), { id: "u9", name: "New", initials: "NW", state: "working", since: BASE_UPDATED }];
  bar.storageFiles.set(FEED_PATH, makeTeamFeed(BASE_UPDATED + 10, next));
  await bar.advance(9000);
  const out = bar.elements("front").find((e) => e.id.startsWith("out_u1_"));
  assert.equal(out?.section, "done-out");
  assert.equal(out?.x, iconX(3, 0) - 1);
  assert.equal(icon(bar, "u9").section, "working-in0");
  assert.equal(el(bar, "front", "f_watch"), undefined);
  await bar.advance(150);
  assert.equal(bar.elements("front").find((e) => e.id.startsWith("out_")), undefined);
  await quit(bar);
});

test("stale: every icon dims; a new update brings them back", async () => {
  const bar = createBar({ appDir: APP_DIR, settings: { stale_minutes: 3 }, storage: { [FEED_PATH]: makeTeamFeed() } });
  await bar.start();
  await bar.advance(20_000);
  assert.equal(el(bar, "back", "b_age")?.text, "20s ago");
  assert.equal(icon(bar, "u1").section, "done");

  await bar.advance(161_000);
  assert.equal(el(bar, "back", "b_age")?.text, "stale 3m");
  defaultPeople().forEach((p) => assert.equal(icon(bar, p.id).section, `${p.state}-dim`));

  bar.storageFiles.set(FEED_PATH, makeTeamFeed(BASE_UPDATED + 200));
  await bar.advance(10_000);
  assert.equal(icon(bar, "u1").section, "done");
  await quit(bar);
});

test("bad JSON or a missing file keeps the last good feed; names, initials and states are cleaned", async () => {
  const messy = [
    { id: "p1", name: "VeryLongTeammateNameExceeding16", initials: "ab!", state: "mystery", since: BASE_UPDATED - 7200 },
    { id: "p2", name: "Maya", initials: "m", state: "done", since: BASE_UPDATED - 3 * 86400 },
  ];
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed(BASE_UPDATED, messy) } });
  await bar.start();
  assert.equal(el(bar, "back", "b_r0_s")?.text, "Fail");
  assert.match(el(bar, "back", "b_r0_n")?.text, /^VeryLong.*\.\.\.$/, "a long title ends with ...");
  assert.equal(el(bar, "back", "b_r0_t")?.text, "2h");
  assert.equal(el(bar, "back", "b_r1_t")?.text, "3d");
  await bar.up();
  assert.equal(el(bar, "front", "f_name")?.text, "AB");
  await bar.up();
  assert.equal(el(bar, "front", "f_name")?.text, "M");
  assert.equal(el(bar, "front", "f_big")?.text, "3");
  assert.equal(el(bar, "front", "f_unit")?.text, "d");
  await bar.advance(8000);

  bar.storageFiles.set(FEED_PATH, "{broken json");
  await bar.advance(10_000);
  assert.equal(el(bar, "back", "b_r1_n")?.text, "Maya");
  bar.storageFiles.delete(FEED_PATH);
  await bar.advance(10_000);
  assert.equal(el(bar, "back", "b_r1_n")?.text, "Maya");

  await quit(bar);
  assert.deepEqual(bar.alive(), { listeners: 0, timers: 0, pendingFetches: 0 });
});

test("sound off: the watched thread finishing shows the wave silently", async () => {
  const bar = createBar({
    appDir: APP_DIR,
    settings: { sound: false },
    localStorage: { "t3-monitor.watched.v1": "u2" },
    storage: { [FEED_PATH]: makeTeamFeed() },
  });
  await bar.start();
  const next = defaultPeople(BASE_UPDATED + 10).map((p) => (p.id === "u2" ? { ...p, state: "done" } : p));
  bar.storageFiles.set(FEED_PATH, makeTeamFeed(BASE_UPDATED + 10, next));
  await bar.advance(10_000);
  assert.ok(burst(bar));
  assert.equal(bar.audio.some((a) => a.action === "play"), false);
  await quit(bar);
});

test("an empty feed shows grey -- No threads", async () => {
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed(BASE_UPDATED, []) } });
  await bar.start();
  assert.equal(el(bar, "front", "f_nd_word")?.text, "No threads");
  assert.equal(el(bar, "back", "b_empty")?.text, "No open threads");
  await bar.up(); // nothing to pick
  assert.equal(el(bar, "front", "f_name"), undefined);
  await quit(bar);
  assert.deepEqual(bar.alive(), { listeners: 0, timers: 0, pendingFetches: 0 });
});

test("seconds read sec, minutes min (DESIGN.md: min, never m)", async () => {
  const one = [{ id: "u1", name: "Fresh", initials: "FR", state: "working", since: BASE_UPDATED - 42 }];
  const bar = createBar({ appDir: APP_DIR, storage: { [FEED_PATH]: makeTeamFeed(BASE_UPDATED, one) } });
  await bar.start();
  assert.equal(icon(bar, "u1").x + 1, 32);
  await bar.up();
  assert.equal(el(bar, "front", "f_big")?.text, "42");
  assert.equal(el(bar, "front", "f_unit")?.text, "sec");
  await quit(bar);
});
