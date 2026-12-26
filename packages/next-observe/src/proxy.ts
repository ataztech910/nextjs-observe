// Runtime proxy for browser spans. Opt in with one file in the app:
//   app/api/next-observe/[...path]/route.ts   →   export { POST } from 'next-observe/proxy'
// withObserve() then sends /__observe/* here instead of the build-time rewrite, so the destination and headers are read
// when the server runs (OBSERVE_*, OTEL_EXPORTER_OTLP_*), and secrets such as Authorization stay on the server.
import { resolveServerOptions, type Destination } from './exporter-config.js'
import { MAX_CHECKPOINT_BYTES } from './semantic.js'

export const MAX_BODY_BYTES = 5 * 1024 * 1024

const json = (status: number, body: unknown) => Response.json(body, { status })

export async function POST(request: Request, context: { params: Promise<{ path?: string[] }> }): Promise<Response> {
  const { path = [] } = await context.params
  if (path.join('/') === 'api/semantic/sessions') return checkpoint(request)
  // The browser exporter only sends traces (and the recorder its checkpoints); anything else is not ours to forward.
  if (path.join('/') !== 'v1/traces') return json(404, { error: 'not found' })

  const declared = Number(request.headers.get('content-length') ?? 0)
  if (declared > MAX_BODY_BYTES) return json(413, { error: 'body too large' })
  const body = await request.arrayBuffer()
  if (body.byteLength > MAX_BODY_BYTES) return json(413, { error: 'body too large' })

  const [primary, ...others] = resolveServerOptions().destinations
  const type = request.headers.get('content-type') ?? 'application/json'
  // The browser sends OTLP/JSON; each destination gets its own headers (API keys, Authorization) here, never in the browser.
  const send = ({ url, headers }: Destination) => fetch(url, { method: 'POST', headers: { ...headers, 'content-type': type }, body })
  // Every destination gets the spans; the browser sees the first one's answer (the others must not slow it down or fail it).
  for (const destination of others) send(destination).catch(() => {})
  try {
    const upstream = await send(primary)
    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
    })
  } catch {
    // Losing telemetry must not look like an app error in the browser console beyond this one response.
    return json(502, { error: 'trace backend unreachable' })
  }
}

// A checkpoint of next-observe/semantic goes to the observer only (an OTel backend has no such API), with the observer's
// key and the visitor's session: a keyed write is held to that session. The session is the one the checkpoint names, so
// a visitor writes only a session whose random id it knows.
async function checkpoint(request: Request): Promise<Response> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_CHECKPOINT_BYTES) return json(413, { error: 'body too large' })
  const body = await request.text()
  if (new TextEncoder().encode(body).length > MAX_CHECKPOINT_BYTES) return json(413, { error: 'body too large' })
  let session: unknown
  try { session = (JSON.parse(body) as { sessionId?: unknown } | null)?.sessionId } catch { /* not JSON: no session */ }
  if (typeof session !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(session)) return json(400, { error: 'expected a semantic checkpoint with its sessionId' })
  // The app's own visitor id, if it sends one: the observer counts visitors by its SHA-256 and never sees the id itself.
  const visitor = request.headers.get('x-observe-visitor')
  if (visitor !== null && (visitor.length < 1 || visitor.length > 200)) return json(400, { error: 'x-observe-visitor must be 1–200 characters' })
  const browser = visitor === null ? undefined : await sha256(visitor)
  const key = process.env.OBSERVE_API_KEY
  try {
    const upstream = await fetch(`${resolveServerOptions().endpoint}/api/semantic/sessions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', 'x-observe-session': session,
        ...(key ? { 'x-api-key': key } : {}), ...(browser ? { 'x-observe-browser-id': browser } : {}),
      },
      body,
    })
    return new Response(await upstream.arrayBuffer(), {
      status: upstream.status,
      headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
    })
  } catch {
    return json(502, { error: 'observer unreachable' })
  }
}

/** Hex SHA-256 with Web Crypto: the same in Node and on the Edge runtime. */
async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
