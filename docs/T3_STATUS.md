# T3 Code's own thread statuses

Pulled from the T3 Code (Beta) desktop app bundle on 2026-12-07 (`app.asar`, web client
`Sidebar.logic-*.js`, `main-*.js` and `main-*.css`, server `server-*.mjs`). T3 shows a status two
ways: a 9 px round dot coloured by status (it pulses for Working and Connecting), and, in the
newer sidebar thread rows, a Lucide icon per status (see "Status icons" below).

## Statuses, in T3's priority order

| T3 label | When | Tailwind dot | Hex (500, light UI) | Hex (300, dark UI) | Pulse |
| --- | --- | --- | --- | --- | --- |
| Pending Approval | a pending approval request (or a subagent's) | amber | `#FE9A00` | `#FFD230` | no |
| Awaiting Input | a pending `user_input` request: the agent asked a question | indigo | `#615FFF` | `#A3B3FF` | no |
| Guest Request | a message from a guest waits | `bg-guest` (theme colour) | | | no |
| Waiting | running but blocked on another thread, or idle | sidebar muted grey | | | no |
| Plan Ready | plan mode finished with a plan | violet | `#8E51FF` | `#C4B4FF` | no |
| Connecting | the provider session is starting | sky | `#00A6F4` | `#74D4FF` | yes |
| Working | running | sky | `#00A6F4` | `#74D4FF` | yes |
| Failed | the run failed | red | `#FB2C36` | `#FFA2A2` | no |
| Completed | finished, not settled | emerald | `#00BC7D` | `#5EE9B5` | no |

Dark-UI dots are drawn at 90% opacity (Working and Connecting at 80%). Hex values are converted
from Tailwind v4's OKLCH tokens in T3's stylesheet.

## The pulse

```css
.animate-status-pulse { animation: 2s infinite status-pulse; }
@keyframes status-pulse {
  0%, 40%  { opacity: 1;  animation-timing-function: steps(6, end); }
  50%, 90% { opacity: .5; animation-timing-function: steps(6, end); }
  to       { opacity: 1; }
}
```

2 s loop: full for 0.8 s, fades to 50% in 6 steps, holds, back up in 6 steps. Wrapped in
`motion-safe:`, so it stops with reduced motion.

## Telling approval from a question

`t3 thread show --json` only gives `pendingRequestCount`. The kind is in T3's database,
`orchestration_v2_projection_runtime_requests`: `status` is `pending`, `resolved`, `expired` or
`cancelled`; `kind` is `user_input` (a question) or a provider request kind (an approval), plus
`dynamic_tool_call` and `auth_refresh`.

```sql
select thread_id, kind from orchestration_v2_projection_runtime_requests where status = 'pending'
```

## Status icons (sidebar thread rows)

The older dot pill above sits next to an icon in T3's newer sidebar rows. `main-*.js` maps each
thread status to a Lucide icon (`CG = {working, waiting, input, request, approval, failed, done,
woke}`) and draws it in the status colour. The SVGs, as T3 ships them (24x24, stroke 2), are in
[t3-icons/](./t3-icons/).

| T3 status | Label | Icon | Colour class |
| --- | --- | --- | --- |
| `working` (and `preparing`) | Working / Setting up / Goal | `circle-dashed` | `text-info-foreground` |
| `waiting` | Waiting | `circle-dot-dashed` | `text-muted-foreground` |
| `approval` | Approval | `shield-question-mark` | `text-warning-foreground` |
| `input` | Input | `message-circle-question-mark` | `text-indigo-600 dark:text-indigo-300` |
| `request` | Request (guest) | `user-round` | `text-guest-foreground` |
| `limited` | Limited (usage limit) | `circle-alert` | `text-warning-foreground` |
| `failed` | Failed | `circle-alert` | `text-error-foreground` |
| done (unread) | Done | `circle-check` | `text-success-foreground` |
| woke | Woke (from snooze) | `alarm-clock` | `text-warning-foreground` |

Found by cmdc (every Lucide icon in the bundle to SVG, plus the code around each status label);
the mapping was traced by hand from `CG` through the chunk imports.
