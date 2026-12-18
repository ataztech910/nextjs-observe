import { createConnection } from 'node:net'
import type { PlaywrightRun } from './playwright.js'

const MAX_REPLY_BYTES = 24 * 1024 * 1024

export function runPlaywrightOnSocket(path: string, job: {
  filename: string
  source: string
  baseUrl: string
  headers: Record<string, string>
  timeoutMs: number
}, signal?: AbortSignal): Promise<PlaywrightRun> {
  const failed = (message: string, timedOut = false): PlaywrightRun => ({ code: null, stdout: '', stderr: message, timedOut })
  if (signal?.aborted) return Promise.resolve(failed('The run was stopped.'))
  return new Promise((resolve) => {
    const socket = createConnection({ path })
    const reply: Buffer[] = []
    let size = 0
    const finish = (result: PlaywrightRun) => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      socket.destroy()
      resolve(result)
    }
    const timer = setTimeout(() => finish(failed('The runner timed out.', true)), job.timeoutMs + 3000)
    const abort = () => finish(failed('The run was stopped.'))
    signal?.addEventListener('abort', abort, { once: true })
    socket.once('connect', () => socket.write(JSON.stringify(job) + '\n'))
    socket.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_REPLY_BYTES) return finish(failed('The runner result exceeded the size limit.'))
      reply.push(chunk)
    })
    socket.once('end', () => {
      try {
        const run = JSON.parse(Buffer.concat(reply).toString('utf8')) as PlaywrightRun
        if (!run || (run.code !== null && !Number.isInteger(run.code)) || typeof run.stdout !== 'string'
          || typeof run.stderr !== 'string' || typeof run.timedOut !== 'boolean') throw new Error('Invalid runner result')
        finish(run)
      } catch {
        finish(failed('The isolated runner returned an invalid result.'))
      }
    })
    socket.once('error', () => finish(failed('Could not connect to the isolated Playwright runner.')))
  })
}
