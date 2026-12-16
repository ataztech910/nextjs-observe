import { isLeakedToolCall } from '../agents/tool-reply.js'

export function isBoardToolReply(text: string): boolean {
  return isLeakedToolCall(text) || /<\/?(?:invoke|parameter|tool_call)\b/i.test(text)
}

export const INCOMPLETE_REPLY = 'The model returned an incomplete answer. Please try again.'

export function asksForAdviceOnly(text: string): boolean {
  const request = text.toLowerCase().replace(/\s+/g, ' ')
  return /(?:^|[^\p{L}])(?:не (?:рендер\p{L}*|отрису\p{L}*|меняй|изменяй|добавляй|создавай|сохраняй|применяй|строй)|без (?:рендера|изменений)|только текстом)(?!\p{L})/u.test(request)
    || /\b(?:(?:do not|don['’]t) (?:render|modify|change|edit|add|create|build|apply|save)|without (?:rendering|(?:making )?changes)|(?:text|advice|recommendations) only)\b/.test(request)
}
