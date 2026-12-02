/**
 * Central command registry for the Telegram channel plugin.
 *
 * Single source of truth for: dispatcher registration in server.ts,
 * the /help body, and the BotFather `/` picker (setMyCommands).
 * Add a new command → add one entry here + one handler in server.ts.
 */

export type CommandScope =
  /** DM-only, any allowed sender (paired or unpaired). Handler may branch on pairing itself. */
  | 'allowed'
  /** DM-only, sender must be in access.allowFrom. Dispatcher rejects with a standard message. */
  | 'paired'
  /** Same as 'paired', but the command is also hidden from /help, BotFather, and
   *  the dispatcher silently drops it when the host is not 5dive-managed
   *  (read5diveVersion() returns null). Used for commands that wrap `sudo 5dive`
   *  subcommands — surfacing them on an upstream-only host would confuse users
   *  who can't act on them. */
  | 'paired-5dive'

export interface CommandDef {
  name: string
  /** Short, BotFather-compatible (<= 256 chars, no leading slash). */
  description: string
  scope: CommandScope
  /** Hide from /help and the BotFather `/` picker. Telegram already auto-includes /start. */
  hidden?: boolean
  /** Hide from the BotFather `/` picker only, but keep listed in /help. Use for
   *  commands that read confusingly in the featured menu yet are worth documenting
   *  (e.g. a bare verb that overlaps a sibling command). Ignored if `hidden` is set. */
  menuHidden?: boolean
}

export const COMMAND_REGISTRY: CommandDef[] = [
  {
    name: 'start',
    description: 'Pair this chat',
    scope: 'allowed',
    hidden: true,
  },
  {
    name: 'help',
    description: 'Show commands',
    scope: 'allowed',
  },
  {
    name: 'status',
    description: 'Pairing, usage, model',
    scope: 'allowed',
  },
  {
    name: 'context',
    description: 'Context usage + carry-over nudges',
    scope: 'paired',
  },
  {
    name: 'stop',
    description: 'Interrupt task',
    scope: 'paired',
  },
  {
    name: 'restart',
    description: 'New session — full restart',
    scope: 'paired',
  },
  {
    name: 'clear',
    description: 'Clear context (same session)',
    scope: 'paired',
  },
  {
    // Save-only: pins the current session id. Paired with /resume, which
    // relies on the 5dive launcher honoring a one-shot resume marker — so
    // both are 5dive-scoped (hidden + dropped on upstream-only hosts).
    name: 'checkpoint',
    description: 'Save session to resume later',
    scope: 'paired-5dive',
  },
  {
    name: 'resume',
    description: 'Resume the saved session',
    scope: 'paired-5dive',
  },
  {
    name: 'agents',
    description: 'Team',
    scope: 'paired-5dive',
  },
  {
    // Alias for /agents — same handler, same scope. menuHidden: off the
    // BotFather picker (Mark: don't list both /agents and /team in the menu)
    // but still routed by the dispatcher and listed in /help as the alias.
    name: 'team',
    description: 'Team (alias for /agents)',
    scope: 'paired-5dive',
    menuHidden: true,
  },
  {
    name: 'tasks',
    description: 'List open tasks',
    scope: 'paired-5dive',
  },
  {
    // /inbox (DIVE-1334) — list PENDING human gates so none slip. Read-only
    // card list wrapping `5dive task inbox`; each row deep-links to /task_<id>
    // and the footer points at the DIVE-1305 channel-proof clear ("approve
    // DIVE-N" / "go with recs"). paired-5dive: hides + no-ops on non-5dive hosts.
    name: 'inbox',
    description: 'Pending human gates awaiting you',
    scope: 'paired-5dive',
  },
  {
    name: 'heartbeat',
    description: 'Heartbeat schedule',
    scope: 'paired-5dive',
  },
  {
    // `/task add <title>` creates; bare `/task` prints usage. List lives at
    // /tasks (mirrors the `5dive task ls` vs `add` split). menuHidden: off the
    // BotFather featured menu (the bare verb is confusing next to /tasks) but
    // still listed in /help and fully functional — /task add keeps working.
    name: 'task',
    description: 'Add a task — /task add <title>',
    scope: 'paired-5dive',
    menuHidden: true,
  },
  {
    name: 'org',
    description: 'Show the agent org chart',
    scope: 'paired-5dive',
  },
  {
    name: 'update',
    description: 'Refresh plugins, then restart',
    scope: 'paired-5dive',
  },
  {
    name: 'model',
    description: 'Pick model + effort',
    scope: 'paired',
  },
  {
    // Hidden, text-arg only (`/effort high`). The picker UX is part of
    // /model now; the entry stays so the BotFather dispatcher still
    // routes the slash for scripting / muscle memory.
    name: 'effort',
    description: 'Pick reasoning effort',
    scope: 'paired',
    hidden: true,
  },
  {
    name: 'account',
    description: 'Pick auth account',
    scope: 'paired-5dive',
  },
  {
    // /login — self-serve coding-CLI auth from chat (DIVE-380). Wraps the
    // on-box `5dive agent auth` device-code flow; paired-5dive so it hides +
    // no-ops on non-5dive hosts.
    name: 'login',
    description: 'Authenticate your coding-CLI',
    scope: 'paired-5dive',
  },
  {
    name: 'usage',
    description: '5h/1w limit usage',
    scope: 'paired-5dive',
  },
  {
    // /alerts (DIVE-9779) — which limit alerts the owner gets, per AI
    // subscription: «work starts waiting», «runs out», «it's back». Wraps the
    // root-only `5dive usage alerts`; one message, edited in place per tap.
    name: 'alerts',
    description: 'Limit alerts per AI subscription',
    scope: 'paired-5dive',
  },
  {
    name: 'goal',
    description: 'Self-paced goal',
    scope: 'paired',
  },
  {
    // /digest (DIVE-624) — toggle the per-box daily standup digest. Shells to
    // `5dive digest on|off|status` (off by default; the hourly digest-tick cron
    // honours the per-box pref). paired-5dive: hides + no-ops on non-5dive hosts
    // where the subcommand doesn't exist.
    name: 'digest',
    description: 'Daily standup digest on/off/at',
    scope: 'paired-5dive',
  },
]

