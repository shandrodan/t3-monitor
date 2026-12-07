# T3 Monitor companion

Reads your open T3 Code threads with the `t3` CLI and writes a small feed to the T3 Monitor app
on your BUSY Bar or BUSY Bar Emulator. Zero dependencies, Node 20 or newer, macOS (needs T3 Code
and `sqlite3` on the same Mac). The easiest way in is `npm run setup -- --emulator` in the app's
folder (see [../README.md](../README.md)), which installs this for you.

```sh
npm install -g ./companion
t3-monitor doctor --emulator           # check everything, push once, say what to fix
t3-monitor run --emulator              # the loop, in this terminal
t3-monitor service install --emulator  # or in the background, at every login (macOS)
t3-monitor service status              # is it running? where's the log?
t3-monitor service uninstall           # stop it and remove it
t3-monitor once --print                # one read, print the feed, nothing sent
t3-monitor fake --emulator             # demo threads that change every 20 s
```

Without `--emulator` or `--bar`, it pushes to the bar on USB (`10.0.4.20`).

## The background service

`service install` writes a launchd job to
`~/Library/LaunchAgents/io.github.shandrodan.t3-monitor.plist` that runs `t3-monitor run`, starts at
login, restarts if it stops, and logs to `~/Library/Logs/t3-monitor.log`.

It runs its own copy of the companion from `~/Library/Application Support/t3-monitor/`, because
macOS keeps background jobs out of Downloads, Documents and Desktop, where a clone often lives.
After you update the companion, run `service install` again. It uses the `node` you ran it with:
if you remove that Node version (with nvm, say), install the service again.

## What it reads

Every 5 seconds (`--interval`, at least 2):

1. The project ids from T3 Code's database, read-only:
   `sqlite3 -readonly -json ~/.t3/userdata/statev2.sqlite "select project_id from projection_projects ..."`.
   The `t3` CLI has no project list or request kinds, so this database is the one private
   interface used (steps 1 and 3). If a T3 Code update renames its tables, those break first.
2. `t3 thread list --project <id> --json` for each project.
3. Pending requests, read-only from the same database: their `kind` tells an approval from a question.

| Thread | State on the bar |
| --- | --- |
| A pending approval | `approval` |
| A pending question (`user_input`) | `question` |
| Running, blocked on another thread | `waiting` |
| Preparing, queued, starting or running | `working` |
| Turn ended, background tasks still pending | `waiting` |
| `failed` or `error` | `failed` |
| Anything else (including `interrupted`) | `done` |

Settled, archived, snoozed and subagent threads are left out. At most 8 threads, needs-you first
(rules follow T3 Code's sidebar, see [../docs/T3_STATUS.md](../docs/T3_STATUS.md)).

It pushes when the feed changed, and at least every 60 s so the bar can tell a quiet feed from a
stopped companion. On errors it backs off up to 5 minutes and logs each new error once.

## Settings

| Env or flag | Default |
| --- | --- |
| `--emulator` | BUSY Bar Emulator, `127.0.0.1:8640` |
| `--bar`, `T3_MONITOR_BAR` | `10.0.4.20` (USB); `T3_MONITOR_BAR=emulator` works too |
| `T3_MONITOR_BAR_KEY` | none; the bar's HTTP API key over Wi-Fi, never printed |
| `T3_BIN` | `~/.t3/bin/t3` |
| `T3CODE_HOME` | `~/.t3` |
| `T3_MONITOR_HOME` | `~/.config/t3-monitor` (keeps `state.json`: how long each thread has been in its state) |

## Tests

```sh
npm test    # t3 reader, feed, bar push, run loop, doctor and the launchd job, against local fakes
```
