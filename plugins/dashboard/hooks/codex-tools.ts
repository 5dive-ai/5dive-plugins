// DIVE-9646: a Codex seat's tool names, read as the Claude tool the label rules
// already know. Codex 0.153.3 sends the same PreToolUse wire as Claude Code
// (tool_name, tool_input), but names its tools its own way, and in "code mode"
// every shell command and patch rides one custom tool, `exec`, whose input is a
// JS string. labelFor (lib/status-label.ts, a byte-identical copy of
// telegram's) maps an unknown name to plain "Working", so without this a Codex
// turn would show nothing more specific. Only the NAME is mapped: the label
// rules never read a command's text (DIVE-4123), and neither does this.
//
// The shell names are the set the teams plugin's Codex guard reads
// (plugins/teams/hooks/codex-role-guard.ts, DIVE-8464). Claude Code has no tool
// by any of these names, so a Claude seat's labels are unchanged.

const SHELL = new Set(['shell', 'local_shell', 'exec_command', 'container.exec', 'unified_exec', 'exec'])

const RENAME: Record<string, string> = {
  apply_patch: 'Edit',
  web_search: 'WebSearch',
  update_plan: 'TodoWrite',
  view_image: 'Read',
  request_user_input: 'AskUserQuestion',
}

/** The Claude tool name a Codex tool reads as for the step label; any other name unchanged. */
export function asClaudeTool(name: unknown): unknown {
  if (typeof name !== 'string') return name
  if (SHELL.has(name)) return 'Bash'
  return RENAME[name] ?? name
}
