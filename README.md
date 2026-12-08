# T3 Monitor

Your open T3 Code threads as a row of lights on the BUSY Bar, in T3 Code's own status icons.
When a thread finishes, a green flash rolls out of it. When one needs you, it flares and chimes. A companion on
your Mac reads the `t3` CLI and writes a small feed into the app.

What the app does, its screens and decisions: [docs/PROJECT.md](./docs/PROJECT.md). The companion:
[companion/README.md](./companion/README.md).

## The icons

Each thread is a small pixel version of the icon T3 Code shows for it, with a glow under it.

| State | Colour | Icon |
| --- | --- | --- |
| Needs your approval | amber | shield with a ? |
| Asked you a question | indigo | ? |
| Failed or interrupted | red | ringed ! |
| Working | sky | ring with a light running round it |
| Waiting on background work or another thread | grey | dashed ring with a breathing dot |
| Done, not settled | green | ringed check |

Settled, archived, snoozed and subagent threads are left out. If the companion stops updating for
3 minutes, every icon dims.

## Controls

| Control | Action |
| --- | --- |
| Wheel | Pick a thread: how long it's been in that state, big, and its initials |
| Start | Watch the picked thread: a chime with the green flash when it finishes (once, then it clears) |
| Back | Back to the row; in the row, quit |

## Set it up

Two parts work together: the **app** on the bar shows the lights, and the **companion** on your
Mac reads T3 Code and sends the threads to the bar every 5 seconds.

You need:

