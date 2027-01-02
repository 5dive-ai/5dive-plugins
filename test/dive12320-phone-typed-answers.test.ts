// DIVE-12320: what a person types to a bot as an answer is refused on the owner's phone
// when an AI employee types it (plugins/phone/lib/owner.py, the list in owner.txt).
// The bots' patterns live here and the list lives there, so this holds the two together:
// a pattern that changes, or a bot that gets another one, goes red until the list follows.
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const PLUGINS = join(import.meta.dir, '../plugins')
const KNOWN: Record<string, RegExp> = {
  BULK_RECS_RE: /^\s*(?:go with (?:the |your )?recs(?:ommendations)?|approve all|clear all(?: gates)?)\s*[.!]?\s*$/i,
  APPROVE_ONE_RE: /^\s*approve\s+(DIVE-\d+|\d+)\s*[.!]?\s*$/i,
  PERMISSION_REPLY_RE: /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i,
  GATE_REPLY_RE: /^\s*(DIVE-\d+)[\s,:]+(.+?)\s*$/i,
}
const THE = ['', 'the ', 'your ']
const FORMS: Record<string, string[]> = {
  BULK_RECS_RE: [...THE.flatMap(t => [`go with ${t}recs`, `go with ${t}recsommendations`]), 'approve all', 'clear all', 'clear all gates'],
  APPROVE_ONE_RE: ['approve 12', 'approve DIVE-12', 'approve\n12'],
  PERMISSION_REPLY_RE: ['y abcde', 'yes abcde', 'n abcde', 'no abcde'],
  GATE_REPLY_RE: ['DIVE-12 approved', 'DIVE-12: done'],
}

const found: { file: string; name: string; source: string }[] = []
for (const p of readdirSync(PLUGINS).filter(p => p.startsWith('telegram') && existsSync(join(PLUGINS, p, 'server.ts'))))
  for (const f of readdirSync(join(PLUGINS, p)).filter(f => f.endsWith('.ts')))
    for (const m of readFileSync(join(PLUGINS, p, f), 'utf8').matchAll(/^(?:export )?const (BULK_RECS_RE|APPROVE_ONE_RE|PERMISSION_REPLY_RE|GATE_REPLY_RE) = (.+)$/gm))
      found.push({ file: `${p}/${f}`, name: m[1]!, source: m[2]! })

function refused(texts: string[]): boolean[] {
  const r = Bun.spawnSync(['python3', '-B', '-c', `import json, sys
sys.path.insert(0, sys.argv[1]); import owner
print(json.dumps([bool(owner.answer(t)) for t in json.load(sys.stdin)]))`, join(PLUGINS, 'phone/lib')], { stdin: Buffer.from(JSON.stringify(texts)) })
  if (r.exitCode) throw new Error(r.stderr.toString())
  return JSON.parse(r.stdout.toString())
}

describe('DIVE-12320: an answer typed to a bot is the owner\'s on the phone', () => {
  test('every bot\'s pattern is the one the list was written for', () => {
    for (const name of Object.keys(KNOWN)) expect(found.filter(f => f.name === name).length).toBeGreaterThan(0)
    for (const f of found) expect(`${f.file} ${f.source}`).toBe(`${f.file} ${KNOWN[f.name]}`)
  })
  test('each form a pattern takes is refused, in any case and with a mark at its end', () => {
    for (const [name, forms] of Object.entries(FORMS)) {
      const all = forms.flatMap(t => [t, `  ${t.toUpperCase()} `, ...(name === 'PERMISSION_REPLY_RE' ? [] : [`${t}.`, `${t} !`])])
      for (const t of all) expect([t, KNOWN[name]!.test(t)]).toEqual([t, true])
      expect(all.filter((_, i) => !refused(all)[i])).toEqual([])
    }
  })
  test('ordinary messages are not', () => {
    const plain = ['see you at six', 'approve the design', 'go with the flow', 'yes, maybe', 'no thanks']
    expect(refused(plain)).toEqual(plain.map(() => false))
  })
})
