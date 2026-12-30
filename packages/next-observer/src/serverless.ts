// `next-observer/serverless` — the observer as one request handler, for a serverless platform such as Vercel.
import { createHash, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { finished } from 'node:stream/promises'
import { serverlessObserver, type Env } from './cli.js'
import type { Collector } from './collector/index.js'

/**
 * The handler of a serverless function: the first request builds the observer from `env` (once per function
 * instance; a failed build is tried again on the next request), every request is answered by it. The promise resolves
 * when the response is finished, so the platform keeps the function running until then. After a request, at most
 * every 5 s, the timers' round runs in the background; `GET /api/cron` with `Authorization: Bearer <CRON_SECRET>`
 * (Vercel Cron) runs it too.
 */
export function createHandler(env: Env = process.env): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  let observer: Promise<Collector> | undefined
  let lastRound = 0
  return async (req, res) => {
    let collector: Collector
    try {
      collector = await (observer ??= serverlessObserver(env).catch((error: unknown) => {
        observer = undefined
        throw error
      }))
    } catch (error) {
      console.error('[next-observer serverless]', (error as Error).message)
      res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'observer could not start' }))
      return
    }
    const secret = env.CRON_SECRET
    if (secret && req.method === 'GET' && new URL(req.url ?? '/', 'http://observer').pathname === '/api/cron') {
      const digest = (value: string) => createHash('sha256').update(value).digest()
      if (!timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${secret}`))) {
        res.writeHead(401, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'expected the cron secret' }))
        return
      }
      await collector.background()
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ran: true }))
      return
    }
    const answered = finished(res).catch(() => undefined)
    // Handed over while the request is still open; the round starts once the answer is out.
    const now = Date.now()
    if (now - lastRound >= BACKGROUND_EVERY_MS) {
      lastRound = now
      waitUntil(answered.then(() => collector.background()).catch((error: unknown) => console.error('[next-observer serverless]', error)))
    }
    collector.handle(req, res)
    await answered
  }
}

/** The timers' round runs at most this often per function instance, after a request. */
const BACKGROUND_EVERY_MS = 5_000

/**
 * Keeps the function alive for `work` after the response: Vercel's `waitUntil`, reached the way `@vercel/functions`
 * 4.0.9 reaches it (the symbol is not documented). Elsewhere there is no request context and `work` just runs.
 */
function waitUntil(work: Promise<unknown>): void {
  const context = (globalThis as { [key: symbol]: { get?: () => { waitUntil?: (work: Promise<unknown>) => void } | undefined } | undefined })[Symbol.for('@vercel/request-context')]
  context?.get?.()?.waitUntil?.(work)
}
