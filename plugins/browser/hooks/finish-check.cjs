#!/usr/bin/env node
'use strict';
// DIVE-9506: the nightly browser bench (2026-11-28, browser 1.97.7) lost 14 of 20
// tasks to the agent, not the site: 9 never applied, or never showed, a sort or filter
// the task named ("cheapest first", "nationwide", "Steam Deck reviews"), and 5 ended
// without the page or the answer showing the value asked for. The skill already says
// "check every part before done" (DIVE-7637, DIVE-8601) and the misses stayed: a line
// the agent reads at the start does not run at the end. This hook runs at the end.
//
// When the agent is about to stop a turn in which it drove a page with 5dive browser,
// it is sent back ONCE with the job's own words and a three-point check. A turn with no
// page verb, a second stop (stop_hook_active), or FIVEDIVE_BROWSER_FINISH_CHECK=0 stops
// as before. No network; it reads the session transcript's tail only.
//
// DIVE-10026: it fires only when the job's own words ask for something to check: a sort,
// a filter or a ranking (the full check), or a value to report (the answer point only).
// Browsing with neither (reading an archive catalogue, opening a page to look at it) used
// to cost a round and sometimes a second message to the owner. English and Cyrillic words.
// A job the hook cannot find (an unreadable prompt) still gets the full check.
// FIVEDIVE_BROWSER_FINISH_CHECK=always restores the old rule: every page turn, full check.

const fs = require('fs');