- A Mac with [T3 Code](https://github.com/pingdotgg/t3code), opened at least once
- Node.js 20 or newer. The app is built with the Node in `.nvmrc` (`nvm install && nvm use`)
- [BUSY Bar Emulator](https://go.busy.app/busy-emulator-docs), open, or a BUSY Bar on firmware 1.4.1 or newer
- `sqlite3`, which comes with macOS

### With BUSY Bar Emulator

```sh
cd t3-monitor                              # this folder
npm run setup -- --emulator --service
```

That's the whole setup. It runs these steps and stops with a fix if one fails:

1. Asks the emulator to trust this folder. Confirm it in the emulator's window, once.
2. Builds T3 Monitor, installs it on the emulator and starts it.
3. Installs the companion, the `t3-monitor` command.
4. Runs `t3-monitor doctor --emulator`: checks T3 Code, `sqlite3` and the emulator, and pushes
   your threads once.
5. With `--service`: keeps the companion running in the background, starting at every login.

Leave out `--service` to run it by hand instead, in a terminal you keep open:

```sh
t3-monitor run --emulator
```

### With a BUSY Bar on USB

First install T3 Monitor on your bar from the BUSY Apps catalog. Apps only get onto a BUSY Bar
through the catalog, so the setup here doesn't touch the app. It just sets up the companion:

```sh
npm run setup -- --usb --service
```

It installs the companion and runs `t3-monitor doctor --bar=10.0.4.20`, which checks T3 Code,
`sqlite3` and the bar, then pushes your threads once. With `--service` the companion also starts at
every login.

Over Wi-Fi: turn on **Network -> HTTP API -> Over Wi-Fi** in the bar's web UI (`http://10.0.4.20`, over
USB), note the HTTP API key, then use the bar's Wi-Fi address. The key is only sent to the bar,
never printed, and the background job keeps it in a file only you can read:

```sh
T3_MONITOR_BAR_KEY=<key> t3-monitor service install --bar 192.168.1.40
```

### When something's off

```sh
t3-monitor doctor --emulator     # or --bar <address>: every check, and how to fix the first that fails
t3-monitor service status        # is the background job running?
tail -f ~/Library/Logs/t3-monitor.log
```

| You see | Do this |
| --- | --- |
| "-- No feed" on the bar | The companion isn't sending. Run `t3-monitor doctor` |
| "BUSY Bar Emulator not reachable" | Open the emulator, then `npm run emulator` to put the app back on it |
| "t3 CLI not found" | Install T3 Code, or set `T3_BIN` to its `t3` command |
| "T3 Code's database isn't readable" | Open T3 Code once, or set `T3CODE_HOME` |
| The icons dim | No update for 3 minutes: the companion stopped. `t3-monitor service status` |
| T3 Monitor isn't on the emulator anymore | `npm run emulator` installs and starts it again |

After you update this folder, run `t3-monitor service install --emulator` again: the background
job runs its own copy of the companion. `t3-monitor service uninstall` removes it.

## Build it yourself

```sh
npm install
npm run build         # build the app into dist/io.github.shandrodan.t3-monitor.tgz
npm run emulator      # install and start it on BUSY Bar Emulator
```

The app's id is `io.github.shandrodan.t3-monitor`, set in `src/appmeta/manifest.json`. An id is `<namespace>.<app>`, at most 32 characters, made of Latin letters, digits, underscores, dashes, and dots, and not starting with a dot. If yours still says `app.example`, change it to your own namespace before publishing.

## Run and debug

The app runs on a BUSY Bar over USB, on one over Wi-Fi, or on BUSY Bar Emulator. The same code works on all three.

### On Linux, without a device: mockbar

The emulator runs on macOS and Windows only. On Linux, the Home Repo's `tools/mockbar` runs the
built `scripts/main.js` with a fake bar.

```sh
npm test                         # build, the app's tests against mockbar, then test/e2e.mjs
cd companion && npm test         # t3 reader, feed and bar-push tests against local fakes
```

mockbar draws a firmware animation as an outline box, so check the motion on the emulator.

### The animations

The icons, the green wave and the glows are firmware `.anim` files in `src/animations/`, baked by a
script. Change the frames there, not by hand:

```sh
node tools/build-anims.mjs             # writes src/animations/*.anim and tools/sections.json
node tools/build-anims.mjs --preview   # also previews/*.png, a frame strip per section at 8x
```

### On BUSY Bar Emulator (no device needed)

`<cli>` is `~/.busy-emulator/bin/busy-emulator` on macOS and `%LOCALAPPDATA%\busy-emulator\bin\busy-emulator.exe` on Windows. A folder the emulator did not create needs `<cli> trust .` once; you confirm it in the emulator's window.

```sh
<cli> start                      # open the emulator if it isn't running
<cli> dev                        # build, install and start; again on every save (Ctrl+C stops watching)
<cli> dev --once                 # one round: exit code 0 means the app runs
<cli> logs --since-run           # console.log, errors, why the app ended
<cli> screenshot --scale 8       # screenshots/front-<n>@8x.png to look at; --back for the back screen
<cli> press ok|start|back|up|down   # buttons; up/down turn the wheel; --hold 800 for a long press
<cli> time advance 25m           # let timers fire now
<cli> settings set key=value --restart
<cli> firmware use previous      # 1.3.1 refuses 27.15.0 (api_mismatch); then: firmware use latest
<cli> stop
```

### On a BUSY Bar

This part is for working on the app itself. If you just want to use T3 Monitor, install it from the
BUSY Apps catalog.

```sh
curl -s http://10.0.4.20/api/version       # the device answers over USB; note api_semver
npm run typecheck
npm run build && npm run app:install && npm run app:run
npm run build -- --no-minify               # readable stack traces in the device log
npm run app:stop
```

Over Wi-Fi, first turn on **Network → HTTP API → Over Wi-Fi** in the web UI at `http://10.0.4.20`. Then add `-- --addr <ip> --password <password>` to the `app:` commands, never to `build`. You can see what the device shows with `GET http://10.0.4.20/api/screen?display=0`, which returns base64 raw 72×16 BGR pixels.

### When something goes wrong

| You see | Do |
| --- | --- |
| "Syntax error, check script" | `npm run typecheck` (or `<cli> typecheck`), fix, build and install again |
| "App crashed, see device logs" / `app_crashed` | Build with `--no-minify` and read the logs (`<cli> logs --since-run` on the emulator) |
| "Settings file is invalid." / `settings_invalid` | Check `src/appmeta/settings.json`; `fields` is a map, every field has `type`, `label` and `default` |
| "App incompatible, update firmware" / `api_mismatch` | `api_version` is newer than the firmware; keep it at `27.14.0` unless you need 1.4.1 |
| The app shows nothing, or quits at once | It has nothing keeping it alive: a listener, timer or pending `fetch` must stay open |
| "JS heap overflow" | The response is too big (about 70 KiB of JSON at most); ask for fewer fields or stream it |
| `TypeError: Expected a function` from `device.*` | The bar refused the call; the real reason is in the logs |
| `fetch` returns an empty body | A redirect, which the bar doesn't follow: use the final `https://` URL |
| `"Inactivity timeout"` | The server took more than 5 s; use a faster endpoint |
| Frozen bar | Hold Back and Start, or `<cli> restart-bar` |
| Can't reach the device | Check the USB cable and open `http://10.0.4.20` in a browser |

## Layout

`src/` is the app — everything in it is yours to edit.

The entry point is `src/main.ts` (or `src/main.js`). The name is fixed: the build turns it into `scripts/main.js`, the file the BUSY Bar starts. Any imported modules are emitted as separate files alongside it in `scripts/`, unless `npm run build -- --bundle` inlines them.

`src/main.ts` is run from top to bottom, not imported: it starts the app by calling `main()` at the end and must not export anything. Imported modules can use standard exports.

```
my-app/
├── src/                          the app
│   ├── main.ts                   the entry point: function main(), called at the end
│   ├── appmeta/
│   │   ├── manifest.json         id, name, version, api_version
│   │   ├── settings.json         the settings screen — optional
│   │   ├── icon_front_8x8.png    front icon, 8×8 color — optional
│   │   └── icon_back_11x11.png   back icon, 11×11 grayscale — optional
│   ├── images/
│   ├── animations/
│   └── sounds/
├── shared/                       app-level helpers, imported as @shared/*
```

Both icons are optional; without them a default is used.

## Resources

Anything in `src/` that isn't a source file is copied into the package, sorted by what the BUSY Bar can read:

| Extension | Destination |
| --- | --- |
| `.png` `.image` | `images/` |
| `.anim` | `animations/` |
| `.snd` | `sounds/` |
| anything else | `resources/` |

A file in `src/images`, `src/animations` or `src/sounds` keeps its folder as long as the BUSY Bar reads its format.

`images/`, `animations/` and `sounds/` hold only those formats. An image, animation or sound in another format — `.jpg`, `.gif`, `.svg`, `.wav`, `.mp3` and the like — goes to `resources/`, and the build warns that the device cannot read it.

Everything the app draws goes through the layout helpers in `@busy-app/busy-lib`: build a tree out of `row` / `column` / `stack`, hand it to `render()`, and send the result with `device.DisplayDraw()`. The screen is 72×16 pixels.

## Input

`listen("input", handler)` delivers the device keys: `ok`, `start` and `back` with a `press` / `release` / `short` / `long` / `repeat` action, and `encoder` with a `delta` of `1` or `-1`. It returns an unbind function.

Use `short` as the default action for a button press: it fires once, after a normal press and release. `press` fires immediately on key down and is followed by `short`, so handling `press` as a tap can react twice. Use `long` and `repeat` for hold gestures.

## Commands

| Command | Description |
| --- | --- |
| `npm run build` | empties `dist/` and builds the package into `dist/io.github.shandrodan.t3-monitor.tgz` |
| `npm run build -- --emit dir` | leaves the `io.github.shandrodan.t3-monitor/` folder instead of the `.tgz` |
| `npm run build -- --emit both` | leaves the folder and the `.tgz` |
| `npm run build -- --out <path>` | builds into `<path>` instead, replacing only this app's package there |
| `npm run build -- --tgz-name <name>` | names the `.tgz`, e.g. `"{id}-{version}.tgz"` |
| `npm run build -- --no-minify` | readable output, for debugging |
| `npm run build -- --bundle` | inlines every module into one `main.js` |
| `npm run build -- --addr <host>` | sets the BUSY Bar address the app connects to, `localhost` by default |
| `npm run typecheck` | type-checks the app |
| `npm run app:install` | installs `dist/io.github.shandrodan.t3-monitor.tgz` on the BUSY Bar; build it first with `npm run build` |
| `npm run app:uninstall` | removes the app from the BUSY Bar, keeping its settings |
| `npm run app:run` | launches the installed app |
| `npm run app:stop` | quits the running app |

The four `app:` commands are for development: they put your own build on the BUSY Bar connected over USB. People using T3 Monitor get it from the catalog. For a device connected over Wi-Fi, pass `--addr <host>` with its network IP address or hostname, and `--password <password>` if password protection is enabled:

```sh
npm run app:install -- --addr <host>
npm run app:install -- --addr <host> --password <password>
```

## Build output

The package folder is named after the app id:

```
dist/
└── io.github.shandrodan.t3-monitor/
    ├── appmeta/manifest.json
    ├── scripts/main.js
    └── images/ animations/ sounds/ resources/
```

By default the build packs that folder into `dist/io.github.shandrodan.t3-monitor.tgz`, with the folder itself at the root of the archive, and removes the folder; `--emit dir` keeps only the folder, `--emit both` keeps both. `--tgz-name` gives the archive another name; `{id}` and `{version}` in it are replaced with the manifest values.

## Releasing

Pushing a git tag matching the manifest `version` (e.g. `0.1.0`) builds the app and attaches `io.github.shandrodan.t3-monitor-<version>.tgz` to a GitHub release. The release notes open with the app's name, id, version and API version. The release fails when the tag differs from the manifest `version`.

## Manifest

`src/appmeta/manifest.json` carries the app's identity and a couple of knobs (see the [apps documentation](https://github.com/busy-app/busybar-firmware/blob/dev/documentation/JavaScript%20Applications.dox.md)):

| Field | Description |
| --- | --- |
| `format_version` | manifest format, `1` — required |
| `id` | up to 32 characters — required |
| `name` | display name — required |
| `version` | semver, e.g. `1.0.0` — required |
| `api_version` | minimum BUSY Bar HTTP API version the app needs: `27.14.0` (firmware 1.3.1 and 1.4.1); `27.15.0` only for 1.4.1-only features — required |
| `description`, `author` | free form, default `""` |
| `heap_size_kib` | memory for the app heap, 1–512, default 128 |
| `debug` | when true, shown only in developer mode, default false |

Raise `heap_size_kib` if the app runs out of memory.

## Node version

The app builds on Node 24 — the version in `.nvmrc` and the range `engines` allows. Node 26 breaks the build and is excluded. With `fnm` or `nvm` installed, `fnm use` / `nvm use` picks the right one up from `.nvmrc`.

## Settings

To give the app a settings screen, add `src/appmeta/settings.json` describing the fields, then read the stored values:

```ts
import { loadValues } from "@shared/settings";

const values = await loadValues();
```

`loadValues()` asks the BUSY Bar, which answers with every field: the saved value, or the field's `default` from `settings.json`. It returns `null` only when the app has no settings file or the BUSY Bar did not answer.
