#!/usr/bin/env node
import { parseArgs } from "node:util";
import { pushFeed } from "../lib/bar.mjs";
import {
  DEFAULT_HEARTBEAT_SECONDS,
  DEFAULT_INTERVAL_SECONDS,
  MIN_INTERVAL_SECONDS,
  resolveBarHost,
  resolveBarKey,
} from "../lib/config.mjs";
import { formatDoctor, runDoctor } from "../lib/doctor.mjs";
import { fetchRound, runLoop } from "../lib/runner.mjs";
import { installService, serviceStatus, uninstallService } from "../lib/service.mjs";

const USAGE = `Usage: t3-monitor <command> [options]

Commands:
  doctor             Check T3 Code, sqlite3 and the bar, and push one feed
  run                Push your T3 Code threads to the bar, every 5 s
  once [--print]     Push one feed (--print: show it, send nothing)
  fake               Push demo threads that change every 20 s
  service install    Keep "run" going in the background, starting at login (macOS)
  service uninstall  Stop it and remove it
  service status     Is it installed and running?

Where to push (run, once, fake, doctor, service install):
  --emulator         BUSY Bar Emulator on this computer (127.0.0.1:8640)
  --bar <address>    A bar's address; default 10.0.4.20, the bar on USB
                     Or set T3_MONITOR_BAR (an address, or "emulator")
                     Over Wi-Fi, also set T3_MONITOR_BAR_KEY to the bar's HTTP API key

  run also takes --interval <seconds> (at least 2).`;

const TARGET = { bar: { type: "string" }, emulator: { type: "boolean", default: false } };

function parse(argv, options) {
  return parseArgs({ args: argv, options: { ...TARGET, ...options }, allowPositionals: false, strict: true }).values;
}

const hostFrom = (values) => resolveBarHost(values.bar, { emulator: values.emulator });

async function cmdRun(argv, { provider = "t3", intervalSeconds } = {}) {
  const values = parse(argv, provider === "t3" ? { interval: { type: "string" } } : {});
  const config = {
    provider,
    intervalSeconds: intervalSeconds ?? Math.max(MIN_INTERVAL_SECONDS, Number(values.interval ?? DEFAULT_INTERVAL_SECONDS)),
    heartbeatSeconds: DEFAULT_HEARTBEAT_SECONDS,
    people: [],
  };

  const barHost = hostFrom(values);
  const barKey = resolveBarKey();
  const controller = new AbortController();
  const shutdown = () => controller.abort();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  console.log(`T3 Monitor pushing to ${barHost} every ${config.intervalSeconds}s (heartbeat ${config.heartbeatSeconds}s)`);

  try {
    await runLoop({
      config,
      barHost,
      barKey,
      intervalMs: config.intervalSeconds * 1000,
      heartbeatMs: config.heartbeatSeconds * 1000,
      signal: controller.signal,
      onPush: (feed, { reason }) => {
        console.log(`[${new Date().toISOString()}] Pushed ${feed.people.length} threads (${reason})`);
      },
      onError: (_err, msg) => {
        console.error(`[${new Date().toISOString()}] Error: ${msg}`);
      },
      onRecover: () => {
        console.log(`[${new Date().toISOString()}] Recovered`);
      },
    });
  } finally {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
  }
}

async function cmdOnce(argv, { provider = "t3" } = {}) {
  const values = parse(argv, { print: { type: "boolean", default: false } });
  const { feed } = await fetchRound({ config: { provider, people: [] } });
  if (values.print) {
    console.log(JSON.stringify(feed));
    return;
  }
  const barHost = hostFrom(values);
  await pushFeed(barHost, feed, { key: resolveBarKey() });
  console.log(`Pushed feed (${feed.people.length} threads) to ${barHost}`);
}

async function cmdFake(argv) {
  const values = parse(argv, { once: { type: "boolean", default: false }, print: { type: "boolean", default: false } });
  if (values.once || values.print) {
    await cmdOnce(argv.filter((arg) => arg !== "--once"), { provider: "fake" });
    return;
  }
  await cmdRun(argv, { provider: "fake", intervalSeconds: 20 });
}

async function cmdDoctor(argv) {
  const values = parse(argv, {});
  const result = await runDoctor({ barHost: hostFrom(values), barKey: resolveBarKey() });
  console.log(formatDoctor(result));
  if (!result.ok) process.exitCode = 1;
}

async function cmdService([action, ...argv]) {
  if (action === "install") {
    const values = parse(argv, {});
    const host = hostFrom(values);
    const { file, log } = await installService({ host, key: resolveBarKey() });
    console.log(`Installed and started: pushes to ${host} now and at every login.\n  Job: ${file}\n  Log: ${log}`);
    return;
  }
  if (action === "uninstall") {
    const { removed } = await uninstallService();
    console.log(removed ? "Stopped and removed." : "It wasn't installed.");
    return;
  }
  if (action === "status") {
    const s = await serviceStatus();
    if (s === null) console.log("No background service on this system (macOS only).");
    else if (!s.installed) console.log("Not installed. `t3-monitor service install` keeps it running.");
    else console.log(`Installed, ${s.running ? "running" : "not running"}, pushes to ${s.host}.\n  Log: ${s.log}`);
    return;
  }
  console.log(USAGE);
  process.exitCode = 1;
}

async function main() {
  const [subcommand, ...rest] = process.argv.slice(2);
  try {
    switch (subcommand) {
      case "run":
        await cmdRun(rest);
        break;
      case "once":
        await cmdOnce(rest);
        break;
      case "fake":
        await cmdFake(rest);
        break;
      case "doctor":
        await cmdDoctor(rest);
        break;
      case "service":
        await cmdService(rest);
        break;
      case "help":
      case "--help":
      case "-h":
        console.log(USAGE);
        break;
      default:
        console.log(USAGE);
        process.exitCode = 1;
    }
  } catch (err) {
    if (err?.name === "AbortError") process.exit(0);
    console.error(err?.message || String(err));
    process.exit(1);
  }
}

void main();
