# T3 Monitor

You run several T3 Code threads at once and keep switching windows to see which one needs you.
T3 Monitor shows each open thread as a block of light on the BUSY Bar, in T3 Code's own status
colours: needs approval, has a question, failed, working or done. When a thread starts waiting
on you, the bar flashes and chimes. A companion on
your Mac reads the `t3` CLI and writes a small feed into the app.

Status: v0.2. Follows the home repo's [DESIGN.md](../../../DESIGN.md): light that falls off, a glow
under the control you use next, one hero number, black for off. All motion is baked into firmware
`.anim` files (`tools/build-anims.mjs`), so it plays smoothly on the bar. Tested on mockbar (16 app
tests, e2e), the companion (23 tests) and BUSY Bar Emulator with real and demo feeds. Not yet run on
a device.

## States

Colour **and** shape carry the state, so colour blindness doesn't hide it. Colours follow DESIGN.md
where it gives the meaning (done, late, no data) and T3 Code otherwise.

| State | T3 label | Colour | Icon (7x7, from T3's Lucide icon) | At rest |
| --- | --- | --- | --- | --- |
| `approval` | Pending Approval | amber `#FFB000` | `shield-question-mark`: solid shield with the ? cut out | swaps bright and dark once a second |
| `question` | Awaiting Input | indigo `#615FFF` | `message-circle-question-mark`: just the ? | swaps bright and dark once a second |
| `failed` | Failed (also error) | red `#E5484D` | `circle-alert`: ring with a ! | still |
| `working` | Working | sky `#00A6F4` | `circle-dashed`, drawn as a ring | a light runs round it once per 1.6 s with a trail |
| `waiting` | Waiting: background work, or blocked on another thread | grey `#888888` | `circle-dot-dashed` | the dot breathes (DESIGN.md steps, 150 ms) |
| `done` | Completed, not settled | green `#3DDC84` | `circle-check` | still |

Each icon is lit from the top right and has a glow under it (rows at 40%, 18%, 8%, 1 px narrower per
side). Grey has no glow: it would read as a grey track. T3's own colours and icons:
[T3_STATUS.md](./T3_STATUS.md), [t3-icons/](./t3-icons/).

Settled, archived and snoozed threads and subagent threads are left out.

## Screens

### Front (72x16)

- **Row:** up to 8 icon cells (9x10: the icon and its glow), icons 7 px with 2 px gaps at y=3..9,
  centred. Order: approval, question, failed, working, waiting, done; newest first within a state.
- **Watched thread:** a 3 px white mark above its icon (y=1).
- **Thread view (after a wheel turn):** DESIGN.md "Icon and value": the icon at x 1, y 4; how long
  it has been in this state as the hero, `extra_large` from x 12 with `sec`, `min`, `h` or `d`
  in `small` 2 px after it; the initials in `normal` white on the right. The wheel glow (yellow,
  columns 56-67) breathes and a 2 px spark marks the thread's place. After 1.2 s without a turn the
  Start glow (green, columns 17-54) takes over. 8 s without input goes back to the row.
- **Stale feed** (`updated` older than `stale_minutes`): every icon at 25%, no glow.
- **No data:** grey `--` and a grey word: `Loading`, `No feed` (not set up), `No threads`.

### Motion

Calm, and only when something changed. Timings live in `shared/motion.ts` and the build script.

| Moment | What plays |
| --- | --- |
| The row arrives (app start, first feed) | each icon warms up from dark to a white-hot tip in 90 ms, then settles into its colour by 300 ms; each starts 70 ms after the one before |
| A new thread appears, or one changes to working, waiting or failed | the same warm-up |
| A thread is done | its check goes white-hot and cools to green in 500 ms; a green flash fills the front and two rings roll out of the icon (ease-out cubic, fading as (1-u)^2, 1.3 s) |
| A thread needs approval or input | its icon goes white-hot and cools into its colour (500 ms), then swaps once a second |
| A thread leaves | it fades out where it was in 150 ms, faster than it came in |
| Turning the wheel | no animation: the view follows the wheel at once |

A finish, approval or question also puts the thread on the back for 2 s ("FINISHED", "APPROVAL",
"QUESTION") and brings the row back if the thread view was open. The chime plays for approval,
question, and a watched thread finishing (then the watch clears).

### Back (160x80, grey)

- Title and footer in grey `small` caps, a `#111111` divider under the title.
- **Row:** "T3 MONITOR" and the update age, then every thread, one row each, 7 px apart: title cut to
  88 px at x=4, a short state word at x=96 (`Allow`, `Input`, `Fail`, `Work`, `Wait`, `Done`), time
  right-aligned at x=144. Footer "TURN: PICK A THREAD" when there is room (up to 7 threads).
- **Thread:** "2 OF 5" and the age, the title (`large`), "Working for 12 min", whether you watch it.
  Footer "TURN: NEXT   BACK: ALL", then "START: WATCH UNTIL DONE" (or "START: STOP WATCHING").
- **Finished, approval, question:** the title of the flash, the thread title, one line, for 2 s.
- **Not set up:** "1. Open T3 Code", "2. Install the companion", "3. t3-monitor run (bar on USB)".

## Controls

DESIGN.md rule 3: Start confirms, the wheel only turns.

| Control | Action |
| --- | --- |
| Wheel | Pick a thread (opens the thread view, moves through threads) |
| Start | In the thread view: watch it until it is done, or stop watching. Back to the row |
| OK (wheel press) | Nothing: it never confirms |
| Back | In the thread view: back to the row. In the row: quit |

## Settings (on the bar)

| Field | Type | Default |
| --- | --- | --- |
| `sound` | boolean | true |
| `stale_minutes` | integer 1-30 | 3 |

The v0.1 colour settings are gone: the colours are baked into the animation files.

## Feed (the computer pushes)

The companion writes `/ext/apps_data/js_apps/io.github.shandrodan.t3-monitor/feed.json` over the
bar's HTTP API; the app reads it as `/ext/data/feed.json` every 10 s. Same format as Team Pulse,
under 1 KB:

```json
{ "v": 1, "updated": 1732890000,
  "people": [{ "id": "72f8508b", "name": "Deploy Next Day", "initials": "DN", "state": "working", "since": 1732889280 }] }
```

`people` keeps its Team Pulse name so the shared feed code stays the same. `id` is the first 8
hex characters of the SHA-256 of the full thread id, `name` the thread title cut to 40 characters. Each screen cuts it to the width it has and ends it
with "...", so a title never stops mid-word without a mark.

### Setup (for someone new)

One command from a clone: `npm run setup -- --emulator` (or `--usb`), with `--service` to keep it
running. With `--emulator`, `scripts/setup.mjs` trusts the folder in the emulator, builds and starts
the app, installs the companion, then runs `t3-monitor doctor`. With `--usb` it only does the
companion part. The catalog review asked for that: apps go on a BUSY Bar only through the catalog,
so people install T3 Monitor from there first. Each step prints its command and stops with a fix.

- `t3-monitor doctor` checks, in order: Node 20+, `sqlite3`, T3 Code's database, the `t3` CLI,
  reading threads, then one real push to the bar. The first failure stops the checks after it and
  prints its fix. A missing tool or database gives a plain error everywhere, not a raw `ENOENT`.
- `--emulator` (or `T3_MONITOR_BAR=emulator`) means `127.0.0.1:8640`.
- `t3-monitor service install` (macOS): a launchd job, kept alive, started at login, logging to
  `~/Library/Logs/t3-monitor.log`. It runs a copy of the companion from Application Support,
  because launchd jobs can't read a clone in Downloads, Documents or Desktop (found the hard way:
  the job ran and printed nothing). The plist is `0600`, since it can hold the Wi-Fi key.