// The verbs that load or change a page. status/auth/serve/help and the rest do not count.
const PAGE_VERB = /(^|[\s;&|(`])5dive\s+browser\s+(snapshot|act|read|links|shot|tree|download|replay)\b/;
const TAIL_CAP = 32 * 1024 * 1024; // never read more than the last 32 MB of a transcript
const CHUNK = 1024 * 1024;
const JOB_MAX = 700;

function text(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n');
}

// A message the person (or the bench's task) typed: not a tool result, not a skill's
// injected text, not a local slash-command echo, not a compaction summary.
function isPrompt(e) {
  if (!e || e.type !== 'user' || e.isMeta || e.isCompactSummary || e.isVisibleInTranscriptOnly) return false;
  const c = e.message && e.message.content;
  if (Array.isArray(c) && c.some((b) => b && b.type === 'tool_result')) return false;
  const t = text(c).trim();
  if (!t) return false;
  if (/^<(local-command-|command-name>|command-message>)/.test(t)) return false;
  if (/^Stop hook feedback:/.test(t)) return false; // our own reason, as some versions record it
  return true;
}

function pageVerbs(e) {
  if (!e || e.type !== 'assistant') return 0;
  const c = e.message && e.message.content;
  if (!Array.isArray(c)) return 0;
  let n = 0;
  for (const b of c) {
    if (b && b.type === 'tool_use' && b.name === 'Bash' && PAGE_VERB.test(String((b.input && b.input.command) || ''))) n++;
  }
  return n;
}

// DIVE-9646: a Codex seat's transcript is its rollout JSONL (~/.codex/sessions), not
// Claude's. Records are {type, payload}: `event_msg` task_started opens a turn, a
// `response_item` message with role user carries the prompt (some are injected:
// AGENTS.md, the environment block), and each tool call is a `custom_tool_call`
// (code mode: input is a JS script, `tools.exec_command({cmd:"5dive browser …"})`),
// a `function_call` (arguments is JSON) or a `local_shell_call` (action.command).
// The command then sits in a string literal, hence `"` and `'` in the prefix.
const CODEX_PAGE_VERB = /(^|[\s;&|(`"'])5dive\s+browser\s+(snapshot|act|read|links|shot|tree|download|replay)\b/g;
const CODEX_INJECTED = /^(# AGENTS\.md instructions|<environment_context>|<user_instructions>|<permissions|<skill|<turn_aborted>|<user_shell_command>)/;

function isCodex(e) {
  return !!e && (e.type === 'response_item' || e.type === 'event_msg') && !!e.payload && typeof e.payload === 'object';
}

function codexText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((b) => b && typeof b.text === 'string' && (b.type === 'input_text' || b.type === 'text')).map((b) => b.text).join('\n');
}

function codexVerbs(p) {
  let s = '';
  if (p.type === 'custom_tool_call') s = typeof p.input === 'string' ? p.input : '';
  else if (p.type === 'function_call') s = typeof p.arguments === 'string' ? p.arguments : JSON.stringify(p.arguments || '');
  else if (p.type === 'local_shell_call') s = JSON.stringify((p.action && p.action.command) || '');
  return s ? (s.match(CODEX_PAGE_VERB) || []).length : 0;
}

// One Codex record, walking backwards. Returns true at the turn's start.
function codexStep(e, cx) {
  const p = e.payload;
  if (e.type === 'event_msg') {
    if (p.type === 'task_started') return true;
    if (p.type === 'user_message' && !cx.job && typeof p.message === 'string' && p.message.trim() && !CODEX_INJECTED.test(p.message.trim())) cx.job = p.message.trim();
    return false;
  }
  if (p.type === 'message' && p.role === 'user') {
    const t = codexText(p.content).trim();
    if (t && !cx.job && !CODEX_INJECTED.test(t)) cx.job = t;
    return false;
  }
  cx.verbs += codexVerbs(p);
  return false;
}

// Walk the transcript from its end back to the turn's prompt. Returns
// { verbs, job } — the page verbs run since the prompt, and the prompt's text.
function scan(file) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return { verbs: 0, job: '' }; }
  try {
    const size = fs.fstatSync(fd).size;
    let pos = size, carry = '', read = 0, verbs = 0;
    const cx = { verbs: 0, job: '' };
    while (pos > 0 && read < TAIL_CAP) {
      const len = Math.min(CHUNK, pos);
      pos -= len; read += len;
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, pos);
      const lines = (buf.toString('utf8') + carry).split('\n');
      carry = pos > 0 ? lines.shift() : '';
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i]) continue;
        let e; try { e = JSON.parse(lines[i]); } catch { continue; }
        if (isPrompt(e)) return { verbs, job: text(e.message.content).trim() };
        if (isCodex(e)) { if (codexStep(e, cx)) return { verbs: verbs + cx.verbs, job: cx.job }; continue; }
        verbs += pageVerbs(e);
      }
    }
    if (carry) { try { const e = JSON.parse(carry); if (isPrompt(e)) return { verbs, job: text(e.message.content).trim() }; if (isCodex(e)) codexStep(e, cx); else verbs += pageVerbs(e); } catch {} }
    return { verbs: verbs + cx.verbs, job: cx.job };
  } finally { fs.closeSync(fd); }
}

// Words that ask for a sort, a filter or a ranking. Each alternative starts at a word
// boundary (any script: \b is ASCII-only in JS); ru ones are stems.
const W = '(?<![\\p{L}\\p{N}])';
const SORT_FILTER = new RegExp(W + '(' + [
  'sort(s|ed|ing)?', 'order(ed)? by', 'rank(s|ed|ing)?', 'filter(s|ed|ing)?', 'refine', 'narrow (it |them |the \\w+ )?down',
  'cheapest', 'cheaper', '(most|least) (expensive|popular|recent|reviewed|rated|viewed|relevant)', 'lowest', 'highest',
  'newest', 'oldest', 'latest', 'earliest', 'nearest', 'closest', 'fastest', 'shortest', 'longest', 'largest',
  'smallest', 'biggest', 'best[- ](rated|selling|sellers?)', 'top[- ]?(\\d+|rated|ten|five|three)', 'top', 'first \\d+',
  'ascending', 'descending', 'nationwide', 'in stock', 'free shipping', 'within \\d', '(under|below|above|over) \\$?\\d',
  '(less|more|fewer|cheaper) than', 'at (least|most)', 'no (more|less) than', 'between \\$?\\d', '\\d+(\\.\\d)?\\+?[- ]?stars?', 'most helpful', 'without', 'only', 'hide', 'best', '(first|second|third|last) \\p{L}+ (in|on|of) the',
  'price range', 'per (acre|night|month|hour|person|unit|day)',
  'отсортир', 'сортир', 'сортировк', 'упорядоч', 'по (цене|дате|рейтингу|убыванию|возрастанию|популярности|алфавиту|расстоянию|отзывам)',
  'дешев', 'дешёв', 'дорож', 'дороже', 'подешевле', 'самы[йеаяхм]', 'лучш(ий|ая|ее|ие|их|ую)', 'новейш', 'ближайш',
  'сначала (новые|старые|дешёвые|дешевые|дорогие)', 'фильтр', 'не (дороже|дешевле|более|менее|старше|позже|раньше)',
  'в наличии', 'топ[- ]?\\d', 'первые \\d', 'рейтинг',
].join('|') + ')', 'iu');

// Words that ask for a value to report: the answer point alone.
const VALUE = new RegExp(W + '(' + [
  'how (many|much|long|far|old|often)', "what('s| is| are| was| were| does| do)", 'which (one|is|are|was|were)',
  'tell me', 'report (the|back)', 'answer', 'price', 'cost', 'fees?', 'total', 'number of', 'count', 'rating',
  'score', 'phone', 'address', 'hours', 'deadline', 'name of',
  'сколько', 'какая (цена|стоимость|дата)', 'какой (номер|адрес|телефон|рейтинг)', 'цен[аыуе]', 'стоимост',
  'номер телефона', 'адрес', 'часы работы', 'точн(ое|ую|ый|ая) (значение|число|дату|сумму|цену)',
].join('|') + ')', 'iu');

// What the job's words ask the check to cover: 'full' (a sort, filter or ranking),
// 'value' (only a value to report), or '' (nothing to check: stay quiet).
function wants(job) {
  if (!job) return 'full';
  if (SORT_FILTER.test(job)) return 'full';
  if (VALUE.test(job)) return 'value';
  return '';
}

function quote(job) {
  const one = job.replace(/\s+/g, ' ').trim();
  return one.length > JOB_MAX ? one.slice(0, JOB_MAX - 1) + '…' : one;
}

function reason(job, kind) {
  const lead = job ? `The job was: "${quote(job)}"\n\n` : '';
  if (kind === 'value') {
    return 'Finish check (5dive browser), once before you stop.\n\n' + lead +
      'If the job names a condition (a place, a date, a type, a range), make sure the page you answer from shows it. ' +
      'End with the answer: the exact value the job asked for (the price, the name, the count), as the page shows it. ' +
      'If it cannot be found, say why. Never end without it.\n\n' +
      'Already answered? Then stop with your answer as it is. Do not send a message you already sent again.';
  }
  return 'Finish check (5dive browser), once before you stop.\n\n' + lead +
    '1. List every condition the job names: each sort, filter, range, place, date, count, and the value to report.\n' +
    '2. For each sort or filter: is it set with the site\'s own control (the sort menu, the filter panel), and does the page show it NOW (the sort label, the filter chip, the URL)? ' +
    'If not, set it now. Then run one `5dive browser snapshot` of the page that shows it applied with the result, so the proof is on screen.\n' +
    '3. End with the answer: the exact value the job asked for (the price, the name, the count). If a condition cannot be met, say which one and why. Never end without it.\n\n' +
    'Everything already set, shown and answered? Then stop with your answer as it is. Do not send a message you already sent again.';
}

// Returns the Stop hook output object, or null to let the agent stop.
function check(input, env) {
  if (!input || typeof input !== 'object') return null;
  if (input.stop_hook_active) return null;
  const mode = String((env || {}).FIVEDIVE_BROWSER_FINISH_CHECK || '').toLowerCase();
  if (mode === '0' || mode === 'off' || mode === 'false' || mode === 'no') return null;
  if (!input.transcript_path) return null;
  const { verbs, job } = scan(String(input.transcript_path));
  if (!verbs) return null;
  const kind = mode === 'always' ? 'full' : wants(job);
  if (!kind) return null;
  return { decision: 'block', reason: reason(job, kind) };
}

module.exports = { check, scan, reason, wants, isPrompt, PAGE_VERB, CODEX_PAGE_VERB, SORT_FILTER, VALUE };

if (require.main === module) {
  let buf = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { buf += c; });
  process.stdin.on('end', () => {
    let out = null;
    try { out = check(JSON.parse(buf), process.env); } catch { out = null; }
    if (out) process.stdout.write(JSON.stringify(out));
    process.exit(0);
  });
}
