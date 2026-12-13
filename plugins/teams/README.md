# @5dive/teams-plugin

Microsoft Teams channel for Claude Code and Codex agents. Each agent is its own contact in the customer's Microsoft 365 tenant, the way each agent is its own Telegram bot (DIVE-7658).

```
Teams ──HTTPS──▶ box Caddy (teams-<agent>.<box domain>) ──▶ 127.0.0.1:<port>/api/messages  (server.ts)
server.ts ──HTTPS──▶ Bot Connector serviceUrl (Microsoft) ──▶ Teams
```

No 5dive server is on the path. Shut on a local-only (offline) box until its IT opens Teams alone (`sudo 5dive config local-only allow teams`); the endpoint and every call to Microsoft check that switch on each message (`offline.ts`).

- **Setup**: `sudo 5dive agent teams connect|status|disconnect <agent>` (`bin/teams`). The IT steps are in [docs/IT-GUIDE.md](docs/IT-GUIDE.md).
- **One sign-in** (DIVE-7831): `sudo 5dive agent teams connect <agent> --microsoft [--json]` signs in to Microsoft once, in the box's own browser (the 5dive app shows it through a one-time viewer link), then makes each agent's Teams bot with Microsoft's `teams` CLI (pinned 3.0.4, in `/opt/5dive/teams-cli`, its login in `/var/lib/5dive/teams-cli`, 0700) and prints its **Add to Teams** link. The bot's secret goes straight into the connector file. A second agent needs no new sign-in. A code sign-in is not offered: Microsoft's security defaults block it (error 530035).
- **Config**: `~/.claude/channels/teams/config.json` (0600, the agent's): `app_id`, `tenant_id`, `app_password`, `port`, `public_url`, `allowed_users`.
- **Session contract**: the same as Telegram. Inbound is `<channel source="teams" chat_id … user user_id chat_type [chat_name] ts>`, with `file_path` for a received file and `via="button"` for a tap. Outbound is `reply` (text, `files`) and `edit_message`. A trailing numbered list (2-8 lines, each under 90 characters) becomes Adaptive Card buttons.
- **Logs**: `~/.claude/channels/teams/messages.log` (one metadata line per message, never its text) and `lifecycle.log`.

## Phone number (DIVE-9956)

Each agent can answer, and call out from, its own number in the customer's Teams (Teams Phone extensibility, Microsoft GA 2025-09). Every piece is the customer's: the Teams resource account and its number, the Azure Communication Services (ACS) resource linked to it, the OpenAI key for the voice.

```
Caller ─PSTN─▶ Teams number ─▶ customer's ACS ─Event Grid─▶ teams-phone-<agent>.<box>/p/<token>/incoming
phone/server.ts ─answer (REST, HMAC)─▶ ACS ─wss, 24 kHz PCM both ways─▶ /p/<token>/media ◀─▶ OpenAI realtime
file_task / end of call ─▶ the agent's own webhook trigger ─▶ a task on its board
```

- **Setup**: `sudo 5dive agent teams phone connect|status|call|interpret|disconnect <agent>` (`cli/phone.sh`). It links the resource account to ACS (the access-assignment PUT), writes `~/.claude/channels/teams/phone.json` (0600), copies `phone/*.ts` to `/usr/local/lib/5dive-teams-phone` and runs `5dive-teams-phone@<agent>` as the agent, apart from the chat session. IT steps: [docs/IT-GUIDE.md](docs/IT-GUIDE.md), "Phone numbers".
- **Keys**: `ACS_CONNECTION_STRING` and `OPENAI_API_KEY` arrive by one-time secret link into `/etc/5dive/connectors/teams-phone-<agent>.env`; the webhook secret on stdin. None is an argument.
- **Locks**: every public URL carries a 48-hex token; ACS callbacks and the media socket must also carry ACS's RS256 JWT for this resource (`phone/jwt.ts`); a call to another resource account on the same ACS is left alone; `/control/call` takes only the local control token. At most 4 calls at once per agent.
- **Calls out** use the resource account as caller ID (`teamsAppSource`). The line must allow it: a Pay-As-You-Go Calling Plan, or the Operator Connect carrier enabling outbound for voice applications.
- **Interpreter** (DIVE-10455): `5dive agent teams phone interpret <agent> <+E.164> --owner=<+E.164> --their-language=<lang> [--owner-language=English]`. The bridge calls the owner, then adds the other side into the same call (`participants:add`, same caller ID). The voice is a separate realtime session with no tools and none of the agent's instructions: it only translates, a translation is never cut off, and the call's audio is dropped while its own translation plays (one speaker at a time, so it never translates itself). The end-of-call task is the two-language record. The other side not joining: the owner is told, the line hangs up, the record says why.
- **Tests**: `test/dive9956-teams-phone.test.ts` (bridge, signing, JWT, against fakes), `test/dive10455-teams-phone-interpret.test.ts` (interpreter), `sudo bash tests/teams_phone_cli_unit.sh`.

## Security

- Every request: Bot Framework JWT (RS256, Microsoft's published keys, the key must endorse `msteams`), issuer, audience = this bot, expiry, and the token's `serviceurl` claim must equal the activity's (`auth.ts`).
- Then: the tenant must be the customer's, an optional `allowed_users` list, and in a group chat or channel the message must @mention this bot (`activity.ts`).
- Group chats and channels (DIVE-8023): the manifest's bot scopes are `personal`, `groupChat`, `team` (package 1.1.0; `connect --microsoft` widens its own bot with `teams app update --scopes`). Only a message that @mentions the bot is delivered, its mention stripped and others kept as `@Name`; `chat_type` is `personal|group|channel`. A reply to a channel's `chat_id` lands in its thread (the id carries `;messageid=`). Roles are per sender; `ask_admin` cards go to admins' 1:1 chats only, never into a group. Non-image files go 1:1 only (Teams has no file consent in groups).
- Roles (DIVE-7976, `roles.ts`, `hooks/role-guard.ts`): each sender is `admin` or `member` from their Entra id in `/etc/5dive/roles.json`, carried as `sender_role`. A member's risky ask (root, pay, delete, send outside, settings, keys, access) is held until an admin taps Approve on the `ask_admin` card. Set with `sudo 5dive agent teams admins …`.
- The bot token is only ever sent to Microsoft's Bot Framework hosts; file uploads only to SharePoint/OneDrive; downloads only from those, after a private-address check (`hosts.ts`).
- A reply goes only to a chat that has written to the agent.

## Works on

- **A Claude plan** (Claude Code with channels on). A Claude Team or Enterprise org's admin must allow channels.
- **Claude Code on your own AI server** (Ollama, LM Studio, vLLM, or any custom base URL). Claude Code turns channels off there, so the message is typed into the agent's session instead, and the agent answers with the same `reply` tool (`channelroute.ts`, DIVE-8464). An org that turned channels off on purpose is never typed around.
- **Codex on a ChatGPT account**. The Codex seat's dispatcher runs this plugin beside it (`codex-adapter.ts`, `dispatch.ts`). The message starts a Codex turn and the answer goes back to the same Teams chat. A member's risky ask is held by `hooks/codex-role-guard.ts`. Codex has no `ask_admin` button yet: it waits until an admin messages it on Teams.

## Not yet

- Background chatter in groups and channels (messages that do not @mention the agent): needs the RSC permissions `ChannelMessage.Read.Group` / `ChatMessage.Read.Chat` and a policy for when to speak.
- Other harnesses (Hermes, OpenClaw...). OpenClaw has its own `@openclaw/msteams`.
- On Codex: the `ask_admin` card and `edit_message`.

## Credits

The service-URL and file-host allowlists, the file-consent card flow and the card-submit reading are ported from OpenClaw's `extensions/msteams` (MIT). See the repository's NOTICE.

Built on Microsoft's REST protocol directly (`jose` for the signature) rather than `@microsoft/teams.apps`: that SDK brings its own HTTP app and lifecycle (express), while this plugin is one MCP process that must start and stop with the agent's session, and stay small enough to ship in the offline mirror.