/** Short model alias → what Claude Code is told to run for it.
 *  Keys here are also the picker button labels, so order is the display order.
 *
 *  DIVE-1883: on a 5dive host the map is refreshed at boot from
 *  `5dive models --json` (see refreshModelAliases() in server.ts), which reads
 *  the CLI's single source of truth in src/lib/models.sh and replaces each
 *  value with the full model id. Change models.sh, never this map.
 *
 *  DIVE-6788: the baked fallback carries NO model ids — each family maps to its
 *  own bare alias. A baked id rots: this map sat on Sonnet 5 and Haiku 4.5 after
 *  the 5.5 releases, and before that on Opus 4.7 while the CLI pinned 4.8. A
 *  bare alias is resolved by Claude Code itself, so it is always current. Every
 *  consumer takes an alias-valued entry: /model persists and types the bare
 *  alias anyway (DIVE-4860), the "current model" ✓ degenerates to an alias
 *  match, and effort is keyed `modelSettings.<alias>`, which Claude Code
 *  canonicalises through its own alias table (settingsfile.ts). */
export const MODEL_ALIASES: Record<string, string> = {
  opus: 'opus',
  sonnet: 'sonnet',
  fable: 'fable',
  haiku: 'haiku',
}

/** DIVE-1883: replace MODEL_ALIASES in place from the CLI's catalogue
 *  (`5dive models --json` -> data). Pure and side-effect-free apart from the
 *  mutation, so it is unit-testable without importing server.ts (which
 *  long-polls Telegram on import). Returns true when the map was replaced.
 *
 *  Fail-closed: a null/empty/malformed payload leaves the baked aliases
 *  standing rather than emptying the picker. Non-string entries are dropped
 *  individually so one bad row can't poison the whole map. An alias the CLI
 *  knows and we don't is ADDED, so a newly mapped family shows up in the
 *  picker without a plugin release. */
export function applyModelAliases(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false
  const merged: Record<string, string> = {}
  for (const [alias, id] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof id === 'string' && alias && id) merged[alias] = id
  }
  if (Object.keys(merged).length === 0) return false
  for (const k of Object.keys(MODEL_ALIASES)) delete MODEL_ALIASES[k]
  Object.assign(MODEL_ALIASES, merged)
  return true
}

/** Effort levels accepted by Claude Code's settings.json. */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type EffortLevel = (typeof EFFORT_LEVELS)[number]

/** Render the /help body from the registry. Hidden commands are omitted.
 *  When `fiveDivePresent` is false, 'paired-5dive'-scoped commands are also
 *  skipped — calling them on an upstream host returns a "5dive not detected"
 *  error so we'd rather not advertise them. */
export function renderHelpBody(
  registry: CommandDef[] = COMMAND_REGISTRY,
  fiveDivePresent: boolean = true,
): string {
  const visible = registry.filter(
    c => !c.hidden && (fiveDivePresent || c.scope !== 'paired-5dive'),
  )
  const lines = [
    `This bot bridges your Telegram chat to a Claude Code session — ` +
      `freeform messages and photos are forwarded; replies and reactions come back.`,
    ``,
    `Commands:`,
    ...visible.map(c => `/${c.name} — ${c.description}`),
    ``,
    `Forwarded messages go straight to the agent — no slash prefix needed.`,
  ]
  return lines.join('\n')
}

/** Shape expected by Telegram's setMyCommands. */
export interface BotCommand {
  command: string
  description: string
}

/**
 * Derive the BotFather `/` picker entries from the registry.
 * Hidden entries are skipped — /start is auto-included by Telegram clients anyway.
 * Telegram caps descriptions at 256 chars; we don't truncate here because our
 * authored descriptions are short by convention. Add a check if that changes.
 */
export function botFatherCommands(
  registry: CommandDef[] = COMMAND_REGISTRY,
  fiveDivePresent: boolean = true,
): BotCommand[] {
  return registry
    .filter(
      c =>
        !c.hidden &&
        !c.menuHidden &&
        (fiveDivePresent || c.scope !== 'paired-5dive'),
    )
    .map(c => ({ command: c.name, description: c.description }))
}
