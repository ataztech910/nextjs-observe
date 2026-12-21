import { isLeakedToolCall } from '../agents/tool-reply.js'

export function isBoardToolReply(text: string): boolean {
  return isLeakedToolCall(text) || /<\/?(?:invoke|parameter|tool_call)\b/i.test(text)
}

export const INCOMPLETE_REPLY = 'The model returned an incomplete answer. Please try again.'

export function asksToEditLayout(text: string): boolean {
  const request = text.trim().toLowerCase().replace(/\s+/g, ' ')
  return /(?:^|[.!?]\s+)(?:пожалуйста,?\s+|можешь\s+|давай,?\s+|теперь\s+|нужно\s+)?(?:сдвин(?:ь|уть)|подвин(?:ь|уть)|перемест(?:и|ить)|перестав(?:ь|ить)|выровн(?:яй|ять)|сблиз(?:ь|ить)|(?:убери|убрать|закрой|закрыть)\s+(?:пустое место|пустоту|пробел|разрыв|зазор|промежуток))(?!\p{L})/u.test(request)
    || /(?:^|[.!?]\s+)(?:please,?\s+|could you\s+|can you\s+|now\s+)?(?:move|shift|align|rearrange|reposition|resize|(?:close|remove|fill) (?:the |that )?gap)\b/.test(request)
}

export function asksForAdviceOnly(text: string): boolean {
  const request = text.toLowerCase().replace(/\s+/g, ' ')
  const explicit = /(?:^|[^\p{L}])(?:не (?:рендер\p{L}*|отрису\p{L}*)|без (?:рендера|изменений(?!\s+\p{L}))|только текстом|ничего не (?:меняй|изменяй))(?!\p{L})/u.test(request)
    || /\b(?:(?:do not|don['’]t) render|without (?:rendering|(?:making )?changes(?!\s+to\b))|(?:text|advice|recommendations) only|read[- ]only|(?:do not|don['’]t) (?:change|modify|edit) (?:anything|the board))\b/.test(request)
  if (explicit) return true
  return !asksToEditLayout(request) && (
    /(?:^|[^\p{L}])не (?:меняй|изменяй|добавляй|создавай|сохраняй|применяй|строй)(?!\p{L})/u.test(request)
    || /\b(?:do not|don['’]t) (?:modify|change|edit|add|create|build|apply|save)\b/.test(request)
  )
}
