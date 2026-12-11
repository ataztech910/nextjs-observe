export async function semanticRequest<T>(path: string, input?: unknown): Promise<T> {
  const response = await fetch('/api/semantic/' + path, input === undefined ? undefined : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error ?? `Request failed (${response.status}).`)
  return value
}
