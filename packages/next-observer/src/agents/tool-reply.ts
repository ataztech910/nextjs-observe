export function isLeakedToolCall(text: string): boolean {
  return /^\s*(?:```(?:json)?\s*)?\{\s*"tool_call"\s*:/.test(text)
}
