import { SettingsError } from './ai.js'

export async function readN8n(
  request: typeof fetch, url: string, key: string, path: string, signal: AbortSignal, allowMissing = false,
): Promise<unknown> {
  let response: Response
  try {
    response = await request(url + '/api/v1' + path, {
      headers: { accept: 'application/json', 'X-N8N-API-KEY': key }, redirect: 'manual', signal,
    })
  } catch {
    throw new SettingsError(502, signal.aborted ? 'The n8n connection check timed out.' : 'Observer could not reach n8n. Check the URL and network access.')
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    if (response.status === 401 || response.status === 403) {
      throw new SettingsError(422, 'n8n rejected the API key or its scopes. Check workflow:list, workflow:read, execution:list and execution:read.')
    }
    if (response.status >= 300 && response.status < 400) {
      throw new SettingsError(422, 'n8n redirected the request. Enter the final instance URL.')
    }
    if (response.status === 404 && allowMissing) return null
    if (response.status === 404) throw new SettingsError(422, 'The n8n API resource was not found. Check the instance URL and key permissions.')
    if (response.status === 429) throw new SettingsError(422, 'n8n is rate limiting requests. Try again shortly.')
    throw new SettingsError(502, `The n8n API returned HTTP ${response.status}.`)
  }
  try { return await response.json() }
  catch { throw new SettingsError(502, signal.aborted ? 'The n8n connection check timed out.' : 'The n8n API returned an invalid response.') }
}
