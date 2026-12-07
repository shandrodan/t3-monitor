import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import { readState, writeState } from "../lib/config.mjs";
import { buildFeed, changed, deriveInitials, sanitizeName, updateSince } from "../lib/feed.mjs";

describe("feed helpers", () => {
  const dirs = [];

  afterEach(() => {
    while (dirs.length > 0) {
      fs.rmSync(dirs.pop(), { recursive: true, force: true });
    }
  });

  it("cuts names to 40 chars and strips control bytes", () => {
    assert.equal(sanitizeName("Alexandr\n\tChristopher"), "Alexandr Christopher");
    assert.equal(sanitizeName("  Anna  "), "Anna");
    assert.equal(sanitizeName("1234567890".repeat(5)), "1234567890".repeat(4));
  });

  it("derives 1-2 uppercase ASCII initials when missing", () => {
    assert.equal(deriveInitials("Alice Chen"), "AC");
    assert.equal(deriveInitials("Anna"), "AN");
    assert.equal(deriveInitials("X"), "X");
    assert.equal(deriveInitials("Alice Chen", "zz"), "ZZ");
    assert.equal(deriveInitials("Аня"), "U");
    assert.equal(deriveInitials("Jean-Luc Picard"), "JL");
  });

  it("tracks since across restarts via state.json", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tp-since-"));
    dirs.push(dir);

    const r1 = updateSince(
      [
        { id: "u1", name: "Anna", state: "done" },
        { id: "u2", name: "Bob", state: "approval" },
      ],
      readState({ dir }).since,
      1000,
    );
    writeState({ since: r1.sinceMap }, { dir });

    assert.equal(r1.people[0].since, 1000);
    assert.equal(r1.people[1].since, 1000);

    // Simulated restart: read state.json from disk, Anna stays free, Bob changes to focus
    const reloaded = readState({ dir });
    const r2 = updateSince(
      [
        { id: "u1", name: "Anna", state: "done" },
        { id: "u2", name: "Bob", state: "working" },
      ],
      reloaded.since,
      1180,
    );

    assert.equal(r2.people[0].since, 1000);
    assert.equal(r2.people[1].since, 1180);
  });

  it("changed() ignores updated and detects any people or order changes", () => {
    const base = buildFeed({
      now: 1000,
      people: [
        { id: "u1", name: "Anna", initials: "AN", state: "done", since: 900 },
        { id: "u2", name: "Bob", initials: "BO", state: "approval", since: 950 },
      ],
    });

    const heartbeatOnly = buildFeed({
      now: 1060,
      people: [
        { id: "u1", name: "Anna", initials: "AN", state: "done", since: 900 },
        { id: "u2", name: "Bob", initials: "BO", state: "approval", since: 950 },
      ],
    });

    assert.equal(changed(base, heartbeatOnly), false);
    assert.equal(changed(null, base), true);

    const stateChanged = buildFeed({
      now: 1060,
      people: [
        { id: "u1", name: "Anna", initials: "AN", state: "working", since: 1060 },
        { id: "u2", name: "Bob", initials: "BO", state: "approval", since: 950 },
      ],
    });
    assert.equal(changed(base, stateChanged), true);

    const reordered = buildFeed({
      now: 1060,
      people: [
        { id: "u2", name: "Bob", initials: "BO", state: "approval", since: 950 },
        { id: "u1", name: "Anna", initials: "AN", state: "done", since: 900 },
      ],
    });
    assert.equal(changed(base, reordered), true);
  });
});
