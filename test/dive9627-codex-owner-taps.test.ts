// DIVE-9627: the owner's buttons and gates on a Codex seat. Before this, each of
// these taps reached the Codex bridge and fell off its callback router: nothing
// answered. One arm per tap, each driving the Codex handler (owner-taps.ts) with a
// fake Telegram and a fake 5dive, plus the server.ts wiring that reaches it.

import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  routeOwnerTap, isOwnerTap, cardGateButtons, proposeAccess, handleUsersShared, tryGateReply,
  NOT_ON_THIS_SEAT, type OwnerTapDeps, type TapCtx, type PrivResult, type Envelope,
} from '../plugins/telegram-codex/owner-taps.ts'
import { optionsTag } from '../plugins/telegram-codex/taskcard.ts'
import type { AccessLike } from '../plugins/telegram-codex/accessreq.ts'

const CODEX = join(import.meta.dir, '..', 'plugins', 'telegram-codex')
const OWNER = 111
const GUEST = 222
const HEX12 = 'abcdef012345'
const HEX32 = '0123456789abcdef0123456789abcdef'
const HEX48 = '0123456789abcdef0123456789abcdef0123456789abcdef'
const HEX64 = HEX32 + HEX32

type Call = { args: string[]; stdin?: string }

function rig(opts: {
  sudo?: (args: string[]) => PrivResult
  run?: (args: string[]) => Envelope
  access?: AccessLike
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dive9627-'))
  let access: AccessLike = opts.access ?? { allowFrom: [String(OWNER), String(GUEST)], pending: {} }
  const sudoCalls: Call[] = []
  const runCalls: string[][] = []
  const notes: string[] = []
  const deps: OwnerTapDeps = {
    loadAccess: () => JSON.parse(JSON.stringify(access)),
    saveAccess: a => { access = JSON.parse(JSON.stringify(a)) },
    accessReqFile: join(dir, 'access-requests.json'),
    run5dive: async args => { runCalls.push(args); return opts.run ? opts.run(args) : { ok: true, data: {} } },
    sudo: async (args, o) => { sudoCalls.push({ args, stdin: o.stdin }); return opts.sudo ? opts.sudo(args) : { code: 0, stdout: '', stderr: '' } },
    bare5dive: async () => '',
    notifyAgent: (_chat, _from, content) => { notes.push(content) },
    buildTaskDetail: async id => ({ text: `card ${id}` }),
    log: () => {},
  }
  return { deps, sudoCalls, runCalls, notes, dir, access: () => access }
}

function tap(data: string, over: Partial<TapCtx> = {}) {
  const seen = { answers: [] as (string | undefined)[], edits: [] as { text: string; extra?: any }[], dropped: 0, replies: [] as string[] }
  const t: TapCtx = {
    data,
    from: { id: OWNER, username: 'owner' },
    chatId: String(OWNER),
    chatType: 'private',
    messageId: 7,
    messageText: 'the message',
    answer: async text => { seen.answers.push(text) },
    edit: async (text, extra) => { seen.edits.push({ text, extra }); return true },
    dropButtons: async () => { seen.dropped++ },
    reply: async text => { seen.replies.push(text) },
    ...over,
  }
  return { t, seen }
}

describe('DIVE-9627: routing', () => {
  test('a tap that is not an owner button is left to the rest of the router', async () => {
    const r = rig()
    for (const data of ['yn:yes', 'opt:1', 'tna:5:approved', 'esc:5', 'ctx:new', 'tgcodex:allow:x']) {
      expect(isOwnerTap(data)).toBe(false)
      expect(await routeOwnerTap(tap(data).t, r.deps)).toBe(false)
    }
  })

  test('a stranger tapping an owner button is refused and nothing runs', async () => {
    const r = rig()
    const { t, seen } = tap(`bap:${HEX12}:${HEX32}`, { from: { id: 999 } })
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(seen.answers).toEqual(['Not authorized.'])
    expect(r.sudoCalls.length + r.runCalls.length).toBe(0)
  })
})

describe('DIVE-9627: browser owner-ask Approve / Decline', () => {
  test('bap: is relayed to root as owner-ask tap with the tapper id, and the message says what happened', async () => {
    const r = rig({ sudo: () => ({ code: 0, stdout: JSON.stringify({ ok: true, data: { result: 'approved', id: 'ask-1' } }), stderr: '' }) })
    const data = `bap:${HEX12}:${HEX32}`
    const { t, seen } = tap(data)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.sudoCalls[0]!.args).toEqual(['--json', 'owner-ask', 'tap', data, `--tap-uid=${OWNER}`])
    expect(seen.edits[0]!.text).toBe('the message\n\n✅ Approved — ask-1')
    expect(r.notes).toEqual([])
  })

  test('bdn: on a seat without the sudo line says so instead of spinning', async () => {
    const r = rig({ sudo: () => ({ code: 1, stdout: '', stderr: 'sudo: a password is required' }) })
    const { t, seen } = tap(`bdn:${HEX12}:${HEX32}`)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(seen.answers).toEqual([NOT_ON_THIS_SEAT])
    expect(seen.edits).toEqual([])
  })
})

