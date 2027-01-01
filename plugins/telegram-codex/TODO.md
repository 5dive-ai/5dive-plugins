# telegram-codex roadmap

Parity with `plugins/telegram/` (the Claude Code build) is the goal. Items
ordered by UX criticality unless noted.

## Up next

## Still open

- `/account` switching from Telegram. 0.5.25 is read-only: switching runs
  `5dive agent set-account` (a restart, and a sudo verb on standard seats that
  needs the Claude plugin's `_self_account` gating, DIVE-5220/5367). Port that
  gating before offering buttons.
- Republish `@5dive/telegram-codex-mcp` on npm. 0.5.7 is the newest published
  version, and `.mcp.json` pins it for the Codex plugin install. Publishing
  needs the npm credential.
- 5dive's `install.sh` extracts `CODEX_PLUGIN_TARBALL` under a
  `5dive-plugins-main/` prefix, so pinning the tarball to a commit does not
  work. A fleet-wide rollback is therefore a revert on `main`. See the README
  "Upgrade, canary and rollback" section.
- 5dive's health reader does not show the handshake's new `codex` block
  (version, tested) yet.

## Won't port

These don't translate to Codex's runtime, mentioned for completeness:

- `claude/channel/permission_request` protocol — we use a hook-based
  bridge instead (shipped in v0.1.3).
- `pretool-question.ts` — blocks `AskUserQuestion` / `ExitPlanMode` in
  Claude. Codex has no equivalent tools.

## Shipped

- v0.5.39 — DIVE-6995: the pick line («Советую…», "I recommend…") is a choice cue, so the numbered list gets its buttons (shared `tna.ts`).
- v0.5.40 — DIVE-7032: a choice line that starts with ⭐ is the agent's pick; its button keeps the star, at most one per keyboard (shared `tna.ts`).
- v0.5.41 — DIVE-7061: a ⭐-marked option counts as the choice cue, so a pick line with no cue word still gets buttons (shared `tna.ts`).
- v0.5.42 — DIVE-7286: a long option gets a cut button instead of killing the keyboard; the tap sends the full line (shared `tna.ts`).
- v0.5.43 — DIVE-7321: a numbered list inside a ``` code block gets no option buttons (shared `tna.ts`).
- v0.5.44 — DIVE-7478: `/start` gets no second hello in a chat the box already greeted at connect (`connect-greeted.json`, this bot, 10 min).
- v0.5.46 — DIVE-7559: under local-only mode the notice hooks send nothing to Telegram.
- v0.5.47 — DIVE-7730: a non-picture chat attachment goes to the model as its path, not as an image.
- v0.5.48 — DIVE-7811: a chat reply over 70 words goes back to the agent to cut; only the rewrite is sent (shared `replycap.ts`).
- v0.5.49 — DIVE-7825: a Telegram poll with no answer is cut off at 45 s and retried, logged, and recorded in `bot.lastpoll` (shared `pollguard.ts`).
- v0.5.55 — DIVE-9316: a transient turn failure (stream drop / 5xx / timeout) with no answer re-runs the message (max 2); `lastTurnError` in health.json. Residual: messages steered into the cut-off turn are not re-run on their own (they are in the thread); codex has already retried the stream itself before it fails the turn.
- v0.5.56 — DIVE-9622: `set-model` control, a session-only model override (never config.toml) for 5dive's Auto model; a plan refusal of the override drops it. Residual: the override dies with the bridge process, so a restart mid-task finishes that task on the seat's model.
- v0.5.58 — DIVE-9629: /stop = `turn/interrupt`; /model and /account pickers (live model switch, no restart); usage limit holds the message and runs it after the reset, with «Switch to <account>» when another Codex account has room; /heartbeat, /digest. Residual: no /checkpoint, /resume, /goal or /update (Claude Code session features or a Claude-only refresh path); no wait-loop guard or silence watchdog hook (Codex hooks.json wires PermissionRequest only); no "More" details button on the permission prompt; a pane seat keeps Ctrl-C and the restart-to-switch /model; the hold reads the provider's reset time and does not hold when Codex gives none.
- v0.5.59 — DIVE-9627: the owner's Telegram taps work on Codex (browser Approve/Decline/Connect, knock, access Allow/No and pick-a-person, council veto/vote, /task card gate answer/resend/Wake now/clear) and a typed «DIVE-N approved» in the owner's DM clears that gate (`owner-taps.ts`). Residual: `access_request` is an MCP tool, so it works in MCP-server mode only, not on the dispatcher path (the model has no MCP tools there); the owner is `allowFrom[0]` because Codex access.json has no owners record; not yet run on a live Codex box.
- v0.5.60 — DIVE-9623: Claude Code parity: an unowned button tap reaches the agent (`[callback_query data=…]`, never one of 5dive's own nonce-bearing buttons); round video notes are handled; a failed photo download carries the reason + file id (shared `photofetch.ts`) and the dispatcher retries it once; permission prompts go to every allowlisted DM, first answer wins. Residual: prompt copy stays English-only; `/login` stays off (self-poll cred path unverified).
- v0.5.62 — DIVE-9628: sender/reply context, Claude's group handling, formatted and quoted answers, [[react:…]]/[[edit]]. Residuals: a group with an empty allowFrom still admits only paired users (Claude opens it to members); a thread resumed from before this release keeps its old instructions, so it learns [[react]]/[[edit]] at its next new session; the boot greeting and first-job reply are not ported (own row).
- v0.5.63 — DIVE-9646: the bridge records the sender's Telegram language (`lite-lang` in the channel state dir) on every allowed inbound, as the Claude telegram plugin does, so the box's transcriber hears a voice note in that language instead of guessing.
- v0.5.64 — DIVE-9659: the Telegram lite profile (`TELEGRAM_PROFILE=lite`, the partner-client bot): the eight lite commands only (every other command answers /help), no typed gate answers, no needs-you banner, no /task view, the dispatcher's operator lines replaced by the plain lite line, and the client rules in the thread's developer instructions. `lite.ts` + `local-only.ts` are byte copies of the Claude plugin's. Residual: no boot greeting / first-job reply (Claude's bootgreet + firstreply), no lite silence watchdog.
- v0.5.65 — DIVE-9658: Discord adapter (`discord/`), bundled in this plugin. Residual: inbound attachments arrive as links, not downloaded; no reactions, edits or threads; channel access is edited in access.json by hand (no `/discord:access` skill on Codex).
- v0.5.66 — DIVE-9940: `react` tool description: a reaction only when no reply is needed (wording only, from the Claude plugin 0.5.151).
- v0.5.67 — DIVE-9977: stall watchdog on the host tick (5 min silent → `turn/interrupt`; not ended 60 s later → release + app-server restart); a stalled or failed rewrite turn sends the held reply as written. Residual: why the rewrite turn stalled on report 2302 is not known (no box log); a model that thinks over 5 minutes before its first item would be cut.
- v0.5.68 — DIVE-10411: sign-in verbs sudo-first; a failed sign-in replies with its reason (shared `loginfail.ts`). Residual: a box with no sudo binary reads ENOENT as the answer and never tries plain 5dive.
- v0.5.69 — DIVE-10412: `/login`'s ✅ survives the sign-in restart via a boot-read marker (shared `loginconfirm.ts`).
- v0.5.70 — DIVE-10452: the rest of DIVE-9629's list. /goal sets Codex's own thread goal (`thread/goal/*`: status, pause, resume, clear; a goal set while idle starts a turn, and a turn Codex starts on its own for the goal is adopted and answers in the chat that set it). /checkpoint saves the dispatcher's thread; /resume reopens it with `thread/resume` at the turn boundary. /update runs the host plugin refresh and restarts only when this bridge moved. A wait-loop guard (Claude's DIVE-9613 detector, byte copy) refuses a foreground wait as a PreToolUse hook, wired from the manifest's `fivedive.codex_hooks` on dispatcher seats (needs the CLI half). «More» on the permission prompt shows the whole request. Dropped, with reason: the Claude silence-watchdog nag (it reminds the model to ack): a dispatcher seat's bridge already sends the ack and the typing/progress line itself, and 0.5.67's stall watchdog covers a silent turn. Residuals: /goal, /checkpoint and /resume need the dispatcher (a pane seat says so); a message that arrives in the instant Codex starts a goal turn may fail its own `turn/start`; not yet run on a live Codex box.
- v0.5.71 — DIVE-10585 (box report 3431): a resumed thread keeps the model_provider it was started on (codex 0.173 refuses a `modelProvider` override on `thread/resume`), so a seat moved from its ChatGPT login to its own provider ran OpenAI's remote compaction on the expired login and stopped. Boot compares `thread/resume`'s `modelProvider` with `config/read`'s `model_provider` (unset = `openai`) and, on a mismatch, receipts the thread and starts a fresh one with the usual handoff and one notice. `/resume` to a checkpoint on another provider is refused. Residual: an app-server that reports no `modelProvider` is not checked.
- v0.5.72 — DIVE-10587 (box report 3434): every text clip backs off a split surrogate pair (`clipUnits`/`clipEllipsis`), and `atomicJson` writes through `wellFormedJson` (lone surrogates in strings and keys become U+FFFD), so state.json always parses under jq. An already-broken file still loads and is rewritten clean on the next save. Residual: which clipped string reached the customer's file at column 2,419 is not proven; the write-side pass covers every one. `usage.jsonl` (numbers only) is not routed through it.
- v0.5.73 — DIVE-10630 (box reports 3504, 3505): `inboxIngester` keeps an in-flight set, so a 15 s drain or watch event never re-submits a file whose submit has not settled, and a failed file has one retry chain (1 s doubling to 60 s) instead of one more per drain. `timedRpc` fails the lock-holding app-server calls (`TIMED_RPC_METHODS`) after 120 s and calls the DIVE-9977 restart. Queue: an `agent` turn older than `STALE_AGENT_MS` (6 h, by `received_at`) is marked seen and dropped, and an `agent` `new-session` onto a thread with `state.freshThread` (started by a reset, no turn since) is skipped. README: a hand-launched `codex` TUI is a separate session without the seat's provider key. Residuals: `thread/resume` is not timed (bounded by the rollout cap); an owner's back-to-back `/clear`s still each run; `CODEX_TESTED_MAX` not bumped (arms run on fakes, not a live 0.173 app-server); the root cause of the hung call on the box (5dive API 504s/timeouts vs the provider) is not reproduced.
- v0.5.75 — DIVE-10819: `ownercmd.ts` (byte copy of the Claude plugin's) asked in `handleSlashCommand` (FULL_OWNER_ONLY_COMMANDS; `/context compact|new` asked as clear), in `liteIngest` (stop/clear/restart), at the callback router top (ownercmd.ts prefixes + `CODEX_OWNER_ONLY_TAP_RE`: `ctx:` `mdl:` `acct:` `eff:` `tgcodex:`), and before `typedRecs` and `tryGateReply`. Residual: the permission prompt is still broadcast to every allowFrom DM; a guest sees it but cannot answer it.
- v0.5.74 — DIVE-10767: `guardtap.ts` (byte copy of the Claude plugin's) handles `gu:`, `gk:` and `gon:` through `OwnerTapDeps.bare5dive` (`5dive guard …` as the seat, no sudo; the CLI crosses to root itself); `SYSTEM_TAP_RE` lists the three prefixes.
- v0.5.76 — DIVE-11011 (box report 4040): `droplog.ts` (byte copy of the Claude plugin's) gives every `gate()` drop a reason; the caller writes one rate-limited stderr line and a msglog row marked dropped (sender and reason, never the text). `groupVerdict` in `groupgate.ts` takes an optional `onDrop`. Residual: an unmentioned group message stays unlogged by design.
- v0.5.77 — DIVE-11019: `guardtap.ts` (byte copy of the Claude plugin's) routes `gfx:` to `5dive guard fix --request= --proof=` through `OwnerTapDeps.bare5dive`; `SYSTEM_TAP_RE` and the owner-only tap pattern own `gfx:`. Residual: not yet tapped on a live Codex box (the fresh-box e2e is owed to main).
- v0.5.78 — DIVE-11054 (report 4064): `ownercmd.ts` (byte copy) lets `tna:`/`gans:` past the router guard; the `tna:` handler (server.ts) and `gans:` (owner-taps.ts) ask `gateAnswerRefusal` on the live row, `tryGateReply` asks `mayAnswerGate`. Owner, or the row's `human_owner` by its `human ls` telegram id. Residual: not tapped on a live box.
- v0.5.79 — DIVE-11119 (teal-fox triage DIVE-11116): `pollguard.ts` (byte copy) splits 409 candidates by uid from `/proc/<pid>/status`; other-uid and unreadable-uid matches go to `other_bridges_token_not_checked`, never `local_rivals`. Residual: a same-uid candidate on a different token is still named (no token compare).
- v0.5.80 — DIVE-11195: `yesNoChoice()` (tna.ts byte copy) cuts links and allows a short tail after the one question. Residual: word lists are en + ru only; a tail over two sentences gets no buttons.
- v0.5.81 — DIVE-11508: a command asking for a timeout over 120 s is refused, so the owner's messages are not stuck behind it. Codex 0.153.3 does not tell the hook the timeout, so on that version only the wait-loop check acts.
- v0.5.83 — DIVE-11455: `yesNoChoice()` (tna.ts byte copy) gives no buttons for a condition with an instruction after it. Residual: word lists are en + ru only; an unlisted action verb before an instruction gets no buttons.
- v0.5.84 — DIVE-11509: `parseOptions()` (tna.ts byte copy) answers a plan message with Yes / Change something. Residual: word lists are en + ru only.
- v0.5.85 — DIVE-11822: `knockask.ts` (byte copy of telegram's) files `people knock file` on a first pairing verdict. Residual: grok, agy, pi and opencode still show the code; the person is not told when the owner says yes.
- v0.5.87 — DIVE-11974: a bot the owner listed by name is heard in a group that answers only its owner or a few people, and its username matches in any case.
- v0.5.88 — DIVE-12251: `busyline.ts` (byte copy of the Claude plugin's); `armWait`/`endWait`/`answerNow`/`queuePaused` in dispatcher-core.ts. Telegram private chats only. Residual: the app chat on a Codex seat still says nothing while a message waits behind another source's turn.
- v0.5.86 — DIVE-11877: after a tap on a council vote's Stop button the message says what happened in plain words, a late or failed tap included (`stopTapText()`, council.ts byte copy).
- v0.5.54 — DIVE-8896: a getUpdates 409 (second poller on the token) is logged and recorded in `bot.conflict`, and `bot.lastpoll` no longer moves on it (shared `pollguard.ts`).
- v0.5.53 — DIVE-8464: channel plugins as adapters (`CODEX_DISPATCHER_PLUGIN_ADAPTERS`); Teams runs on Codex seats. Residual: no `edit_message`/`ask_admin` for an adapter channel. Hooks 5dive wired are trusted at boot (`CODEX_DISPATCHER_TRUST_HOOKS`, hook-trust.ts): app-server has no hook-trust bypass and skipped them.
- v0.5.52 — DIVE-8462: plan-refused model falls back to the account's `model/list`. Residual: the pick is list order (newest first per Codex), not a price check; a seat whose config layer overrides `model` re-announces the switch after each restart.
- v0.5.51 — DIVE-8414: teammate turns are labelled; `[[5dive-to-owner]]` copies a message to the owner's chat (paired owner, else last private chat, else dashboard). Residual: an owner message from a teammate turn is not held to the chat word cap.
- v0.5.50 — DIVE-8328: a refused file never re-sends the text; photo→document fallback; 50 MB cap on explicit directives; rewrite keeps files; next-turn `[5dive attachments]` receipt (`outbox-send.ts`).
- v0.5.45 — DIVE-7506: a one-time browser viewer link keeps its code span and gets an "Open the browser" URL button under the message.
- v0.5.38 — DIVE-6988: a '?' inside quotes no longer costs a yes/no question its buttons (shared `tna.ts`).
- v0.5.37 — DIVE-6963: `AGENTS.md`: a set-answer question names the agent's pick first and lists it first ("no preference" only for taste).
- v0.5.33 — DIVE-5779: the transcriber's kill is a 600s base plus the voice note's length, not a fixed 120s.
- v0.5.36 — DIVE-6579: a voice note's answer is spoken by the bridge (route `voice: true` echoed on the outbox); dashboard messages carry `notify` by phase.
- v0.5.35 — DIVE-5918: a rollout over 200 MB is not resumed at boot (fresh thread + receipt + one notice); over 100 MB rotates at a turn boundary.
- v0.5.34 — DIVE-5894: an adapter exit is respawned with a backoff instead of killing the dispatcher.
- v0.5.32 — plain-text replies drop Markdown (lodar 2026-10-05: "it just uses markdown, but he doesn't realize that telegram doesn't support it")
- v0.5.31 — DIVE-5508: "typing…" on dispatcher seats; commentary edits the ack
  instead of arriving as a second answer; OGG replies go as voice notes.
- v0.5.30 — DIVE-5505: dispatcher-path attachments are downloaded by the
  bridge (meta + local path in the turn); voice/audio are transcribed in it.
- v0.5.29 — DIVE-5504: one silent, edited acknowledgement per Telegram turn on
  the dispatcher path and one notification (the last answer).
- v0.5.28 — DIVE-5504: `recent_messages` and the per-chat message log; a
  lost dispatcher thread's next turn carries the chat's recent transcript.
- v0.5.27 — DIVE-5504: auto-attach of named files on the dispatcher outbox and
  the MCP `reply` tool (`autoattach.ts` fork + `outbox-attach.ts`), with
  `.codex` denied and explicit directives checked too.
- v0.5.26 — DIVE-5504: Codex approval requests on the dispatcher path go to
  Telegram buttons instead of an unseen decline (`approvals.ts`); timeout and
  no-adapter stay explicit declines; the seat's approval policy is untouched.
- v0.5.25 — DIVE-5502: `/effort`, `/usage` and `/account` on the dispatcher
  path. Inbox verbs `set-effort`, `usage` and `account` run at once, even
  mid-turn: an effort change is written with `config/value/write` and applies
  from the next `turn/start`; `/usage` shows OpenAI's own windows and, apart,
  the session's token counts; `/account` shows the Codex sign-in and the 5dive
  binding. Account switching from Telegram is still a follow-up (see below).
- v0.5.24 — DIVE-5502: context controls on the dispatcher path. `/context`
  shows the session's size (from app-server token accounting), the last model
  call's input/cached/output and the call count, with Compact and Fresh session
  buttons; `/clear` starts a fresh session. Controls travel as an inbox
  `control` verb (`compact`, `new-session`) advertised in `health.json`
  `controls`, run at the turn boundary, and every model call appends one line
  to `usage.jsonl`.
- v0.5.23 — DIVE-5490: a reply whose text is emoji-only (a lone 🎙)
  with only audio files attached sends the files alone, and an empty text
  with files is a files-only send instead of a refusal.
- v0.5.22 — DIVE-5447: the pinned needs-you banner is opt-in
  (`TELEGRAM_NEEDS_BANNER=1`). Off, one boot task unpins and relabels the
  pins `needs-banner.json` remembers and empties it; gate alerts and
  `/inbox` are unchanged.
- v0.5.21 — DIVE-4924: `/model` or a `config.toml` edit plus restart now
  moves the existing conversation to the new model (history kept): the
  configured model/effort ride `thread/resume` and each `turn/start`, and
  `health.json`/`/status` report the thread's actual model.
- v0.5.20 — DIVE-3969: compatibility and rollback hardening. The dispatcher
  refuses Codex below 0.136.0 by name (measured: older app-servers reject
  `--stdio`), records the Codex version in `health.json`, versions
  `state.json` (idempotent migration; a newer or corrupt file is quarantined,
  not misread), adds `bun dispatcher.ts --check` and `release.sh`
  (check/promote/rollback). CI checks the package `files` closure, the
  manifest versions, and the commands the docs name.
- 5dive `--channels=telegram` codex provisioning (DIVE-3960/3961): codex
  seats are provisioned with the dispatcher and Telegram/dashboard adapters.
- v0.5.13 — DIVE-3965: a restart no longer loses the thread silently. A clean
  stop and a crash are different sentences in the chat, a stale thread says so,
  and the recovery context rides the NEXT turn instead of replaying the
  interrupted one. The crash-aware half now exists too: 5dive's unit gained an
  `ExecStopPost` notifier (`5dive-agent-stop-notify`), so an OOM, a SIGKILL or a
  permanent start failure is reported once, with its cause, by the only observer
  that outlives the unit.
- v0.1.0 — outbound + blocking inbound, preconfigured allowlist
- v0.1.1 — `Stop` hook for turn-complete pings
- v0.1.2 — `bun pair.ts` pairing CLI
- v0.1.3 — `PermissionRequest` → Telegram approval bridge with inline buttons
- v0.1.4 — bot slash commands (`/help`, `/status`, `/ping`) + setMyCommands;
  `wait_for_message` capped at 90s (Codex's MCP tool-call timeout)
- v0.1.5 — `reply` chunks text >4000 chars across multiple messages
- v0.1.6 — Stop hook suppresses ping when `reply` was sent in the last 30s
  (override via `CODEX_NOTIFY_SUPPRESS_MS`)
- v0.1.7 — typing indicator (`startTypingLoop`/`stopTypingLoop`) between
  `wait_for_message` dequeue and `reply`; 5min ceiling
- v0.1.8 — silence watchdog `PreToolUse` hook (`CODEX_SILENCE_WATCHDOG_MS`,
  default 120000); single ping per silence window
- v0.1.9 — `Notification` hook relays error-flavored notifications to
  Telegram (`CODEX_NOTIFY_RELAY_ALL=1` to relay everything; pattern match
  on error/failed/timeout/rate-limit etc. by default). True crash-aware
  notification still pending — needs ExecStopPost in 5dive's unit (main's
  territory).
- v0.1.10 — `/stop` (tmux C-c) + `/restart` (`5dive agent restart`) bot
  commands.
- v0.1.11 — `/agents` bot command (wraps `5dive agent list --json`,
  marks self).
- v0.2.0 — configurable `access.json` knobs: `ackReaction`,
  `textChunkLimit`, `dmPolicy`.
- v0.2.1 — `notify-user` SKILL.md ported from the Claude build,
  adapted for Codex's `wait_for_message`/`reply` loop semantics.
- v0.2.24 — DIVE-13: `/restart` (and `/model`) ack/advance the getUpdates
  offset past the triggering update before tearing down the poller, so
  Telegram can't redeliver it into a self-restart loop. (Same fix in
  telegram-grok v0.1.23 + telegram-agy v0.1.12.)
