// `t3-monitor doctor`: checks every link from T3 Code to the bar, in order, and says how to fix the
// first one that breaks. The last check pushes the real feed, the same write `run` makes.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { pushFeed } from "./bar.mjs";
import { isEmulatorHost } from "./config.mjs";
import { fetchRound } from "./runner.mjs";
import { serviceStatus } from "./service.mjs";

function run(file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 5000 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout).trim())));
  });
}

/**
 * Each check: { name, ok, detail, fix? }. A failed check stops the ones that depend on it.
 * Everything that touches the system comes in `deps`, so the tests run without T3 Code or a bar.
 */
export async function runDoctor({
  barHost,
  barKey,
  nodeVersion = process.versions.node,
  t3Bin = process.env.T3_BIN || `${os.homedir()}/.t3/bin/t3`,
  t3Home = process.env.T3CODE_HOME || `${os.homedir()}/.t3`,
  exists = (p) => fs.existsSync(p),
  exec = run,
  round = () => fetchRound({ config: { provider: "t3", people: [] } }),
  push = (host, feed, opts) => pushFeed(host, feed, opts),
  service = () => serviceStatus(),
} = {}) {
  const checks = [];
  const add = (c) => {
    checks.push(c);
    return c.ok;
  };

  const major = Number(String(nodeVersion).split(".")[0]);
  add({
    name: "Node.js",
    ok: major >= 20,
    detail: `v${nodeVersion}`,
    fix: "Install Node.js 20 or newer (nodejs.org, or `brew install node`)",
  });

  const sqliteOk = await exec("sqlite3", ["-version"]).then(
    (v) => add({ name: "sqlite3", ok: true, detail: v.split(" ")[0] }),
    () => add({ name: "sqlite3", ok: false, detail: "not found", fix: "It comes with macOS. On Linux: install the sqlite3 package" }),
  );

  const dbPath = `${t3Home}/userdata/statev2.sqlite`;
  const dbOk = add({
    name: "T3 Code data",
    ok: exists(dbPath),
    detail: dbPath,
    fix: "Open T3 Code once so it creates its data, or set T3CODE_HOME to its folder",
  });
  const cliOk = add({
    name: "t3 CLI",
    ok: exists(t3Bin),
    detail: t3Bin,
    fix: "Install T3 Code (it puts t3 in ~/.t3/bin), or set T3_BIN to the t3 command",
  });

  let feed = null;
  if (sqliteOk && dbOk && cliOk) {
    try {
      feed = (await round()).feed;
      const n = feed.people.length;
      add({ name: "Read threads", ok: true, detail: n === 0 ? "no open threads right now" : `${n} open thread${n === 1 ? "" : "s"}` });
    } catch (err) {
      add({ name: "Read threads", ok: false, detail: err?.message ?? String(err), fix: "Run `t3 thread list --help` to check the t3 CLI works" });
    }
  }

  const where = isEmulatorHost(barHost) ? "BUSY Bar Emulator" : "BUSY Bar";
  if (feed) {
    try {
      await push(barHost, feed, { key: barKey });
      add({ name: where, ok: true, detail: `${barHost}: feed written. Open T3 Monitor on the bar to see it` });
    } catch (err) {
      add({
        name: where,
        ok: false,
        detail: err?.message ?? String(err),
        fix: isEmulatorHost(barHost)
          ? "Open BUSY Bar Emulator, then install the app: `npm run emulator` in apps/t3-monitor"
          : "Plug the bar in over USB (10.0.4.20), or pass --bar <address> and set T3_MONITOR_BAR_KEY for Wi-Fi",
      });
    }
  }

  const svc = await service().catch(() => null);
  if (svc) {
    // Informational: running by hand in a terminal is fine too.
    checks.push({
      name: "Background service",
      ok: true,
      info: true,
      detail: svc.installed ? `installed${svc.running ? ", running" : ", not running"} (pushes to ${svc.host ?? "?"})` : "not installed: `t3-monitor service install` keeps it running",
    });
  }

  return { ok: checks.every((c) => c.ok), checks };
}

export function formatDoctor({ ok, checks }) {
  const lines = checks.map((c) => {
    const mark = c.info ? "-" : c.ok ? "✓" : "✗";
    const head = `${mark} ${c.name}: ${c.detail}`;
    return c.ok || !c.fix ? head : `${head}\n    Fix: ${c.fix}`;
  });
  lines.push("", ok ? "All set. Keep it running with `t3-monitor run`, or `t3-monitor service install`." : "Fix the first ✗ and run `t3-monitor doctor` again.");
  return lines.join("\n");
}
