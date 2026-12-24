// DIVE-1429: the Yes/No detector (DIVE-332) must fire ONLY on polar (yes/no)
// questions. lodar hit a false ✅Yes/❌No keyboard on "here. what's up?" three
// times — an OPEN wh-question a Yes/No answer can't address. yesNoChoice() is the
// pure core in tna.ts (sibling of optionChoices); server.ts wraps it into the
// keyboard. This pins: wh-questions get NO buttons, polar questions still do.
import { describe, test, expect } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { optionChoices, yesNoChoice } from '../plugins/telegram/tna'

describe('yesNoChoice — wh-questions suppressed (DIVE-1429)', () => {
  const NO = [
    'here. what\'s up?',
    'what\'s up?',
    'how are you?',
    'what do you think?',
    'which one do you want?',
    'why did that fail?',
    'who should own this?',
    'where should I put it?',
    'when do you need it?',
    'Working on it. How should I proceed?',
  ]
  test.each(NO)('no keyboard for open wh-question: %j', q => {
    expect(yesNoChoice(q)).toBe(false)
  })
})

describe('yesNoChoice — polar questions still get buttons', () => {
  const YES = [
    'ready to ship?',
    'should I proceed?',
    'Done. Ship it?',
    'Can you confirm?',
    'Is this good?',
    'Approve?',
  ]
  test.each(YES)('keyboard for polar question: %j', q => {
    expect(yesNoChoice(q)).toBe(true)
  })
})

describe('yesNoChoice — pre-existing carve-outs preserved', () => {
  test('non-question → no keyboard', () => expect(yesNoChoice('on it, working now.')).toBe(false))
  test('"A or B?" choice → no keyboard (falls to option buttons)', () =>
    expect(yesNoChoice('ship now or wait?')).toBe(false))
  test('multiple "?" → no keyboard', () => expect(yesNoChoice('really? are you sure?')).toBe(false))
})

// DIVE-11195: a link or a sentence after the question no longer costs the buttons.
describe('yesNoChoice — the question need not be last (DIVE-11195)', () => {
  const YES = [
    'Have a read. Shall all three go live?\n\nhttps://5dive.com/drafts/three',
    'Drafts: https://x.example/y?v=2 and two more. Shall all three go live?',
    'Have a read. Shall all three go live?\nhttps://x.example/y?v=2&t=1',
    'Have a read. Shall all three go live? t.me/five/12?single',
    'Should I open https://x.example/y?',
    'Shall this go live?\n[the draft](https://x.example/y?v=2)',
    'Post this one?\nlaunch-notes.md',
    '**Shall all three go live?**',
    'Change the key now? I do it myself, and the box keeps running.',
    "Delete it anyway? I'd keep it until Friday.",
    'Can I look on teal-fox now? Read-only, I change nothing.',
    "Merge it now? I'll send you the link after.",
    'Публикуем все три? Сделаю сам, сайт не остановится.',
  ]
  test.each(YES)('buttons: %j', q => expect(yesNoChoice(q)).toBe(true))
})

describe('yesNoChoice — still none with words after the question (DIVE-11195)', () => {
  const NO: [string, string][] = [
    ['two questions', 'Ship it? I can wait. Or shall I hold?'],
    ['two questions around a link', 'Ship it? https://x.example/y Is Friday better?'],
    ['A or B', 'Ship now or wait? Both are ready.'],
    ['A or B around a version', 'Ship 0.5 or 0.6? Both are ready.'],
    ['the other half of a choice', 'Ship it? Or wait until Monday.'],
    ['«A или B»', 'Сейчас или завтра? Оба варианта готовы.'],
    ['what', 'What is next? I am free.'],
    ['which + link', 'Which one goes live?\nhttps://x.example/y'],
    ['how', 'Done. How should I proceed? I have both ready.'],
    ['a wh-word in an earlier clause', 'Of these, which one, the first? Both are ready.'],
    ['ru wh', 'Какой берём? Оба готовы.'],
    ['quoted question', 'I\'ll ask "ready?" later. Then I merge.'],
    ['question in a code block', '```\nReady?\n```\nThat is the draft.'],
    ['question in a blockquote', '> Ready to switch? Start today.\nThat is the draft.'],
    ['only a link has a ?', 'Done: https://x.example/y?v=2'],
    ['asks for something typed', 'Want me to set it up? Tell me which server.'],
    ['asks for something typed (send)', 'Want me to set it up? Then send the logo.'],
    ['asks for something typed (ru)', 'Настроить? Напишите, на каком сервере.'],
    ['a wh-word in the tail', 'Want me to set it up? Which server is up to you.'],
    ['a question to pass on', "Ask it: which tools do you use, and which jobs eat most of the owner's time? That picks the right logos."],
    ['a polar question to pass on', 'Ask it: do you use Slack? That picks the right logos.'],
    ['answers itself', 'Is it live? Yes, since ten.'],
    ['a heading', 'The cause? A stale lock.'],
    ['in brackets', 'I fixed the lock (remember it?) and shipped.'],
    ['a list item', '1. Ship it? Ready.\n2. Hold.'],
    ['a list after it', 'Go on? Steps:\n1. merge\n2. deploy'],
    ['a long tail', 'Tired of tabs? One. Two. Three. Four.'],
  ]
  test.each(NO)('none: %s', (_, q) => expect(yesNoChoice(q)).toBe(false))
  test('the wh-word after "and" counts at the end too', () =>
    expect(yesNoChoice('Ask it: the tools it has, and which jobs take long?')).toBe(false))
})

