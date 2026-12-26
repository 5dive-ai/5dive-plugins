// DIVE-11822: someone new writes to this agent's own Telegram bot, and the
// owner is asked in the app and on Telegram, not through a code and a terminal.
//
// A first message under dmPolicy=pairing runs, on a 5dive host,
//   sudo -n 5dive people knock file --channel=telegram --sender=<id> --name=<name> --json
// (the seat's own sudoers line; root takes the agent from the caller, never from
// argv). The person then shows in the Team tab, the owner gets the Allow / Admin
// / No card, and Allow puts them in this bot's allowFrom. The person is told, in
// their language, that the owner has been asked.
//
// The pairing code stays for every case a knock cannot serve:
//   - nobody is paired yet: the first person IS the owner (groupjoin.ts
//     nextOwners), and there is nobody to ask;
//   - no 5dive CLI on this host, no sudoers line, the CLI's cap of waiting
//     people, or any other answer that is not a filed knock.
// The CLI keeps one knock per sender and a No stays a No.
//
// Byte-identical in telegram and telegram-codex. Effects are injected: server.ts
// long-polls Telegram on import, so the suite cannot load it.

import { joinLang, type JoinLang } from './groupjoin.ts'

/** Told to a new person once their request is with the owner. */
export const OWNER_ASKED: Record<JoinLang, string> = {
  en: "Hi! I've asked my owner to let you in. Please message me again a little later.",
  ru: 'Привет! Я отправил владельцу запрос на доступ для вас. Напишите мне чуть позже.',
  zh: '你好！我已请主人允许你和我聊天。请稍后再给我发消息。',
  tr: 'Merhaba! Sahibimden size izin vermesini istedim. Lütfen biraz sonra tekrar yazın.',
  es: '¡Hola! Le he pedido permiso a mi propietario para que puedas hablar conmigo. Escríbeme de nuevo un poco más tarde.',
  ar: 'مرحبًا! طلبتُ من مالكي السماح لك بمراسلتي. راسلني مرة أخرى بعد قليل.',
  pt: 'Olá! Pedi ao meu proprietário que libere seu acesso. Escreva para mim de novo daqui a pouco.',
  de: 'Hallo! Ich habe meinen Besitzer gebeten, dich freizuschalten. Schreib mir bitte etwas später noch einmal.',
  fr: "Bonjour ! J'ai demandé à mon propriétaire de vous donner accès. Réécrivez-moi un peu plus tard.",
  ja: 'こんにちは！オーナーにあなたとの会話の許可をお願いしました。少し後でもう一度メッセージを送ってください。',
  ko: '안녕하세요! 소유자에게 대화 허용을 요청했어요. 잠시 후 다시 메시지를 보내 주세요.',
}

/** Told to someone the owner has already said No to. */
export const OWNER_SAID_NO: Record<JoinLang, string> = {
  en: "Hi! I can't chat with you here, sorry.",
  ru: 'Привет! К сожалению, я не могу общаться с вами здесь.',
  zh: '你好！抱歉，我无法在这里和你聊天。',
  tr: 'Merhaba! Üzgünüm, burada sizinle sohbet edemiyorum.',
  es: '¡Hola! Lo siento, no puedo hablar contigo aquí.',
  ar: 'مرحبًا! عذرًا، لا يمكنني الدردشة معك هنا.',
  pt: 'Olá! Desculpe, não posso conversar com você aqui.',
  de: 'Hallo! Leider kann ich hier nicht mit dir chatten.',
  fr: 'Bonjour ! Désolé, je ne peux pas discuter avec vous ici.',
  ja: 'こんにちは！申し訳ありませんが、ここではお話しできません。',
  ko: '안녕하세요! 죄송하지만 여기서는 대화할 수 없어요.',
}

const USER_ID = /^[1-9]\d{0,19}$/

/** argv after `sudo -n`, or null when the sender is not a Telegram user id. */
export function tgKnockArgs(senderId: string, name: string): string[] | null {
  if (!USER_ID.test(senderId)) return null
  const clean = [...name.replace(/[\u0000-\u001f\u007f]/g, '').trim()].slice(0, 80).join('')
  const args = ['5dive', 'people', 'knock', 'file', '--channel=telegram', `--sender=${senderId}`]
  if (clean) args.push(`--name=${clean}`)
  args.push('--json')
  return args
}

/** What the CLI said: filed (or already waiting), refused earlier, or not filed. */
export function tgKnockStatus(stdout: string): 'pending' | 'denied' | 'none' {
  try {
    const r = JSON.parse(stdout.trim().split('\n').filter(Boolean).pop() ?? '')
    const st = r?.ok === true ? r.data?.status : null
    return st === 'pending' || st === 'denied' ? st : 'none'
  } catch {
    return 'none'
  }
}

export type Stranger = {
  code: string
  isResend: boolean
  senderId: string
  /** the name Telegram shows */
  name: string
  /** Telegram's language_code */
  lang?: string
}

export type AskIO = {
  /** the 5dive CLI is on this host */
  on5dive: boolean
  allowFrom: readonly string[]
  /** the pending entry's `asked` flag: the owner has this one, no code was shown */
  asked: (code: string) => boolean
  setAsked: (code: string, on: boolean) => void
  /** `sudo -n <args>`; resolves to stdout, whatever the exit code */
  run: (args: string[]) => Promise<string>
  say: (text: string) => Promise<unknown>
  /** the pairing code message, as before this file */
  sayCode: () => Promise<unknown>
}

/** Answer a stranger's DM. Never await it in the update handler: the CLI also
 *  sends the owner's card, and the next person's message must not wait for it. */
export async function answerStranger(s: Stranger, io: AskIO): Promise<'asked' | 'denied' | 'quiet' | 'code'> {
  if (s.isResend) {
    if (io.asked(s.code)) return 'quiet'
    await io.sayCode()
    return 'code'
  }
  const args = io.on5dive && io.allowFrom.some(id => USER_ID.test(id)) ? tgKnockArgs(s.senderId, s.name) : null
  if (args) {
    // Set before the call, so a second message during it does not show a code.
    io.setAsked(s.code, true)
    const st = tgKnockStatus(await io.run(args).catch(() => ''))
    if (st !== 'none') {
      await io.say((st === 'denied' ? OWNER_SAID_NO : OWNER_ASKED)[joinLang(s.lang)])
      return st === 'denied' ? 'denied' : 'asked'
    }
    io.setAsked(s.code, false)
  }
  await io.sayCode()
  return 'code'
}
