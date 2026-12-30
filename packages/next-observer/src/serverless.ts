// `next-observer/serverless` — the observer as one request handler, for a serverless platform such as Vercel.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { finished } from 'node:stream/promises'
import { serverlessObserver, type Env } from './cli.js'
import type { Collector } from './collector/index.js'

/**
 * The handler of a serverless function: the first request builds the observer from `env` (once per function
 * instance; a failed build is tried again on the next request), every request is answered by it. The promise resolves
 * when the response is finished, so the platform keeps the function running until then.
 */
export function createHandler(env: Env = process.env): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  let observer: Promise<Collector> | undefined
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
    collector.handle(req, res)
    await finished(res).catch(() => undefined)
  }
}