// DIVE-11455: a condition and an instruction asks the owner nothing.
describe('yesNoChoice — "Lost a phone? Remove it …" is not a question (DIVE-11455)', () => {
  const REPORTED = 'you tap Allow on one that already works. Lost a phone? Remove it under Your server, "Signed-in browsers".\n\nServers already running get this with tonight\'s update.'
  const NO: [string, string][] = [
    ['the reported text', REPORTED],
    ['the reported text, with its "Live:"', `Live: a new phone signs in when ${REPORTED}`],
    ['New here?', 'The guide is up. New here? Start with the first page.'],
    ['Problems?', 'It runs every night. Problems? Tap Help in the app.'],
    ['Questions? with no instruction', 'All set for Monday. Questions? I am around all day.'],
    ['a condition on no list', 'Both plans are in the app. Old card on file? Change it under Billing.'],
    ['Want to …?', 'The number is yours. Want to move it to another server? Open Settings, then Phone.'],
    ['Do you …?', 'Do you have an older phone? You can remove it under Your server.'],
    ["Can't …?", "It is under Reports. Can't see it? Reload the page."],
    ['a failed thing, not an action', 'Update stuck? Restart the app.'],
    ['ru: lost', 'Вход теперь в одно касание. Потеряли телефон? Удалите его в разделе «Ваш сервер».'],
    ['ru: new', 'Впервые здесь? Начните с первой страницы.'],
    ['ru: problems', 'Всё работает. Проблемы? Нажмите «Помощь».'],
    ['ru: a condition on no list', 'Старая карта? Замените её в разделе «Оплата».'],
    ['news, mid-paragraph', 'Live: the new page. Want me to post about it? It takes a minute.'],
    ['news in bold, mid-paragraph', '**Ready.** The page is up. Shall I post about it? It takes a minute.'],
  ]
  test.each(NO)('none: %s', (_, q) => expect(yesNoChoice(q)).toBe(false))

  const YES: [string, string][] = [
    ['what I do next', 'Change the key now? I do it myself.'],
    ['an action, then an instruction', 'Merge it now? Check the preview first.'],
    ['names me', 'Want me to remove the old phone? Open the app to see it.'],
    ['is it …', 'Is the draft good? Have a look at the page.'],
    ['ru: an action, then an instruction', 'Публикуем все три? Посмотрите черновик.'],
    ['ru: infinitive', 'Удалить старый телефон? Проверьте список.'],
    ['news, the question ends it', 'Live: the new page. Shall I post about it?'],
    ['news, a link under the question', 'Live: the new page. Shall I post about it?\nhttps://x.example/y'],
    ['news, the question in its own paragraph', 'Ready: three drafts.\n\nShall all three go live? I do it myself.'],
    ['"Ready" is the question', 'Ready to ship? I do it myself.'],
  ]
  test.each(YES)('buttons: %s', (_, q) => expect(yesNoChoice(q)).toBe(true))
})

describe('a numbered choice still wins, and the opt-out still holds (DIVE-11195)', () => {
  const CHOICE = 'Ship which one?\n1. ⭐ the short draft\n2. the long draft'
  test('a choice list gets option buttons, not Yes/No', () => {
    expect(optionChoices(CHOICE)).toHaveLength(2)
    expect(yesNoChoice(CHOICE)).toBe(false)
  })
  test('server.ts strips the marker before it looks for a question', () => {
    const src = readFileSync(join(import.meta.dir, '..', 'plugins', 'telegram', 'server.ts'), 'utf8')
    const fn = src.slice(src.indexOf('function yesNoButtons('))
    expect(fn.indexOf('YN_SUPPRESS.test(text)')).toBeGreaterThan(0)
    expect(fn.indexOf('YN_SUPPRESS.test(text)')).toBeLessThan(fn.indexOf('!yesNoChoice(text)'))
  })
})

// Parity: the wh-guard must live in every shipped tna.ts, not just the baseline,
// or a fork DM regresses the exact bug we just fixed.
describe('yesNoChoice shipped across all telegram plugins (DIVE-1429 parity)', () => {
  const PLUGINS = join(import.meta.dir, '..', 'plugins')
  const ALL = ['telegram', 'telegram-grok', 'telegram-codex', 'telegram-agy', 'telegram-pi', 'telegram-opencode']
  test.each(ALL)('%s/tna.ts exports yesNoChoice with the wh-opener guard', p => {
    const src = readFileSync(join(PLUGINS, p, 'tna.ts'), 'utf8')
    expect(src).toContain('export function yesNoChoice')
    expect(src).toMatch(/WH_OPENER_RE\s*=\s*\/\^\(what\|which\|who/)
  })
  test.each(ALL)('%s/tna.ts is the same file (DIVE-11195)', p =>
    expect(readFileSync(join(PLUGINS, p, 'tna.ts'), 'utf8')).toBe(readFileSync(join(PLUGINS, 'telegram', 'tna.ts'), 'utf8')))
})