describe('DIVE-9627: browser Connect <site>', () => {
  test('bconn: hands the code to root on stdin and edits in the viewer link, then tells the agent', async () => {
    const url = `https://box.example.com/browser/viewer/github.com/${HEX64}`
    const r = rig({ sudo: () => ({ code: 0, stdout: `site=github.com\nurl=${url}\nexpires=10 min\ndone=${HEX48}\n`, stderr: '' }) })
    const { t, seen } = tap(`bconn:${HEX48}`)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.sudoCalls[0]!.args).toEqual(['browser', '_connect'])
    expect(r.sudoCalls[0]!.stdin).toBe(`tap\0${HEX48}\0${OWNER}\0`)
    expect(seen.dropped).toBe(1)
    expect(seen.edits[0]!.text).toContain(url)
    expect(seen.edits[0]!.extra?.reply_markup).toBeTruthy()
    expect(r.notes.length).toBe(1)
  })

  test('bdone: reports root\'s verdict to the owner and the agent', async () => {
    const r = rig({ sudo: () => ({ code: 0, stdout: 'site=github.com\nstatus_rc=0\nstatus=authenticated\n', stderr: '' }) })
    const { t, seen } = tap(`bdone:${HEX48}`)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.sudoCalls[0]!.stdin).toBe(`done\0${HEX48}\0${OWNER}\0`)
    expect(seen.edits.length).toBe(1)
    expect(r.notes[0]).toContain('authenticated')
  })
})

describe('DIVE-9627: knock Allow / Admin / No', () => {
  test('kn: runs people knock answer with the proof and edits the outcome', async () => {
    const r = rig({ sudo: () => ({ code: 0, stdout: JSON.stringify({ ok: true, data: { answer: 'allow', agent: 'sam' } }), stderr: '' }) })
    const { t, seen } = tap(`kn:42:allow:${HEX32}`)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.sudoCalls[0]!.args).toEqual(['people', 'knock', 'answer', '42', 'allow', `--proof=${HEX32}`, `--by=telegram:${OWNER}`, '--json'])
    expect(seen.edits[0]!.text).toContain('Allowed')
  })

  test('kn: from a guest (allowed to write, not an owner) changes nothing', async () => {
    const r = rig()
    const { t, seen } = tap(`kn:42:admin:${HEX32}`, { from: { id: GUEST } })
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.sudoCalls.length).toBe(0)
    expect(seen.answers[0]).toContain('Only the owner')
  })
})