### Companion

- Zero-dependency Node (>= 20), `companion/`. Commands: `t3-monitor run` (the loop),
  `t3-monitor once --print` (one read, print the feed, no bar), `t3-monitor fake` (a demo feed
  that changes every 20 s). No config file: options `--bar`, `--interval`; env `T3_MONITOR_BAR`,
  `T3_MONITOR_BAR_KEY` (Wi-Fi, `X-API-Token`, never printed), `T3_BIN` (default
  `~/.t3/bin/t3`), `T3CODE_HOME` (default `~/.t3`).
- Each round (every 5 s, min 2): list projects with
  `sqlite3 -readonly -json $T3CODE_HOME/userdata/statev2.sqlite "select project_id from projection_projects where deleted_at is null and archived_at is null"`,
  then `t3 thread list --project <id> --json` for each. The CLI has no project list, so this
  one read of T3's database is the only private interface used.
- Keep a thread when `parentThreadId` is null, `settled`, `snoozed` and `archived` are not true.
- Pending requests, in the same read-only way:
  `select thread_id, kind from orchestration_v2_projection_runtime_requests where status = 'pending'`.
- Map, first match wins: a pending kind other than `user_input`, `dynamic_tool_call` or
  `auth_refresh` -> `approval`; a pending `user_input` -> `question`; `running` with
  `blockedOnThreadWait` -> `waiting`; `preparing`, `queued`, `starting`, `running` or
  `waiting` -> `working`; any `pendingBackgroundTasks` -> `waiting`; `failed` or `error` ->
  `failed`; anything else (including `interrupted`) -> `done`.
- Push when the feed changed, or 60 s after the last push (heartbeat). Back off on errors as Team
  Pulse does. `since` is kept in `~/.config/t3-monitor/state.json`.

## Privacy

Thread titles go from T3 Code on your Mac to your bar over USB or your Wi-Fi, nowhere else.

## Out of scope for v0.2

- Threads on linked environments (other machines).
- More than 8 threads.
- Approving a request from the bar (that's confirm-key's job).
