// The setup path: --emulator, plain errors, doctor and the launchd job. No T3 Code, bar or launchd needed.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { EMULATOR_HOST, isEmulatorHost, resolveBarHost } from "../lib/config.mjs";
import { pushFeed } from "../lib/bar.mjs";
import { formatDoctor, runDoctor } from "../lib/doctor.mjs";
import { LABEL, buildPlist, copyCompanion, installDir } from "../lib/service.mjs";
import { explainExecError, fetchT3Threads } from "../lib/t3.mjs";

const BIN = fileURLToPath(new URL("../bin/t3-monitor.mjs", import.meta.url));

describe("where to push", () => {
  it("--emulator, and 'emulator' as an address, mean 127.0.0.1:8640", () => {
    assert.equal(resolveBarHost(undefined, { emulator: true }), EMULATOR_HOST);
    assert.equal(resolveBarHost("emulator"), "127.0.0.1:8640");
    assert.equal(resolveBarHost(" Emulator "), "127.0.0.1:8640");
    assert.equal(resolveBarHost("192.168.1.7"), "192.168.1.7");
  });

  it("knows an emulator address when it sees one", () => {
    for (const h of ["127.0.0.1:8640", "localhost:8640", "http://127.0.0.1:8640/"]) assert.ok(isEmulatorHost(h), h);
    for (const h of ["10.0.4.20", "127.0.0.1:9000"]) assert.equal(isEmulatorHost(h), false, h);
  });

  it("an emulator that isn't open says so", async () => {
    const refuse = async () => {
      throw new TypeError("fetch failed");
    };
    await assert.rejects(pushFeed(EMULATOR_HOST, {}, { fetchImpl: refuse }), /BUSY Bar Emulator not reachable at 127\.0\.0\.1:8640: is the emulator open\?/);
    await assert.rejects(pushFeed("10.0.4.20", {}, { fetchImpl: refuse }), /is it on USB\?/);
  });
});

describe("plain errors from T3 Code's tools", () => {
  const ctx = { t3Bin: "/x/t3", dbPath: "/x/statev2.sqlite" };
  const enoent = Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });

  it("sqlite3 missing, database missing, t3 missing, too slow", () => {
    assert.match(explainExecError(enoent, { ...ctx, file: "sqlite3" }).message, /^sqlite3 not found/);
    const noDb = Object.assign(new Error("exit 1"), { code: 1, stderr: "Error: unable to open database file" });
    assert.match(explainExecError(noDb, { ...ctx, file: "sqlite3" }).message, /database isn't readable at \/x\/statev2\.sqlite: open T3 Code once, or set T3CODE_HOME/);
    assert.match(explainExecError(enoent, { ...ctx, file: "/x/t3" }).message, /t3 CLI not found at \/x\/t3: .*T3_BIN/);
    assert.match(explainExecError({ killed: true }, { ...ctx, file: "/x/t3" }).message, /longer than 10 s/);
  });

  it("fetchT3Threads throws the plain one", async () => {
    const exec = async () => {
      throw enoent;
    };
    await assert.rejects(fetchT3Threads({ exec, t3Bin: "/x/t3", t3Home: "/x" }), /^Error: sqlite3 not found/);
  });
});

