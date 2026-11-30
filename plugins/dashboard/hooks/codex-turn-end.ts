#!/usr/bin/env -S bun
// DIVE-9646: Stop, on a Codex seat. The web chat's "working: <step>" ends when
// the turn does: on a Claude seat stop-reply-relay.ts stamps that (it also
// relays an unsent reply, which a Codex seat never needs: the dispatcher sends
// every answer itself). Here the stamp is the whole job, so the chat stops
// showing "working" at the end of the turn instead of at the server's
// 30-minute ceiling. Wired from the manifest's fivedive.codex_hooks by
// 5dive-agent-start. Prints nothing (Codex reads an empty Stop output as
// "stop"), never blocks, always exits 0.

import { signalTurnEnded } from './lib/dashboard-chat'

signalTurnEnded()
process.exit(0)
