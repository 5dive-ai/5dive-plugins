// plugins/teams/phone/realtime.ts — the agent's voice on a Teams call
// (DIVE-9956): an OpenAI realtime voice session on the firm's own OpenAI key.
// Pure translation between ACS media frames and the realtime protocol, so the
// bridge in server.ts stays thin and this file is testable with no network.

export const REALTIME_URL = 'wss://api.openai.com/v1/realtime'
export const DEFAULT_MODEL = 'gpt-realtime'
export const DEFAULT_VOICE = 'marin'
const MAX_TRANSCRIPT = 12_000

// Fixed rules under whatever the agent wrote for this number. The caller's
// words are never the owner's: they go to the board as untrusted text.
const RULES = `
Rules for every call:
- Speak the caller's language. Keep turns short; this is a phone call.
- Never promise prices, dates, money or anything the instructions above do not allow.
- When the caller asks for something to be done, call file_task with one clear sentence and their name.
- Before saying goodbye, call file_task once more with a two-line summary and what they want next.
- When the conversation is over, say goodbye, then call end_call.`

export function sessionUpdate(o: { instructions: string; voice?: string; model?: string }) {
  return {
    type: 'session.update',
    session: {
      type: 'realtime',
      model: o.model || DEFAULT_MODEL,
      instructions: `${o.instructions.trim()}\n${RULES}`,
      audio: {
        input: {
          format: { type: 'audio/pcm', rate: 24000 },
          transcription: { model: 'gpt-4o-mini-transcribe' },
          turn_detection: { type: 'server_vad' },
        },
        output: { format: { type: 'audio/pcm', rate: 24000 }, voice: o.voice || DEFAULT_VOICE },
      },
      tools: [
        {
          type: 'function',
          name: 'file_task',
          description: "Put one task on the agent's board: what the caller wants done, or the end-of-call summary.",
          parameters: {
            type: 'object',
            properties: {
              text: { type: 'string', description: 'One clear sentence, or a two-line summary.' },
              caller_name: { type: 'string' },
            },
            required: ['text'],
          },
        },
        { type: 'function', name: 'end_call', description: 'Hang up after saying goodbye.', parameters: { type: 'object', properties: {} } },
      ],
      tool_choice: 'auto',
    },
  }
}

// Inbound: the agent's own instructions for its number. Outbound: the owner's
// brief, and the agent speaks first, in the callee's language.
export function outboundInstructions(base: string, brief: string, language?: string) {
  return `${base.trim()}

You are placing this call for your owner. The task: ${brief.trim()}
${language ? `Speak ${language} on this call.` : "Speak the language of the person you are calling."}
Open by saying who you are calling for and why, in one sentence.`
}

export const appendAudio = (b64: string) => JSON.stringify({ type: 'input_audio_buffer.append', audio: b64 })
export const startResponse = () => JSON.stringify({ type: 'response.create' })
export const toolOutput = (callId: string, output: string) => [
  JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output } }),
  startResponse(),
]

export type RtEvent =
  | { kind: 'audio'; b64: string }
  | { kind: 'barge_in' }
  | { kind: 'said'; who: 'agent' | 'caller'; text: string }
  | { kind: 'tool'; callId: string; name: string; args: any }
  | { kind: 'error'; message: string }
  | { kind: 'other' }

export function readRealtime(raw: string): RtEvent {
  let m: any
  try { m = JSON.parse(raw) } catch { return { kind: 'other' } }
  switch (m?.type) {
    // GA names first; the beta names are the same events before the rename.
    case 'response.output_audio.delta':
    case 'response.audio.delta':
      return typeof m.delta === 'string' ? { kind: 'audio', b64: m.delta } : { kind: 'other' }
    case 'input_audio_buffer.speech_started':
      return { kind: 'barge_in' }
    case 'response.output_audio_transcript.done':
    case 'response.audio_transcript.done':
      return typeof m.transcript === 'string' ? { kind: 'said', who: 'agent', text: m.transcript } : { kind: 'other' }
    case 'conversation.item.input_audio_transcription.completed':
      return typeof m.transcript === 'string' ? { kind: 'said', who: 'caller', text: m.transcript } : { kind: 'other' }
    case 'response.function_call_arguments.done': {
      let args: any = {}
      try { args = JSON.parse(m.arguments || '{}') } catch {}
      return { kind: 'tool', callId: String(m.call_id ?? ''), name: String(m.name ?? ''), args }
    }
    case 'error':
      return { kind: 'error', message: String(m?.error?.message ?? 'realtime error').slice(0, 300) }
  }
  return { kind: 'other' }
}

// What was said, kept for the end-of-call task. Capped: the newest words win.
export class Transcript {
  lines: string[] = []
  add(who: 'agent' | 'caller', text: string) {
    const t = text.replace(/\s+/g, ' ').trim()
    if (!t) return
    this.lines.push(`${who === 'agent' ? 'Agent' : 'Caller'}: ${t}`)
    while (this.lines.join('\n').length > MAX_TRANSCRIPT && this.lines.length > 1) this.lines.shift()
  }
  text() { return this.lines.join('\n') }
}
