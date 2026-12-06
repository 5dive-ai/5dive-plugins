// DIVE-10003 (DIVE-9861 gap 3): the live step under a reply in the app chat
// ("Running the tests…") stayed English in a non-English (ru) chat. The status-label hook
// writes either a fixed phrase (lib/status-label.ts) or the model's own one-line
// description of a command, which it writes in English whatever the chat is in.
// The rest of the reply follows the chat's language, so the step does too:
//   - an English chat, or a step already in the chat's language: shown as is;
//   - otherwise the fixed phrase in the chat's language (the hook's `generic`,
//     the phrase for that tool with no description), never the English words;
//   - a phrase with no translation: the plain "working" in the chat's language.
// Pure, so the rules are testable without a session.

import { textLang } from './hooks/lib/terms.ts'
import type { Lang } from './hooks/lib/lite.ts'

const RU: Record<string, string> = {
  'Reading files': 'Читаю файлы',
  'Editing files': 'Правлю файлы',
  'Searching files': 'Ищу в файлах',
  'Reading a web page': 'Читаю веб-страницу',
  'Searching the web': 'Ищу в интернете',
  'Planning': 'Планирую',
  'Waiting for your answer': 'Жду вашего ответа',
  'Loading a skill': 'Загружаю навык',
  'Running a command': 'Выполняю команду',
  'Working with a helper': 'Работаю с помощником',
  'Using a tool': 'Использую инструмент',
  'Working': 'Работаю',
}

/** The step to show in a chat whose person writes in `lang`; null = show no step. */
export function statusInLang(label: string, generic: string | null | undefined, lang: Lang): string | null {
  if (!label) return null
  if (lang === 'en') return label
  if (textLang(label) === lang) return label
  return RU[label] ?? (generic ? RU[generic] : undefined) ?? RU['Working']
}
