# telegram-codex

A Telegram and dashboard bridge for [OpenAI Codex CLI](https://github.com/openai/codex).
Its primary entrypoint owns a persistent local `codex app-server` process, so
inbound messages start or steer turns without asking the model to poll.

The original stdio MCP bridge remains available as a compatibility fallback.

## Primary dispatcher

Run `bun start` (or the installed `telegram-codex-dispatcher` binary). The
dispatcher uses Codex app-server's supported local stdio transport, persists
its thread and delivery ids under `~/.codex/channels/dispatcher/`, and launches
the selected channel adapters. Telegram is enabled by default; enable both with:

```sh
CODEX_DISPATCHER_CHANNELS=telegram,dashboard bun start
```

Inbound behavior is source-safe: a message starts `turn/start` while idle,
same-conversation messages use `turn/steer`, and another source waits for the
active turn to finish. Agent-message events are written to the matching
channel outbox, so a Telegram turn cannot reply into dashboard chat.

The state file survives process restarts. A delivery id is handled once; an
inbox file is removed only after app-server accepts it. If dispatch fails, the
file remains and is retried. If the process restarts during a turn, the source
gets an explicit interrupted-turn notice and queued messages continue after the
thread resumes. Supervisors should restart the dispatcher when it exits after
an app-server failure; a channel adapter that exits is respawned in place with a
backoff (v0.5.34). Thread sandbox and approval settings are
inherited from Codex configuration; because this headless dispatcher has no
approval UI, app-server approval requests are declined rather than escalated.

The model and reasoning effort follow the seat config on every start: the
dispatcher reads them through app-server `config/read` and passes them to
`thread/resume` and each `turn/start`, because a resumed thread otherwise keeps
the model it was saved with. So `/model` (or a `config.toml` edit) plus a
restart switches the EXISTING conversation, history intact. `health.json`
records `threadModel`/`threadEffort` as the app-server reports them, and
`/status` prints a `conversation:` line whenever that differs from the config.

A ChatGPT plan that does not offer the seat's model (DIVE-8462: "The
'gpt-6.1-sol' model is not supported when using Codex with a ChatGPT account.")
no longer fails every turn. The dispatcher asks the app-server for the
account's `model/list`, picks the first listed model no refusal has ruled out,
writes it as `model` in `config.toml`, says so once in the chat and runs the
same message again on it. A message is re-run at most 3 times; refused models
are kept in `state.json` `refusedModels`.

Context controls (DIVE-5502). `/context` shows how much the live thread
carries, the last model call's input (and how much of it was cached) and the
number of calls, as `thread/tokenUsage/updated` reported them, with two buttons:
Compact (app-server `thread/compact/start`, which runs as its own turn) and
Fresh session. `/clear` is Fresh session directly. A fresh session saves a
receipt for the old thread in `state.json` (`sessions`, last ten) and starts a
new thread; its first turn carries one line with the last three requests as
background. Controls travel as an inbox message with a `control` field
(`compact` or `new-session`), wait for the turn boundary, and are never
submitted to the model as text. `health.json` lists the verbs this bridge runs
in `controls`, so a sender (the 5dive CLI at a task boundary) can check before
posting one. Every model call appends a line to
`~/.codex/channels/dispatcher/usage.jsonl` (input, cached, output, reasoning,
context size): the before/after record for these controls.

Phone controls that do not touch the thread (DIVE-5502, v0.5.25) run the
moment they arrive, even mid-turn; they are never queued behind the running
turn and never steered into it. `/effort` shows the configured reasoning effort
(and the conversation's, when a change is still pending) with low / medium /
high / xhigh buttons; a choice is written through app-server
`config/value/write` (`model_reasoning_effort`) and passed on the next
`turn/start`, with no restart. `/usage` reports OpenAI's own rate-limit windows
(`account/rateLimits/read`: 5h, weekly, used %, reset time, plan, credits) and,
separately, this session's token counts; it never turns tokens into a quota
percentage. `/account` shows the Codex sign-in (`account/read`) and the 5dive
account this agent is bound to, with the box's Codex accounts; switching stays
on the dashboard for now. The verbs are `set-effort` (with `effort`), `usage`
and `account`; the last provider report is kept in `health.json` `rateLimits`.

Dashboard delivery keeps using `~/.claude/channels/dashboard/` as a runtime-
neutral compatibility path because shelld writes durable inbound drops there.
To attach a local file in dispatcher mode, Codex emits a non-empty caption plus
a separate `[[5dive-attachment:/absolute/path]]` line. The directive is removed
from chat text and up to ten files are sent only on the response's source
channel.

Other channel plugins join as adapters (DIVE-8464). Name them in
`CODEX_DISPATCHER_CHANNELS` and give each entry in
`CODEX_DISPATCHER_PLUGIN_ADAPTERS`, a JSON object such as
`{"teams":"/abs/teams/codex-adapter.ts"}` (5dive-agent-start writes it from the
plugin's `fivedive.codex_adapter`). The dispatcher spawns each one, accepts its
name as an inbox `route.source`, and writes that channel's answers to
`outbox/<name>/`. A name with no entry and no sibling plugin is not started,
and its inbox files are refused. Teams with no entry uses `../teams/codex-adapter.ts`.

A message from a teammate (`5dive agent send`) is answered to that agent only:
nobody in a chat sees it. The turn starts with a `[5dive teammate]` line saying
so. A message in that turn that carries a separate `[[5dive-to-owner]]` line
also goes to the seat owner's chat, files included, with a notification: the
owner paired in the Telegram access file, else the last private Telegram chat
the dispatcher served, else the last dashboard chat. Without the line nothing
is forwarded, so teammate chatter never reaches the owner.

While 5dive or the AI provider is unreachable (DIVE-10630, box report 3504),
the dispatcher stays small and does not replay old work afterwards. Each inbox
file is handled once at a time: the 15-second scan skips a file still in hand,
and a file that failed is retried on one schedule (1 s, doubling to 60 s). A
`turn/start`, `turn/steer`, `thread/start`, `thread/compact/start` or
`config/value/write` with no answer in 120 s fails, which frees the queue, and
the app-server is restarted the way a stalled turn's is (DIVE-9977). A
teammate's message (a 5dive task wake) received more than 6 hours ago is
dropped instead of run, and a teammate's `/clear` of a session that has not run
a turn yet is skipped; both leave a line in the seat's log. The owner's own
messages and resets are never dropped.

### A Codex window you open yourself is not the agent's session

The agent runs its own Codex session through this dispatcher. A `codex`
window you start yourself in a terminal on the server is a separate session:
it does not see the agent's conversation, and it does not get the agent's own
AI provider key, which lives in the agent's account profile and is loaded only
by the agent's start script. To reset the agent's session, send `/clear` in the
agent's chat, or from the server run `sudo 5dive agent send <name> /clear`.

## MCP polling fallback

Run `bun run start:mcp-fallback` and wire `server.ts` into Codex only when the
dispatcher cannot be used. This legacy path exposes five MCP tools:

- `wait_for_message` — block until the user sends a DM/group message.
- `reply` — send a new Telegram message (text, MarkdownV2, file attachments).
- `edit_message` — patch a prior bot message in place (silent, no push).
- `react` — emoji reaction on an inbound message.
- `download_attachment` — fetch a file by `file_id` into the local inbox.

## Prerequisites

- [Bun](https://bun.sh) — `curl -fsSL https://bun.sh/install | bash`
- [Codex CLI](https://github.com/openai/codex) — `npm i -g @openai/codex`
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

## Setup

**1. Install the server**

```sh
git clone https://github.com/5dive-ai/5dive-plugins
cd 5dive-plugins/plugins/telegram-codex
bun install
```

**2. Save the bot token**

```sh
mkdir -m 700 -p ~/.codex/channels/telegram
cat > ~/.codex/channels/telegram/.env <<EOF
TELEGRAM_BOT_TOKEN=123456789:AAH...
EOF
chmod 600 ~/.codex/channels/telegram/.env
```

**3. Seed the allowlist**

Two options:

**3a. Pair via the bot (recommended)**

```sh
bun pair.ts
```

The CLI prints `DM @<botname> from your Telegram account within 60s to
pair...`. Send any message to your bot from the Telegram account you
want allowed. The CLI captures your user_id, writes
`~/.codex/channels/telegram/access.json`, and replies "✅ paired" in
the chat.

Re-run anytime to add another user to the allowlist. Conflicts with a
running Codex MCP server (one getUpdates consumer per token) — stop
Codex first, pair, then restart.

**3b. Hand-write access.json**

```json
{
  "allowFrom": ["123456789"],
  "groups": {
    "-1001234567890": { "requireMention": false, "allowFrom": [] }
  }
}
```

- `allowFrom` — Telegram user IDs allowed to DM the bot. In a DM the
  `chat_id` equals the user ID.
- `groups` — group/supergroup chat IDs (negative) and per-group policy.
  - `requireMention: true` only routes messages that `@mention` the bot
    (or quote-reply to it).
  - `allowFrom: []` falls back to the top-level `allowFrom` list; a
    non-empty list overrides per group.

Messages from anyone not on the lists are silently dropped before they
reach `wait_for_message`. Group access can only be configured by
hand-writing access.json — the `pair.ts` CLI handles DMs only.

**4. Optional: wire the polling fallback into Codex**

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.telegram]
command = "bun"
args = ["/absolute/path/to/5dive-plugins/plugins/telegram-codex/server.ts"]
```

**5. Add the comms playbook**

Drop the contents of [`AGENTS.md`](./AGENTS.md) into your
`~/.codex/AGENTS.md` so the model knows when and how to use the tools.

**6a. (Optional) Wire the "approve risky commands from Telegram" bridge**

Codex's `PermissionRequest` hook fires every time it wants to run a command
that exceeds its current `approval_policy` / `sandbox_mode`. The
`request-permission.ts` hook in this plugin routes that prompt to your
Telegram bot — a message with **✅ allow / ❌ deny** inline buttons. Tap one
and Codex proceeds (or doesn't).

```toml
[features]
hooks = true

[[hooks.PermissionRequest]]

[[hooks.PermissionRequest.hooks]]
type = "command"
command = "bun /absolute/path/to/5dive-plugins/plugins/telegram-codex/hooks/request-permission.ts"
timeout = 180
async = false
```

Behavior notes:

- **Fail-closed.** If the MCP server isn't running (no Telegram bridge),
  or no one taps a button before the 120s default timeout, the hook
  returns `deny`. Codex's native UI then takes over — you're never
  silently auto-approved.
- The MCP server must be live for the bridge to work. In practice this
  means Codex must have called at least one telegram tool earlier in the
  session (the MCP server lazy-spawns). For one-shot Codex runs where
  the very first action is privileged, the bridge will fall through to
  Codex's native UI.
- **Hook trust gate.** On the first session after wiring this hook,
  Codex shows a one-time "Hook needs review" TUI prompt. Press `2` (or
  `t`) to trust. Codex persists the decision in `[hooks.state]` of the
  config.
- **Override timeout** with `CODEX_TG_APPROVAL_TIMEOUT_MS` env (range
  5000–600000).
- **Bypass entirely** with `CODEX_TG_APPROVAL_DISABLED=1` env — useful
  for unattended runs where you want Codex's own approval policy to be
  authoritative without going to Telegram.

This is useless if your `approval_policy = "never"` / `sandbox_mode =
"danger-full-access"`. The bridge only matters when Codex actually
needs to ask.

**6b. (Optional) Wire the "turn complete" ping**

To get a Telegram ping every time Codex finishes a turn, add the `Stop`
hook to `~/.codex/config.toml`:

```toml
[features]
hooks = true

[[hooks.Stop]]

[[hooks.Stop.hooks]]
type = "command"
command = "bun /absolute/path/to/5dive-plugins/plugins/telegram-codex/hooks/notify-stop.ts"
async = false
```

Codex 0.134 doesn't support `async = true` — keep it sync. The hook
fires once per Codex turn and runs in under a second.

Override the message text per-session with `CODEX_NOTIFY_TEXT=...`;
silence pings entirely with `CODEX_NOTIFY_DISABLED=1` (useful when
you're already talking to the bot via `wait_for_message`/`reply` and
the Stop ping would be duplicate).

**7. Run the dispatcher**

```sh
bun start
```

DM your bot. The channel adapter submits the message directly to app-server and
routes streamed agent messages back. No model-owned listen loop is involved.

## Compatibility

The dispatcher checks the pair before it starts anything. `codex --version`
below the floor is refused by name — written to `health.json` as the bridge's
failure cause and to `lifecycle.log` — instead of surfacing as an app-server
exit code that a supervisor restarts forever.

| Component | Supported | Notes |
| --- | --- | --- |
| Codex CLI (dispatcher) | **>= 0.136.0**; tested through 0.156.1 | 0.135.0 and older reject `app-server --stdio` (measured on 0.100–0.135). Newer than the tested range is allowed and recorded as untested. |
| Codex CLI (MCP fallback) | any release with MCP servers + hooks | `server.ts` never starts app-server. |
| Dispatcher state (`state.json`) | schema 1; files with no `schema` migrate in place | Idempotent. A file from a newer bridge, or one that does not parse, is moved to `state.json.quarantined-<ms>` and the next turn says the earlier conversation is not in context. |
| Health handshake (`health.json`) | schema 1 | 5dive's reader reports a schema it does not know as unreadable and never guesses. The `codex` block is optional, so it is not a schema bump. |
| npm package (`@5dive/telegram-codex-mcp`) | 0.5.7 is the newest published | `.mcp.json` pins it for the Codex plugin install. The dispatcher is not in that package. |

`CODEX_DISPATCHER_ALLOW_UNSUPPORTED=1` bypasses the floor for a deliberate
canary. Do not set it on a seat: below the floor app-server exits before the
first request.

## Upgrade, canary and rollback

5dive boxes run the dispatcher from `/usr/local/lib/5dive/telegram-codex`.
`install.sh --upgrade` copies this directory from the `main` branch, so merging
here reaches every box at its next upgrade. To take a change onto one box
first, use `release.sh`:

```sh
# 1. stage the candidate with its dependencies
cp -a plugins/telegram-codex /tmp/tcx-candidate
(cd /tmp/tcx-candidate && bun install --production)

# 2. preflight as the seat user: its Codex, its saved state; starts nothing
sudo -u agent-codex -H env CODEX_BIN=$(command -v codex) \
  bash /tmp/tcx-candidate/release.sh check /tmp/tcx-candidate

# 3. make it live (the old tree is kept), then restart ONE seat and watch it
sudo bash /tmp/tcx-candidate/release.sh promote /tmp/tcx-candidate
sudo 5dive agent restart codex
cat /home/agent-codex/.codex/channels/dispatcher/health.json   # bridgeVersion, codex, bound

# 4. if it misbehaves: swap back and restart
sudo bash /usr/local/lib/5dive/telegram-codex/release.sh rollback
sudo 5dive agent restart codex
```

`check` prints one JSON line (`ok`, `codex`, `state`) and exits 1 on an
unsupported pair. `promote` runs the same check and changes nothing when it
fails. `rollback` swaps the live tree with the previous one, so running it again
rolls forward. State stays compatible in both directions: a pre-0.5.20 bridge
ignores the `schema` field, and a newer schema is quarantined, not misread.
A box-local rollback lasts until that box's next `install.sh --upgrade`.
Rolling back the whole fleet means reverting on `main`.

## Differences from the Claude Code build

| Concern               | `telegram/` (Claude Code)              | `telegram-codex/` (this)         |
| --------------------- | -------------------------------------- | -------------------------------- |
| Inbound delivery      | `claude/channel` JSON-RPC notification | app-server `turn/start` / `turn/steer` (MCP polling fallback retained) |
| Permission relay      | `claude/channel/permission` protocol   | `PermissionRequest` hook + buttons; dispatcher approval requests use the same buttons |
| Slash commands        | `/telegram:configure`, `:access`, …    | bot-side menu (`/help` `/status` `/context` `/stop` `/restart` `/clear` `/agents` `/tasks` `/task` `/org` `/model` `/effort` `/usage` `/account` `/ping` `/start`) |
| Lifecycle hooks       | PreToolUse, Stop, etc.                 | `Stop` hook ships in `hooks/`    |
| State dir             | `~/.claude/channels/telegram/`         | `~/.codex/channels/telegram/`    |
| Pairing flow          | code via DM → `/telegram:access pair`  | `bun pair.ts` standalone CLI     |

A fifth runtime, [`telegram-opencode`](../telegram-opencode), is **not** in this
family: opencode ships a headless HTTP server, so its bridge is a long-running
relay (no `wait_for_message`, no watchdog, no hooks) rather than an MCP server.

## Roadmap

- v0.1.0 — outbound + blocking inbound, preconfigured allowlist
- v0.1.1 — `Stop` hook for "turn complete" Telegram ping
- v0.1.2 — pairing CLI (`bun pair.ts`) for one-shot user-id capture
- v0.1.3 — approval-mode bridge: `PermissionRequest` → Telegram buttons
- v0.1.4 — bot slash commands (`/help`, `/status`, `/ping`) + setMyCommands menu; wait_for_message capped at 90s to stay inside Codex's MCP-call timeout
- v0.1.5 — `reply` chunks text >4000 chars across multiple Telegram messages (paragraph→line→word→hard cut), so long Codex outputs no longer fail with 400 Bad Request
- v0.1.6 — Stop hook suppresses the "turn complete" ping when Codex sent a `reply` within the last 30s (the user already knows). Override via `CODEX_NOTIFY_SUPPRESS_MS` env (0 disables suppression)
- v0.1.7 — typing indicator (re-sends `sendChatAction` every 4s between `wait_for_message` and `reply`, with a 5min ceiling) so a thinking Codex looks different from a hung one
- v0.1.8 — silence watchdog `PreToolUse` hook — pings "🟡 still working — N tool calls in, Xs since last reply" when Codex has been silent past `CODEX_SILENCE_WATCHDOG_MS` (default 120000). Single ping per silence window — the hook resets its own clock so spam is impossible.
- v0.1.9 — `Notification` hook relays error-flavored notifications (rate limit, API failure, timeout) to Telegram with a `⚠️ codex: …` prefix. Relay-all override via `CODEX_NOTIFY_RELAY_ALL=1`; disable via `CODEX_NOTIFY_RELAY_DISABLED=1`
- v0.1.10 — `/stop` bot command sends Ctrl-C via tmux to interrupt the current Codex turn; `/restart` invokes `sudo 5dive agent restart <name>` so the systemd unit respawns the session in ~2s. Both gated on allowFrom
- v0.1.11 — `/agents` lists sibling 5dive agents on the host (active/inactive, type, channel, marks self). Wraps `sudo 5dive agent list --json`
- v0.2.0 — configurable knobs in `access.json`: `ackReaction` (emoji on every inbound, off by default), `textChunkLimit` (override the 4000-char chunker cap, range 500–4096), `dmPolicy` (allowlist/static — reserved for forward parity)
- v0.2.1 — `notify-user` skill (`skills/notify-user/SKILL.md`) — Codex-adapted comms playbook covering cadence, the wait_for_message loop, files/images/reactions, the approval bridge, and security. Description trimmed under Codex's 1024-char SKILL.md limit.
- v0.2.2 — quieter user-facing pings: silence-watchdog now says `⏳ still working…` instead of dumping `N tool calls in, Xs since last reply` (telemetry read like debug output). `notification-relay` drops transient `RetryState` payloads and, when the upstream hands us a Rust `Debug`-formatted `SessionNotification { ... }` blob, extracts the inner `reason:` field instead of forwarding the whole struct.
- v0.2.3 — silence-watchdog backoff: first ping in a silence stretch trips at the base threshold (default 2 min); the 2nd ping needs ~20 min of additional silence, the 3rd+ needs ~30 min (cap). A real `reply` resets the counter. Stops the "⏳ still working…" message from feeling like a 2-minute heartbeat during long silent runs.
- v0.2.4 — `PLUGIN_VERSION` now reads from `package.json` at startup instead of a hardcoded const, so `/ping` / `/status` / `setMyCommands` report the actual shipped version. Previous PATCH bumps shipped the code but `/status` kept showing `0.2.1`.
- v0.2.5 — silence-watchdog base default raised from 2 min → 10 min. With backoff (1× / 10× / 15×), the cadence on a truly silent run is now ~10 min, then +100 min, then +150 min cap — far less surprise during normal back-and-forth where the user just sent a slash command 2 minutes ago. Override via `CODEX_SILENCE_WATCHDOG_MS` as before.
- v0.2.6 — silence-watchdog is now **off by default**. With `notify-user` auto-seeded, the agent already acks + edits progress updates; the watchdog ping was a redundant heartbeat that just felt like noise. Opt back in with `CODEX_SILENCE_WATCHDOG_ENABLED=1`.
- v0.2.7–v0.5.12 — kept in lockstep with the Claude `telegram` build (inbox, gate cards, task buttons, single-flight poller, `/model`). `TODO.md` and the git history have the per-release detail.
- DIVE-3960 — the primary entrypoint is the app-server dispatcher (`bun start`), and MCP polling becomes the fallback.
- DIVE-3964 — `health.json` handshake: bound/listening, last inbound and outbound, queue depth and a named failure cause, refreshed every 15s.
- v0.5.13 — DIVE-3965: a clean stop and a crash are different sentences in the chat. Recovery context rides the next turn.
- v0.5.20 — DIVE-3969: compatibility handshake. Codex below 0.136.0 is refused by name, `state.json` is versioned with idempotent migration and quarantine, `bun dispatcher.ts --check` preflights a tree, `release.sh` does canary, promote and rollback, and CI checks the packaged file list, versions and documented commands.
- v0.5.21 — DIVE-4924: a model switch applies to the EXISTING conversation. The dispatcher reads the seat model/effort via app-server `config/read` and passes them to `thread/resume` and every `turn/start`; `health.json` records the thread's actual model and `/status` prints a `conversation:` line when it differs from the config.
- v0.5.22 — DIVE-5447: the pinned needs-you banner is off unless the seat sets `TELEGRAM_NEEDS_BANNER=1`. With it off, the bridge unpins and relabels every banner it pinned earlier (from `needs-banner.json`) once at startup and empties the store; gate alerts and `/inbox` are unchanged.
- v0.5.23 — DIVE-5490: no lone 🎙 before a voice note. When every attached file is audio and the text is emoji-only, the reply sends the files alone; `text` may be empty when files are attached (a files-only send, which the transport guard used to refuse).
- v0.5.24 — DIVE-5502: `/context` (size, last call's cached share, Compact and Fresh session buttons) and `/clear` on the dispatcher path. Inbox `control` verbs `compact` and `new-session`, advertised in `health.json`; one `usage.jsonl` line per model call.
- v0.5.25 — DIVE-5502: `/effort` (buttons; applies from the next turn, no restart), `/usage` (OpenAI's 5h and weekly windows, kept apart from session token counts) and read-only `/account` (Codex sign-in and the 5dive account binding) on the dispatcher path. Inbox verbs `set-effort`, `usage`, `account` run at once, even mid-turn; `health.json` carries the last `rateLimits` report.
- v0.5.26 — DIVE-5504: dispatcher approvals as Telegram buttons. The four app-server approval requests are asked through `permissions/req-<id>.json` (the hook's handshake) in the turn's chat; the tap resumes the JSON-RPC request with the tapper named; a timeout or a missing adapter declines with the reason, and a late tap is refused.
- v0.5.27 — DIVE-5504: auto-attach. A file a reply names (dispatcher outbox and MCP `reply`) is attached through `autoattach.ts` (Claude's DIVE-4280 rules; the fork adds `.codex` to the denied folders), once per turn on the dispatcher path; explicit `[[5dive-attachment:…]]` files now pass the same exclusions; the receipt is the `reply` result and the bridge log.
- v0.5.28 — DIVE-5504: `recent_messages` (Claude's `msglog.ts`, byte-identical) over a per-chat rolling log of inbound messages and replies; on the dispatcher path a thread-lost recovery turn carries the chat's last messages (12 rows / ~4k chars), read through the sink's `transcript`.
- v0.5.29 — DIVE-5504: sticky progress on the dispatcher path. The dispatcher publishes `progress` (per tool step, at most every 3s) and `progress-done` events for Telegram turns and marks messages `notify: false` except the turn's last (by `phase`, else held to the next message or turn end); the adapter (`progress.ts`) shows one silent ack after 8s, edits it, and closes it with the summary.
- v0.5.30 — DIVE-5505: attachments on the dispatcher path. That model has no MCP tools, so `download_attachment` was unreachable and a voice note arrived as a bare `(voice message)`. The bridge now downloads every inbound voice, audio, document, video or sticker into the inbox, and the turn text carries `[attachment_kind=… attachment_file_id=… attachment_size=… attachment_mime=… attachment_name=… attachment_path=…]` (`inbound-media.ts`). Voice and audio are also run through `5dive-transcribe` (`TELEGRAM_CODEX_TRANSCRIBE_BIN`, timeout `TELEGRAM_CODEX_TRANSCRIBE_TIMEOUT_MS` plus the note's length since v0.5.33), giving `(voice message) <transcript>`. If transcription fails or the binary is missing, the turn keeps the meta line and the reason. Also: `/status` with no model in config.toml (after `agent switch`) prints `model: <live> (default)` and no false "differs from the configured model" line. On a dispatcher seat, `last activity` and working/listening are no longer stuck on "none", because the dispatcher path stamps `dispatch-inbound.stamp` and `dispatch-reply.stamp`. Those are separate from the Stop hook's pair, so it does not start pinging.
- v0.5.32 — Plain-text replies drop Markdown: a Telegram message sent with no `parse_mode` showed Codex's `**bold**`, `# headings`, `` `code` `` and `[text](url)` literally. The dispatcher outbox, MCP `reply` and `edit_message` (format `text`) now send the words only (`plain-text.ts`); `markdownv2` is untouched, and fenced blocks keep their contents.
- v0.5.31 — DIVE-5508: on a dispatcher seat "typing…" starts when the inbound is handed to the dispatcher (it never calls `wait_for_message`, where the pane path starts it), restarts when a queued turn starts, and stops when the turn's answer (outbox `notify !== false`) or `progress-done` lands; 5-minute ceiling kept. A Telegram turn's `commentary` is now progress: it edits the sticky ack (one line, clamped to 280 chars) instead of becoming its own message, so the chat gets the ack plus one answer; a turn that only wrote commentary gets its last commentary as the answer, and a commentary carrying an attachment directive still goes as a silent message. `.ogg`/`.oga`/`.opus` files go through `sendVoice` (a voice note, not a file), falling back to `sendDocument` if Telegram refuses, on both the dispatcher outbox and MCP `reply`.
- v0.5.33 — DIVE-5779: a voice note over about 5 minutes is heard on a dispatcher seat. The bridge killed `5dive-transcribe` at a fixed 120s, although the binary itself waits 120s plus the note's length on local whisper (DIVE-5750) and may then fall back to OpenRouter. The bridge's kill is now `TELEGRAM_CODEX_TRANSCRIBE_TIMEOUT_MS` (default 600s, up from 120s) plus the note's length as Telegram reports it, so it only catches a hung binary and never cuts a working one short.
- v0.5.35 — DIVE-5918: a thread whose rollout is over 200 MB (`ROLLOUT_RESUME_CAP_BYTES`) is not resumed at boot, because `thread/resume` loads it whole and a 1.06 GB one OOM-killed the dispatcher on every start. The dispatcher receipts it (`rollout too large to resume (<size>)`), starts a fresh thread with the handoff line, and owes the person one `notice`: published at boot on an interrupted turn's chat, else on the next non-agent turn's route. At a turn boundary a rollout over 100 MB (`ROLLOUT_ROTATE_BYTES`) rotates the same way, so the boot cap is a backstop; a failed `thread/start` there keeps the old thread. Rollouts are found under `$CODEX_HOME/sessions/YYYY/MM/DD/` by thread id (`rollout.ts`); one not found resumes as before.
- v0.5.36 — DIVE-6579: a dispatcher seat answers a Telegram voice note by voice. The model never sees a reply tool, so its answer to a voice note went as text only unless it ran `5dive-speak` itself. The bridge now marks a voice note's dispatcher route `voice: true`; the dispatcher echoes the route on every outbox file, and the bridge speaks the turn's answer (`notify !== false`, kind `message`) with `5dive-speak` (`TELEGRAM_CODEX_SPEAK`) after the text, as a voice note (`voice-reply.ts`). Commentary, errors and a reply that already carries a voice note are not spoken; voice replies switched off (exit 3) sends text only; a note that fails is logged and the text has gone. On a dashboard route with no ack, the dispatcher now sets `notify` from the message's phase, so the dashboard adapter (0.5.3) voices the answer and not the commentary.
- v0.5.37 — DIVE-6963: a question with set answers names the agent's own pick first. The `AGENTS.md` comms rule now says the line before the numbered list (each line a tap button) gives the answer the agent would choose and why in a few words, and lists it first; "no preference" only when it is a matter of taste only the person has. Same rule as telegram 0.5.116.
- v0.5.38 — DIVE-6988: a yes/no question that quotes another question gets its Yes/No buttons. A '?' inside quotes ("…", “…”, «…», `…`, '…') no longer counts, so `ask "what first?" before the card. Mock it?` reads as one question. Same `tna.ts` as telegram 0.5.118.
- v0.5.39 — DIVE-6995: a numbered choice whose only cue is the pick line («Советую первый.», "I recommend the first.") gets its option buttons. The cue now also counts recommend/suggest/go with and the ru pick words (советую, рекомендую, предлагаю, выбираем/выбрать, вариант, какой); a numbered step list with none of them still gets no buttons. Same `tna.ts` as telegram 0.5.120.
- v0.5.40 — DIVE-7032: the agent marks its pick with a ⭐ at the start of the line (`1. ⭐ …`) and that option's button keeps the star, like a gate keyboard's recommendation. The star is not part of the tapped answer and does not count toward the 90-character limit; a second star is dropped. AGENTS.md says so. Same `tna.ts` as telegram 0.5.121.
- v0.5.41 — DIVE-7061: a ⭐ on an option makes the list a choice by itself, so a pick line with no cue word ("I'd keep 22, because …") still gets buttons; a step list with no ⭐ and no cue still gets none. Same `tna.ts` as telegram 0.5.122.
- v0.5.42 — DIVE-7286: an option longer than 90 characters no longer costs the list its buttons; its button text is cut and a tap still sends the full line. Same `tna.ts` as telegram 0.5.125.
- v0.5.43 — DIVE-7321: a numbered list inside a ``` code block (a draft to copy) no longer gets option buttons; a real list outside the block still does. Same `tna.ts` as telegram 0.5.126.
- v0.5.44 — DIVE-7478: the box greets the owner the moment the bot is connected, before this bridge polls (`5dive agent _tg_connect_greet`), and records each chat it greeted in `connect-greeted.json` in the state dir. A `/start` queued meanwhile gets no second hello from this bridge for that chat (same bot, within 10 minutes); any other chat, a later `/start` or a new bot is answered as before. Same hold as telegram 0.5.129.
- v0.5.46 — DIVE-7559: local-only mode (`/etc/5dive/local-only` exists): the stop, notification-relay and silence-watchdog hooks send no Telegram notice. Absent = unchanged.
- v0.5.47 — DIVE-7730: a chat attachment that is not a picture (png, jpg, gif, webp, bmp) goes to the model as a text line with its path, not as an image, so the agent opens it with its own tools.
- v0.5.48 — DIVE-7811: a chat reply over 70 words is not sent. The Telegram reply and edit tools refuse it with the same cut-it error as Claude Code (same `replycap.ts`), and the web chat dispatcher holds a long answer, asks the agent to cut it and sends only the rewrite (after 2 tries the last version goes as written). `FIVEDIVE_REPLY_MAX_WORDS` overrides; 0 turns it off.
- v0.5.49 — DIVE-7825: a Telegram poll that gets no answer is cut off at its 30 s window plus 15 s and retried, instead of waiting the client's 500 s default (after a Telegram outage the channel went deaf for ~8 min with no log line). Each failure writes one stderr line (then at most one a minute), the first success after it says so, and every completed poll touches `bot.lastpoll` in the state dir, which `5dive liveness` reads to report a stalled poll. Uploads keep the long timeout. Same `pollguard.ts` as telegram 0.5.136.
- v0.5.55 — DIVE-9316: a turn cut off by a transient error (a dropped response stream, a 5xx, a timeout) before it answered runs the same message again, ahead of the queue, with a one-line "you were cut off, continue" preface; at most 2 re-runs, then the error goes out as before. A chat sees "🔁 Connection dropped, retrying" on the ack instead of an error. A usage limit, a context overflow or a refusal is never re-run, and a turn that already sent its final answer is never re-run. The newest failed turn is kept in `health.json` as `lastTurnError` (cleared by the next completed turn), so the host can tell a seat whose work was cut off from a busy one; a teammate turn's failure is also written to the log.
- v0.5.56 — DIVE-9622: a `set-model` control (the inbox message carries `model`) sets a model for this session only: every later turn runs on it, config.toml is never written, and `default`, the seat's own model or a restart goes back to the seat's model. 5dive's Auto model uses it to run a simple task on a lighter model. A plan that refuses the override drops it and answers on the seat's model. `health.json` shows it as `modelOverride`.
- v0.5.58 — DIVE-9629: Telegram controls on a dispatcher seat. /stop interrupts the running turn through the app-server (`turn/interrupt`) and says "✋ Stopped" instead of sending Ctrl-C into the pane, which killed the bridge there. /model shows a button per model the account's own `model/list` offers (read once per start, `models` in health.json); a tap or `/model <id>` writes the seat's model to config.toml and applies from the next turn, no restart (`pick-model` control, replaces any Auto model override). /account shows a button per account holding a Codex sign-in; a tap runs `5dive agent set-account`, which restarts the seat on it. At a usage limit the message is held, not dropped: the owner hears when the plan resets, it runs again a minute after, and a message sent meanwhile joins the hold; /stop cancels it; the hold survives a restart (`limitHold` in health.json). When another Codex account on the box has room, the notice carries «Switch to <account>»; the tap switches and the new start runs the held message at once. New /heartbeat and /digest, as on Claude seats.
- v0.5.59 — DIVE-9627: the owner's buttons work on Codex. Browser Approve/Decline and «Connect <site>», knock Allow/Admin/No, access Allow/No, the council veto and ballot, the /task card's gate answer, «Answer this gate» and ⏰ Wake now, and «clear all recommended» are each answered by the bridge (`owner-taps.ts`) instead of spinning. A typed «DIVE-N approved» in the owner's DM clears that gate. New `access_request` tool (the owner's tap applies it, including Telegram's pick-a-person button) and `access` / `configure` skills. The tap logic is the Claude plugin's, copied byte for byte.
- v0.5.60 — DIVE-9623: four things the Claude Code bridge did that this one did not. A tap on a button the bridge does not own (a keyboard the agent sent itself) reaches the agent as `[callback_query data=…]` and the tapper's spinner stops; a tap on one of 5dive's own buttons, which can carry a one-time code, is answered with a toast and never handed to the agent. A round video note is handled like a video. A photo whose download failed no longer arrives as a bare "(photo)": on the dispatcher path the bridge retries once and, if that fails too, the turn names the reason and the file id; on the MCP path the inbound carries `attachment_error` and the file id for `download_attachment`. A permission prompt goes to every allowlisted owner DM, not only the first; the first answer wins, a later tap says it was already answered, and every copy shows who decided.
- v0.5.62 — DIVE-9628: a chat message reaches the model with a `<telegram …>` line saying who sent it (user, name, `sender_role` owner/guest/member), its message id, and what it replies to, forwards or quotes (shared `replyctx.ts`). Groups work as on Claude: called by @mention, a reply, the agent's name, the app's "Also answers to" names or `mentionPatterns`; untagged lines are kept in a group log and shown before the next call; a non-owner's words are fenced as untrusted; "owner only" (`groupsOwnerOnly`) and the bot-loop guard apply; an owner's add lets the group in at once with a hello. The first paired user is recorded as the owner (`owners`). Answers go out formatted (Markdown as Telegram HTML, plain text if Telegram refuses it), quote the message they answer in a group or when the chat moved on, and the model can add `[[react:👍]]` or start with `[[edit]]` to replace its last message.
- v0.5.63 — DIVE-9646: the bridge records the sender's Telegram language (`lite-lang` in the channel state dir) on every allowed inbound, as the Claude telegram plugin does, so the box's transcriber hears a voice note in that language instead of guessing.
- v0.5.64 — DIVE-9659: the partner-client bot. `TELEGRAM_PROFILE=lite` in the channel's `.env` (set by `5dive agent config <name> set telegram.profile=lite`) makes the bot a client's: the menu is the lite commands (start, usage, account, help, stop, status, restart, clear) in English and ru, and every other command answers /help. A stranger is told to ask the owner, never given a pairing code. Typed gate answers (including "approve all" and "approve 5", which now go to the model as ordinary text), the needs-you banner and the /task view are off. The dispatcher's own lines (progress ack, model and session notices, failure detail) become the typing indicator or one plain line, and the detail goes to `ops-failures.jsonl`. The thread is told the client rules (no emoji, never a word about the platform, buttons for set answers). Only the exact value `lite` selects it; anything else is the default bot, unchanged.
- v0.5.65 — DIVE-9658: Discord on Codex. `channels=discord` runs `discord/adapter.ts` under the dispatcher (no discord.js: Bun's WebSocket for the gateway, fetch for REST). A DM from someone on `~/.codex/channels/discord/access.json`'s allowlist, or a mention in a channel listed under `groups`, becomes a turn; the answer goes back to the same conversation, split at 2000 characters, files attached. A stranger's DM gets a pairing code that `5dive agent pair` approves, the same file and shape the official Claude plugin keeps. The bot needs the Message Content intent on; without it the adapter exits with that sentence.
- v0.5.66 — DIVE-9940: the `react` tool description says a reaction is only for a message that needs no reply (an ok, a thanks, a tap already handled); a question or request gets words. Same wording as the Claude telegram plugin 0.5.151. No behaviour change.
- v0.5.67 — DIVE-9977: a turn that started and then went silent (no item, no delta, no approval waiting) for 5 minutes is interrupted (30 minutes when an item such as a tool call is still open). The chat hears one line, "Codex stopped responding to this message, so I cancelled it", and the next queued message runs. If the app-server does not end the turn within a minute of the interrupt, the dispatcher releases it, saves the queue and exits so the run-loop restarts the app-server. A reply rewrite (the cut-it turn after an over-cap reply) that stalls or fails sends the original reply as written instead of silence. Box report 2302: the rewrite turn started, then nothing, and three owner messages stayed queued.
- v0.5.68 — DIVE-10411: `/login` runs the sign-in steps (start, poll, submit, cancel) through sudo first, so the link arrives on a standard seat; a failed sign-in replies "Login failed: <reason>" instead of the generic timeout (shared `loginfail.ts`).
- v0.5.69 — DIVE-10412: after a `/login` sign-in, the agent says it worked once it is back on the new login (the sign-in restart used to cut the confirmation off; shared `loginconfirm.ts`).
- v0.5.70 — DIVE-10452: /goal (Codex's own goal: set, status, pause, resume, clear), /checkpoint + /resume (go back to a saved session), /update (newest bridge, then restart), a «More» button on permission prompts, and a guard that refuses a long foreground wait loop so the owner's messages are not stuck behind it.
- v0.5.71 — DIVE-10585: an agent moved to its own AI provider no longer stops when its conversation gets long. Codex keeps a conversation on the provider it started on, so the old one kept using the old OpenAI sign-in; the agent now starts a fresh conversation on its provider (the old one is saved, memory and tasks stay).
- v0.5.72 — DIVE-10587: the agent's saved state is always valid JSON, so standard tools such as jq can read it. A message cut short in the middle of an emoji used to leave half of it in the file.
- v0.5.73 — DIVE-10630: a Codex agent no longer piles up memory and CPU while 5dive's servers are unreachable, and old task wakes and resets no longer replay after a restart. The guide now explains that a Codex window you open yourself is not the agent's session.
- v0.5.75 — DIVE-10819: only the owner can stop, clear or restart the agent, switch its model, effort or account, or answer its gates and rows. A guest the owner let into the chat gets «Only the owner can do that.» and nothing happens; /help, /status, /usage, /tasks and the like stay open.
- v0.5.74 — DIVE-10767: the Undo, Keep and Turn on buttons on Root's security cards work. Undo lifts a block Root made, Keep lets it stay, Turn on lets Root use a protection step he asked for. Only the owner's tap counts, and each button carries its own one-time code.
- v0.5.76 — DIVE-11011: a Telegram message the agent skips is now logged with the reason (who sent it and why, never the text), and a stray «yes abcde» only answers a permission request when that request is actually waiting.
- v0.5.77 — DIVE-11019: the Apply button on a fix Root offers works. One tap from the owner applies exactly that fix (one address, port, user or key), and it stays until the owner taps Undo. Only the owner's tap counts, and each button carries its own one-time code.
- v0.5.78 — DIVE-11054: when a gate is sent to a named person who is a guest of this bot, that person can answer it with its button or by typing «DIVE-N yes». Any other guest is still refused.
- v0.5.79 — DIVE-11119: when another program takes this bot's messages, the log no longer blames another agent's Telegram bridge on the same server; it names only bridges of this agent, and lists the others apart as not checked.
- v0.5.80 — DIVE-11195: Yes/No buttons also appear when a link, a file name or a sentence or two follows the question.
- v0.5.81 — DIVE-11508: a command asking for a timeout over 120 s is refused, so the owner's messages are not stuck behind it. Codex 0.153.3 does not tell the hook the timeout, so on that version only the wait-loop check acts.
- v0.5.83 — DIVE-11455: a condition with an instruction after it ("Lost a phone? Remove it under …") no longer gets Yes/No buttons.
- v0.5.84 — DIVE-11509: a plan message ("yes, or what should I change?") gets Yes and Change something; its numbered checklist is no longer the buttons.
- v0.5.85 — DIVE-11822: someone new who writes to the bot is put in front of the owner (the app's Team tab and an Allow / Admin / No card) and told so in their language. The pairing code stays for a bot nobody is paired with yet, and for any request that could not be filed.
- v0.5.87 — DIVE-11974: a bot the owner listed by name is heard in a group that answers only its owner or a few people, and its username matches in any case.
- v0.5.88 — DIVE-12251: a message that waits behind other work gets one silent line after 20 seconds, with «Answer me now» to pause the work, get the answer and let it go on. Off unless the host names the agent in `/etc/5dive/busy-reply`.
- v0.5.86 — DIVE-11877: after a tap on a council vote's Stop button the message says what happened in plain words, a late or failed tap included (`stopTapText()`, council.ts byte copy).
- v0.5.54 — DIVE-8896: a 409 from a second getUpdates consumer on the bot token no longer counts as a completed poll. `bot.lastpoll` stays put, the log says another process is polling the token and names the local pollers it sees, and `bot.conflict` records the deaf window until the first good poll clears it. Same `pollguard.ts` as telegram 0.5.146.
- v0.5.53 — DIVE-8464: channel plugins as adapters. `CODEX_DISPATCHER_PLUGIN_ADAPTERS` (JSON name → absolute entry) starts each named channel beside Telegram and the dashboard, and its name becomes an accepted inbox source; Teams defaults to the sibling `../teams/codex-adapter.ts`. The outbox dir for a source is made on first publish.
- v0.5.52 — DIVE-8462: a plan refusal of the seat model switches the seat to the first model the account lists that it allows (written to `config.toml`), tells the chat once, and answers the same message on it. Box report: a partner client's Codex hire on a ChatGPT plan without Sol failed every turn.
- v0.5.51 — DIVE-8414: a Codex lead woken by a teammate can reach its owner. A teammate turn starts with a `[5dive teammate]` line; a message carrying `[[5dive-to-owner]]` goes to the owner's chat with its files (paired owner from `access.json`, else the last private Telegram chat served, else the last dashboard chat; kept in `state.json` `lastChats`). The thread instructions no longer say every answer is routed back. Box reports 958/960: before, the lead's answer to the owner went only to the dispatcher's stdout.
- v0.5.50 — DIVE-8328: a file in a dispatcher answer that Telegram refuses no longer re-sends the answer's text forever. The text goes once; each file is tried on its own; a picture `sendPhoto` refuses (e.g. a tall screenshot) goes again as a document; a file that still fails costs one "couldn't send <name>: <reason>" line. An explicit `[[5dive-attachment:…]]` obeys the 50 MB cap ("too large to send"). An over-cap answer's rewrite keeps the held answer's files. The model's next turn on that chat starts with `[5dive attachments] sent … · not sent: …` (`outbox-send.ts`).
- v0.5.45 — DIVE-7506: a one-time browser viewer link in any send keeps its copy-only code span and previews off, and gets an "Open the browser" inline URL button under the message (one tap; Telegram never previews a URL button, so the tap spends the ticket). A reply keyboard, a path-only link or a raw-IP/http link keeps the code span alone. Same guard as telegram 0.5.130.
- v0.5.34 — DIVE-5894: a channel adapter that exits no longer takes the dispatcher down. It is respawned after 5s, doubling up to 10 minutes (a run that lasted 10 minutes starts the count over), while the dispatcher keeps serving its inbox and other channels; `health.json` names the channel that is down. Before, one dead adapter (the dashboard one, on every standard seat after DIVE-5690) stopped the inbox and the run-loop restarted the whole dispatcher every 5 minutes. The dashboard adapter (dashboard 0.4.5) reaches the control plane through the CLI's root relay on a seat that cannot read the box token.
