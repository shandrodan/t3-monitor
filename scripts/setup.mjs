#!/usr/bin/env node
// One command from a fresh clone to your threads on the bar.
//
//   npm run setup -- --emulator            app on BUSY Bar Emulator, companion installed, checked
//   npm run setup -- --usb                 just the companion, for a BUSY Bar on USB
//                                          (T3 Monitor itself comes from the catalog)
//   add --service                          also keep the companion running at login (macOS)
//   add --dry-run                          print the steps, run nothing
//   npm run emulator                       only (re)install the app on the emulator
//
// Each step prints what it runs. On a failure it stops and says what to do.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));
const target = args.has("--usb") ? "usb" : args.has("--emulator") ? "emulator" : null;
const dry = args.has("--dry-run");
const appOnly = args.has("--app-only");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

if (!target) {
  console.log(`Where should T3 Monitor run?

  npm run setup -- --emulator   BUSY Bar Emulator on this computer
  npm run setup -- --usb        a BUSY Bar on USB (get T3 Monitor from the catalog first)

Add --service to keep the companion running at login (macOS), --dry-run to only print the steps.`);
  process.exit(1);
}

function emulatorCli() {
  const candidates =
    process.platform === "win32"
      ? [path.join(process.env.LOCALAPPDATA ?? "", "busy-emulator", "bin", "busy-emulator.exe")]
      : [path.join(os.homedir(), ".busy-emulator", "bin", "busy-emulator")];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

let n = 0;
function step(title, file, argv, { fix, cwd = APP } = {}) {
  n += 1;
  console.log(`\n${n}. ${title}\n   $ ${[file, ...argv].join(" ")}`);
  if (dry) return;
  const res = spawnSync(file, argv, { cwd, stdio: "inherit", shell: process.platform === "win32" });
  if (res.status !== 0) {
    console.error(`\nStep ${n} failed.${fix ? ` ${fix}` : ""}`);
    process.exit(1);
  }
}

// .nvmrc names the Node the app is built and tested with; the companion runs on 20 or newer.
const want = fs.readFileSync(path.join(APP, ".nvmrc"), "utf8").trim().replace(/^v/, "");
const major = Number(process.versions.node.split(".")[0]);
if (major < 20) {
  console.error(`T3 Monitor needs Node 20 or newer (you have ${process.versions.node}). With nvm: nvm install && nvm use`);
  process.exit(1);
}
if (target === "emulator" && major !== Number(want.split(".")[0])) {
  console.log(`Note: the app is built and tested with Node ${want} (.nvmrc); you have ${process.versions.node}. If the build fails: nvm install && nvm use`);
}

if (target === "emulator") {
  if (!fs.existsSync(path.join(APP, "node_modules"))) {
    step("Install the app's build tools", npm, ["ci"]);
  }
  const cli = emulatorCli();
  if (!cli && !dry) {
    console.error("BUSY Bar Emulator isn't installed. Get it from https://go.busy.app/busy-emulator-docs, open it once, then run this again.");
    process.exit(1);
  }
  const em = cli ?? "busy-emulator";
  step("Let the emulator use this folder (confirm in the emulator's window, once)", em, ["trust", APP], {
    fix: "Open BUSY Bar Emulator first, then confirm the folder in its window.",
  });
  step("Build T3 Monitor, install it on the emulator and start it", em, ["dev", "--once", APP], {
    fix: "Is BUSY Bar Emulator open? `busy-emulator logs` shows why the app stopped.",
  });
} else {
  // Apps go on a BUSY Bar only through the catalog, so here it's just the companion.
  if (appOnly) {
    console.error("On a BUSY Bar, T3 Monitor comes from the BUSY Apps catalog. Install it there, then run: npm run setup -- --usb");
    process.exit(1);
  }
  console.log("\nThis only sets up the companion. T3 Monitor itself comes from the BUSY Apps catalog, so if it's not on your bar yet, install it from there first.");
}

if (appOnly) process.exit(0);

step("Install the companion (the `t3-monitor` command)", npm, ["install", "-g", path.join(APP, "companion")], {
  fix: "If npm needs permission for global installs, see docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally",
});

const where = target === "emulator" ? "--emulator" : "--bar=10.0.4.20";
step("Check T3 Code, sqlite3 and the bar, and push your threads once", "t3-monitor", ["doctor", where], {
  fix: "Fix the first ✗ above, then: t3-monitor doctor " + where,
});

if (args.has("--service")) {
  step("Keep it running in the background, at every login", "t3-monitor", ["service", "install", where]);
  console.log("\nDone. Your threads stay on the bar. `t3-monitor service status` checks on it.");
} else {
  console.log(`\nDone. Start pushing with:\n  t3-monitor run ${where}\nor keep it running at login:\n  t3-monitor service install ${where}`);
}

