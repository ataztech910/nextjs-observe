/** Replay links are local during the semantic recording pilot. */
export function semanticReplayOrigin(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?\/?$/.test(value)) return
  try { return new URL(value).origin } catch { return undefined }
}
