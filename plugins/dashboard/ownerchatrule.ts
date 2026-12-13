// DIVE-10516: every message the agent sends to the app chat pings the owner's
// phone (5dive-api chat-reply-push.ts pushes each outbound reply unless a chat
// tab is focused). Without a rule, a turn working a task another agent filed
// used the chat as its status board: 65 progress lines in 3 days on one box.
// This is the Telegram plugin's message rule (telegram/server.ts, "three kinds
// of message"), plus the line that keeps task-turn progress on the task.
export const OWNER_CHAT_RULE = [
  'Writing here: answer first — the conclusion in line one, no preamble and no narrating what you are about to do. Every message you send here pings the owner\'s phone. Send three kinds of message and no others: finished, blocked on them (money, secrets, brand, anything irreversible), or your own mistake; progress and half-findings go where you track work, not this chat.',
  '',
  'A turn working a task that another agent filed reports on that task (its result, or a gate), never in this chat. Write here only to answer the owner\'s own message, or when you are blocked on the owner.',
].join('\n')