describe("doctor", () => {
  const healthy = {
    barHost: EMULATOR_HOST,
    nodeVersion: "22.3.0",
    t3Bin: "/x/t3",
    t3Home: "/x",
    exists: () => true,
    exec: async () => "3.43.2 2023-10-10",
    round: async () => ({ feed: { v: 1, updated: 1, people: [{}, {}] } }),
    push: async () => {},
    service: async () => ({ installed: false, running: false, host: null }),
  };

  it("all green: names the emulator and the thread count", async () => {
    const r = await runDoctor(healthy);
    assert.equal(r.ok, true);
    const text = formatDoctor(r);
    assert.match(text, /✓ Node\.js: v22\.3\.0/);
    assert.match(text, /✓ sqlite3: 3\.43\.2/);
    assert.match(text, /✓ Read threads: 2 open threads/);
    assert.match(text, /✓ BUSY Bar Emulator: 127\.0\.0\.1:8640: feed written/);
    assert.match(text, /- Background service: not installed/);
    assert.match(text, /All set/);
  });

  it("stops at a missing T3 Code with the fix, and pushes nothing", async () => {
    let pushed = false;
    const r = await runDoctor({ ...healthy, exists: (p) => !p.endsWith("statev2.sqlite"), push: async () => (pushed = true) });
    assert.equal(r.ok, false);
    assert.equal(pushed, false);
    assert.match(formatDoctor(r), /✗ T3 Code data: \/x\/userdata\/statev2\.sqlite\n    Fix: Open T3 Code once/);
    assert.equal(r.checks.some((c) => c.name === "Read threads"), false);
  });

  it("a closed emulator: says to open it and install the app", async () => {
    const r = await runDoctor({
      ...healthy,
      push: async () => {
        throw new Error("BUSY Bar Emulator not reachable at 127.0.0.1:8640: is the emulator open?");
      },
    });
    assert.equal(r.ok, false);
    assert.match(formatDoctor(r), /✗ BUSY Bar Emulator: .*is the emulator open\?\n    Fix: Open BUSY Bar Emulator, then install the app: `npm run emulator`/);
  });

  it("old Node fails first", async () => {
    const r = await runDoctor({ ...healthy, nodeVersion: "18.19.0" });
    assert.equal(r.checks[0].ok, false);
    assert.match(r.checks[0].fix, /Node\.js 20 or newer/);
  });
});

describe("background service (launchd job)", () => {
  const plist = buildPlist({
    nodePath: "/opt/node/bin/node",
    scriptPath: "/apps/t3 monitor/bin/t3-monitor.mjs",
    host: EMULATOR_HOST,
    env: { T3_BIN: "/x/t3", T3_MONITOR_BAR_KEY: "s&cret" },
    log: "/Users/me/Library/Logs/t3-monitor.log",
  });

  it("runs `run --bar <host>` with node, at login, kept alive", () => {
    assert.match(plist, new RegExp(`<string>${LABEL.replace(/\./g, "\\.")}</string>`));
    assert.match(plist, /<string>\/opt\/node\/bin\/node<\/string>\s*<string>\/apps\/t3 monitor\/bin\/t3-monitor\.mjs<\/string>\s*<string>run<\/string>\s*<string>--bar<\/string>\s*<string>127\.0\.0\.1:8640<\/string>/);
    assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
    assert.match(plist, /<key>KeepAlive<\/key>\s*<true\/>/);
    assert.match(plist, /<key>StandardErrorPath<\/key>\s*<string>\/Users\/me\/Library\/Logs\/t3-monitor\.log<\/string>/);
  });

  it("puts node's folder and the usual tool folders on PATH, and escapes values", () => {
    assert.match(plist, /<key>PATH<\/key>\s*<string>\/opt\/node\/bin:\/opt\/homebrew\/bin:\/usr\/local\/bin:\/usr\/bin:\/bin<\/string>/);
    assert.match(plist, /<string>s&amp;cret<\/string>/);
    if (process.platform === "darwin") execFileSync("plutil", ["-lint", "-"], { input: plist });
  });
});

describe("the service's own copy", () => {
  it("lives in Application Support, not the clone (macOS keeps jobs out of Downloads)", () => {
    assert.equal(installDir("/Users/me"), "/Users/me/Library/Application Support/t3-monitor/companion");
  });

  it("copies bin, lib and package.json, and the copy runs", () => {
    const dest = join(mkdtempSync(join(tmpdir(), "t3m-copy-")), "companion");
    const script = copyCompanion(dest);
    assert.equal(script, join(dest, "bin", "t3-monitor.mjs"));
    const out = execFileSync(process.execPath, [script, "help"], { encoding: "utf8" });
    assert.match(out, /service install/);
  });
});

describe("the CLI", () => {
  it("help lists doctor, service and --emulator", () => {
    const out = execFileSync(process.execPath, [BIN, "help"], { encoding: "utf8" });
    for (const word of ["doctor", "service install", "--emulator", "T3_MONITOR_BAR_KEY"]) assert.ok(out.includes(word), word);
  });

  it("once --print --emulator parses (fake provider, nothing sent)", () => {
    const out = execFileSync(process.execPath, [BIN, "fake", "--print", "--emulator"], {
      encoding: "utf8",
      env: { ...process.env, T3_MONITOR_HOME: mkdtempSync(join(tmpdir(), "t3m-")) },
    });
    assert.equal(JSON.parse(out).v, 1);
  });
});