describe('DIVE-9627: access request Allow / No and the pick-a-person reply', () => {
  test('access_request sends the owner Allow / No; the owner\'s Allow adds the person and tells the agent', async () => {
    const r = rig({ access: { allowFrom: [String(OWNER)], pending: {} } })
    const sent: { chat: string; text: string; extra: any }[] = []
    const io = {
      ...r.deps,
      fixed: () => null,
      sendMessage: async (chat: string, text: string, extra?: any) => { sent.push({ chat, text, extra }) },
      getChat: async () => ({ type: 'private', first_name: 'Masha', username: 'masha' }),
    }
    const said = await proposeAccess({ who: '333' }, io)
    expect(said).toContain('Sent your owner a request')
    expect(r.access().allowFrom).toEqual([String(OWNER)])
    expect(sent[0]!.chat).toBe(String(OWNER))
    const allow = sent[0]!.extra.reply_markup.inline_keyboard[0][0].callback_data as string
    expect(allow).toMatch(/^acc:[0-9a-f]{12}:y$/)
    const { t, seen } = tap(allow)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.access().allowFrom).toEqual([String(OWNER), '333'])
    expect(r.sudoCalls[0]!.args).toEqual(['agent', '_telegram_open'])
    expect(seen.edits[0]!.text).toContain('Masha')
    expect(r.notes[0]).toContain('[access]')
    // A second tap finds nothing to apply.
    const again = tap(allow)
    await routeOwnerTap(again.t, r.deps)
    expect(r.access().allowFrom).toEqual([String(OWNER), '333'])
  })

  test('acc: No declines and the guest\'s own tap changes nothing', async () => {
    const r = rig({ access: { allowFrom: [String(OWNER)], pending: {} } })
    const sent: any[] = []
    await proposeAccess({ who: '333' }, {
      ...r.deps, fixed: () => null,
      sendMessage: async (_c: string, _t: string, extra?: any) => { sent.push(extra) },
      getChat: async () => ({ type: 'private', first_name: 'Masha' }),
    })
    const no = sent[0].reply_markup.inline_keyboard[0][1].callback_data as string
    const { t, seen } = tap(no)
    await routeOwnerTap(t, r.deps)
    expect(seen.edits[0]!.text.length).toBeGreaterThan(0)
    expect(r.access().allowFrom).toEqual([String(OWNER)])
    expect(r.notes[0]).toContain('[access]')
  })

  test('access_request on a static bridge refuses before sending anything', async () => {
    const r = rig()
    await expect(proposeAccess({ who: '333' }, {
      ...r.deps, fixed: () => 'access is static on this box, so it cannot change from chat',
      sendMessage: async () => { throw new Error('must not send') },
      getChat: async () => ({ type: 'private' }),
    })).rejects.toThrow('static')
  })

  test('the pick-a-person keyboard: the owner\'s shared user is added', async () => {
    const r = rig({ access: { allowFrom: [String(OWNER)], pending: {} } })
    const sent: any[] = []
    await proposeAccess({}, {
      ...r.deps, fixed: () => null,
      sendMessage: async (_c: string, _t: string, extra?: any) => { sent.push(extra) },
      getChat: async () => ({ type: 'private' }),
    })
    const requestId = sent[0].reply_markup.keyboard[0][0].request_users.request_id as number
    const replies: string[] = []
    const handled = await handleUsersShared({
      chatType: 'private', chatId: String(OWNER), from: { id: OWNER }, requestId,
      users: [{ user_id: 444, first_name: 'Ivan' }],
    }, async text => { replies.push(text) }, r.deps)
    expect(handled).toBe(true)
    expect(r.access().allowFrom).toContain('444')
    expect(replies[0]).toContain('Ivan')
  })
})

