// DIVE-10800: an Antigravity (agy) seat's PreToolUse payload, read as the
// Claude tool call the label rules already know.
//
// agy sends its own wire (agy 1.5.32's hooks doc, "PreToolUse Contract"):
// camelCase, the call under `toolCall` with `name` and `args`, where Claude
// Code sends `tool_name` and `tool_input`. Its tools have their own names too,
// and an MCP tool reads `mcp_<server>_<tool>`. labelFor (lib/status-label.ts)
// maps an unknown name to plain "Working", so without this an agy turn would
// show nothing more specific. Only the NAME is mapped: no agy tool carries the
// one-line `description` the label rules admit, and no argument is read (the
// DIVE-4123 line: never command text).
//
// This file is copied byte for byte to plugins/telegram-agy/hooks/agy-tools.ts
// (each plugin installs as its own tree); test/dive10800-agy-live-status.test.ts
// fails on any drift.

const RENAME: Record<string, string> = {
  run_command: 'Bash',
  command_status: 'Bash',
  send_command_input: 'Bash',
  read_terminal: 'Bash',
  manage_task: 'Bash',
  view_file: 'Read',
  view_file_outline: 'Read',
  view_code_item: 'Read',
  write_to_file: 'Edit',
  replace_file_content: 'Edit',
  multi_replace_file_content: 'Edit',
  grep_search: 'Grep',
  find_by_name: 'Glob',
  list_dir: 'LS',
  codebase_search: 'Grep',
  search_web: 'WebSearch',
  read_url_content: 'WebFetch',
  view_content_chunk: 'WebFetch',
  browser_subagent: 'Agent',
  invoke_subagent: 'Agent',
  define_subagent: 'Agent',
  task_boundary: 'TodoWrite',
}

export type ClaudeToolCall = { tool_name?: unknown; tool_input?: unknown }

/**
 * The Claude-shaped call for a hook payload from either harness. A Claude or
 * Codex payload (tool_name) passes through untouched; an agy one (toolCall)
 * is renamed, its MCP name rewritten to Claude's mcp__<server>__<tool> form
 * with the given plugin prefix, so a call that is itself a chat send is
 * recognised by the same prefix check.
 */
export function fromAgyPayload(payload: unknown, mcpPrefix: (server: string) => string): ClaudeToolCall {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>
  if (p.tool_name !== undefined) return { tool_name: p.tool_name, tool_input: p.tool_input }
  const call = (p.toolCall && typeof p.toolCall === 'object' ? p.toolCall : {}) as Record<string, unknown>
  const name = call.name
  if (typeof name !== 'string' || !name) return {}
  const mcp = /^mcp_([A-Za-z0-9-]+)_(.+)$/.exec(name)
  if (mcp) return { tool_name: `${mcpPrefix(mcp[1])}${mcp[2]}`, tool_input: {} }
  // An agy tool has no `description` the label may show: pass no input at all.
  return { tool_name: RENAME[name] ?? name, tool_input: {} }
}