describe('DIVE-9627: council veto and ballot', () => {
  test('veto: exercises the veto as root, DM only, and never echoes the nonce', async () => {
    const r = rig()
    const nonce = '0123456789abcdef01'
    const { t, seen } = tap(`veto:receipt01:${nonce}`)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.sudoCalls[0]!.args).toEqual(['council', 'veto', 'exercise', '--receipt=receipt01', `--nonce=${nonce}`])
    expect(seen.edits[0]!.text).toBe("Stopped. It won't happen.")
    expect(JSON.stringify(seen)).not.toContain(nonce)
    const group = tap(`veto:receipt01:${nonce}`, { chatType: 'group' })
    const r2 = rig()
    await routeOwnerTap(group.t, r2.deps)
    expect(r2.sudoCalls.length).toBe(0)
  })

  test('veto: a tap that comes too late says so in the message, not in a second answer', async () => {
    const r = rig({ sudo: () => ({ code: 1, stdout: '', stderr: 'error: veto window expired (past veto_posthoc=172800s from seal)' }) })
    const { t, seen } = tap('veto:receipt01:0123456789abcdef01')
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(seen.edits.map(e => e.text)).toEqual(['Too late, it already went ahead.'])
    expect(seen.answers).toEqual(['Stopping…'])
  })

  test('cvote: casts the ballot; a refused one drops the buttons', async () => {
    const r = rig({ sudo: () => ({ code: 5, stdout: '', stderr: 'ballot closed' }) })
    const { t, seen } = tap(`cvote:ref1:a:${HEX32}`)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.sudoCalls[0]!.args).toEqual(['council', 'ballot-tap', '--ref=ref1', '--vote=a', `--nonce=${HEX32}`])
    expect(seen.dropped).toBe(1)
    expect(seen.answers.at(-1)).toContain('Vote not recorded')
  })
})

describe('DIVE-9627: the /task card gate and wake buttons', () => {
  const gate = { id: 5, ident: 'DIVE-5', status: 'blocked', need_type: 'decision', need_options: 'ship it|hold it', recommend: 'ship it', tier: 1, gate_live: 1, needs_human: 1 }

  test('the card offers one button per option, and a tap answers through task answer with the channel proof', async () => {
    const kb: string[] = []
    cardGateButtons(gate, true, true, { text: (_l, d) => kb.push(d), row: () => {} })
    const tag = optionsTag(gate.need_options)
    expect(kb).toEqual([`gans:5:0:${tag}`, `gans:5:1:${tag}`])
    const r = rig({ run: args => args[1] === 'show' ? { ok: true, data: { task: gate } } : { ok: true, data: {} } })
    const { t, seen } = tap(kb[0]!)
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    const answer = r.runCalls.find(a => a[1] === 'answer')!
    expect(answer.slice(0, 3)).toEqual(['task', 'answer', '5'])
    expect(answer).toContain(`--channel-proof=${OWNER}`)
    expect(answer).toContain('--human')
    expect(seen.answers[0]).toContain('Answered')
    expect(seen.edits.at(-1)!.text).toBe('card 5')
  })

  test('gans: against a re-optioned gate is refused, not answered', async () => {
    const r = rig({ run: args => args[1] === 'show' ? { ok: true, data: { task: { ...gate, need_options: 'a|b|c' } } } : { ok: true, data: {} } })
    const { t, seen } = tap(`gans:5:0:${optionsTag(gate.need_options)}`)
    await routeOwnerTap(t, r.deps)
    expect(r.runCalls.some(a => a[1] === 'answer')).toBe(false)
    expect(seen.answers[0]).toContain('options changed')
  })

  test('a hard gate gets «Answer this gate»; gresend: asks the CLI to re-send its sealed alert', async () => {
    const kb: string[] = []
    cardGateButtons({ ...gate, tier: 2 }, true, true, { text: (_l, d) => kb.push(d), row: () => {} })
    expect(kb).toEqual(['gresend:5'])
    const r = rig({ run: () => ({ ok: true, data: { sent: 1 } }) })
    const { t, seen } = tap('gresend:5')
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.runCalls[0]).toEqual(['task', 'inbox', '--send', '--only=5', `--channel-proof=${OWNER}`, '--json'])
    expect(seen.answers[0]).toContain('Sent')
  })

  test('a parked row gets ⏰ Wake now; twake: unparks it', async () => {
    const kb: string[] = []
    cardGateButtons({ id: 9, status: 'blocked', parked_at: 'x', wake_at: 'y' }, false, false, { text: (_l, d) => kb.push(d), row: () => {} })
    expect(kb).toEqual(['twake:9'])
    const r = rig()
    const { t, seen } = tap('twake:9')
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.runCalls[0]).toEqual(['task', 'unpark', '9', '--json'])
    expect(seen.answers[0]).toContain('Woken')
  })

  test('gclearall clears the recommended gates with the channel proof', async () => {
    const r = rig({ run: () => ({ ok: true, data: { cleared: 2 } }) })
    const { t, seen } = tap('gclearall')
    expect(await routeOwnerTap(t, r.deps)).toBe(true)
    expect(r.runCalls[0]).toEqual(['task', 'clear-recs', `--channel-proof=${OWNER}`, '--from=telegram', '--json'])
    expect(seen.answers[0]).toBe('✅ Cleared 2 recommended gates')
  })
})

describe('DIVE-9627: a typed «DIVE-N <answer>» clears the gate (DIVE-2818 on Codex)', () => {
  const approval = { ident: 'DIVE-77', need_type: 'approval', need_answered_at: null, status: 'blocked' }

  test('in the owner\'s DM it answers with the message as evidence', async () => {
    const r = rig({ run: args => args[1] === 'show' ? { ok: true, data: { task: approval } } : { ok: true, data: {} } })
    const replies: string[] = []
    let reacted = 0
    const handled = await tryGateReply(
      { text: 'DIVE-77 approved', chatId: String(OWNER), chatType: 'private', messageId: 31, from: { id: OWNER } },
      { run5dive: r.deps.run5dive, loadAccess: r.deps.loadAccess, reply: async t => { replies.push(t) }, react: () => { reacted++ } },
    )
    expect(handled).toBe(true)
    expect(r.runCalls[1]).toEqual(['task', 'answer', 'DIVE-77', '--value=approved', `--channel-proof=${OWNER}`, '--channel-msg=31', '--json'])
    expect(reacted).toBe(1)
    expect(replies[0]).toContain('Answered DIVE-77')
  })

  test('a group message, or chat that only names a ticket, is relayed to the agent as before', async () => {
    const r = rig({ run: () => ({ ok: true, data: { task: approval } }) })
    const io = { run5dive: r.deps.run5dive, loadAccess: r.deps.loadAccess, reply: async () => {}, react: () => {} }
    expect(await tryGateReply({ text: 'DIVE-77 approved', chatId: '-100', chatType: 'supergroup', from: { id: OWNER } }, io)).toBe(false)
    expect(await tryGateReply({ text: 'DIVE-77 looks good to me but wait', chatId: String(OWNER), chatType: 'private', messageId: 3, from: { id: OWNER } }, io)).toBe(false)
    expect(r.runCalls.some(a => a[1] === 'answer')).toBe(false)
  })
})

describe('DIVE-9627: server.ts reaches the handlers', () => {
  const src = readFileSync(join(CODEX, 'server.ts'), 'utf8')

  test('the callback router asks owner-taps first, before any agent-bound tap', () => {
    const router = src.indexOf("bot.on('callback_query:data'")
    const owner = src.indexOf('routeOwnerTap(tapCtxOf(ctx), ownerTapDeps())', router)
    const yn = src.indexOf('const ynM = ', router)
    expect(router).toBeGreaterThan(0)
    expect(owner).toBeGreaterThan(router)
    expect(owner).toBeLessThan(yn)
  })

  test('access_request is a tool, users_shared is handled, typed gate answers run before the relay', () => {
    expect(src).toContain("name: 'access_request'")
    expect(src).toContain("case 'access_request':")
    expect(src).toContain("bot.on('message:users_shared'")
    const ingest = src.indexOf('async function ingest(')
    const gr = src.indexOf('tryGateReply(', ingest)
    const enq = src.indexOf('enqueueInbound({', ingest)
    expect(gr).toBeGreaterThan(ingest)
    expect(gr).toBeLessThan(enq)
    expect(src).toContain('cardGateButtons(t, gateLive, gateNeedsHuman, keyboard)')
  })

  test('the copied helpers match the Claude plugin byte for byte', () => {
    for (const f of ['owner-ask.ts', 'knocktap.ts', 'guardtap.ts', 'browser-connect.ts', 'gatereply.ts', 'council.ts', 'taskcard.ts']) {
      expect(readFileSync(join(CODEX, f), 'utf8')).toBe(readFileSync(join(CODEX, '..', 'telegram', f), 'utf8'))
    }
  })
})
