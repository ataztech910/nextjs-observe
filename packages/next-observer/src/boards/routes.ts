import type { AiSettings } from '../settings/ai.js'
// The boards API. Behind the UI password like the rest of /api (the collector checks it before routing here); a change
// is also same-origin only — the API answers with CORS *, and a page elsewhere must not be able to edit boards.
//   GET  /api/boards                          [{ id, title, blocks, updatedAt }]
//   POST /api/boards                          { title, description? } → 201 board
//   GET  /api/boards/:id                      board
//   POST /api/boards/:id                      { action, version?, … } → { board, added } (rename | add | update | remove | theme), or { action: 'delete' }
//   GET  /api/boards/:id/blocks/:blockId      { data, fetchedAtMs, refreshMs }: the block's source, fetched now (or a moment ago)
//   GET  /api/boards/home                     { boards, mode }: the boards on the Overview tab (up to 10, in order) and their layout, or { boards: [] }
//   POST /api/boards/home                     { add?, remove?, mode?, clear? } → the same ({ boardId | null } still works: add, or clear)
//   GET  /api/boards/builder                  { enabled }: whether boards can be built by chat (a model is configured)
//   GET  /api/boards/:id/messages             the board's chat, oldest first
//   POST /api/boards/:id/chat                 { message } → NDJSON of BoardTurnEvent (step…, board…, reply | error); closing the request stops it
//   POST /api/boards/pin                      { card, boardId? | title? } → { board, blockId }: an evidence card from the chat becomes a live block
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import type { BoardBuilder, BoardTurnEvent } from './builder.js'
import { sessionGoalSource } from './session-goal.js'
import { INCOMPLETE_REPLY, isBoardToolReply } from './reply.js'
import { blockFromCard, pinnableCard } from './pin.js'
import { fetchSource, type BlockData, type SourceContext } from './sources.js'
import { BoardError, makeBlock, sourceRefreshMs, type Source } from './spec.js'
import type { Boards } from './store.js'

const MAX_BODY = 64 * 1024

export interface BoardRoutesOptions extends SourceContext {
  boards: Boards
  /** Builds boards from what a person writes; absent without a model (OBSERVE_AI=mock). */
  builder?: BoardBuilder
  usage?: AiSettings
}

/** Sends the answer; true tells the collector the request was handled. */
function reply(res: ServerResponse, status: number, body: unknown): true {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
  return true
}

async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new BoardError(415, 'expected application/json')
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) throw new BoardError(413, `body exceeds ${MAX_BODY} bytes`)
    chunks.push(chunk as Buffer)
  }
  let body: unknown
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) }
  catch { throw new BoardError(400, 'body is not valid JSON') }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BoardError(400, 'expected a JSON object')
  return body as Record<string, unknown>
}

function sameOrigin(req: IncomingMessage) {
  const origin = req.headers.origin
  if (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) throw new BoardError(403, 'expected same origin')
}

/** Returns a handler, or undefined when the request is not for /api/boards. */
export function createBoardRoutes(options: BoardRoutesOptions) {
  const { boards } = options
  // Several screens showing one board ask for the same data: answered once per half refresh interval.
  const cache = new Map<string, { atMs: number; data: Promise<BlockData> }>()

  function blockData(source: Source): { data: Promise<BlockData>; fetchedAtMs: number } {
    const key = JSON.stringify(source)
    const nowMs = options.now()
    const ttl = sourceRefreshMs(source) / 2
    const hit = cache.get(key)
    if (hit && nowMs - hit.atMs < ttl) return { data: hit.data, fetchedAtMs: hit.atMs }
    const data = fetchSource(source, options)
    cache.set(key, { atMs: nowMs, data })
    data.catch(() => cache.delete(key))
    if (cache.size > 500) for (const [k, v] of cache) if (nowMs - v.atMs >= ttl) cache.delete(k)
    return { data, fetchedAtMs: nowMs }
  }

  /**
   * One chat turn, streamed: the board changes on the screen while the builder works. Errors found before anything was
   * sent (no model, no board, busy, bad request) are ordinary HTTP errors; later ones are the last line of the stream.
   */
  async function chat(req: IncomingMessage, res: ServerResponse, id: string): Promise<true> {
    const builder = options.builder
    if (!builder) throw new BoardError(503, 'Building boards by chat needs a model: start the observer with OBSERVE_AI=real.')
    const body = await json(req)
    if (typeof body.message !== 'string') throw new BoardError(400, 'message is required')
    const source = sessionGoalSource.optional().safeParse(body.goalSource)
    if (!source.success) throw new BoardError(400, 'invalid session goal source')
    const stop = new AbortController()
    res.on('close', () => { if (!res.writableEnded) stop.abort() })
    const emit = (event: BoardTurnEvent) => {
      if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
      if (!res.writableEnded) res.write(JSON.stringify(event) + '\n')
    }
    try {
      const message = body.message
      const turn = () => builder.turn(id, message, { emit, signal: stop.signal, goalSource: source.data })
      await (options.usage ? options.usage.run('boards', id, message, turn) : turn())
    } catch (error) {
      if (!res.headersSent) throw error
      emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
    if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store' })
    res.end()
    return true
  }

  return async function handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
    if (pathname !== '/api/boards' && !pathname.startsWith('/api/boards/')) return false
    if (req.method === 'POST') sameOrigin(req)

    if (pathname === '/api/boards') {
      if (req.method === 'GET') return reply(res, 200, await boards.list())
      if (req.method === 'POST') {
        const body = await json(req)
        return reply(res, 201, await boards.create({ title: body.title, description: body.description }))
      }
    }
    if (pathname === '/api/boards/home') {
      const answer = async () => await boards.home() ?? { boards: [] }
      if (req.method === 'GET') return reply(res, 200, await answer())
      if (req.method === 'POST') {
        const { add, remove, mode, clear, boardId } = await json(req)
        const id = (name: string, value: unknown) => {
          if (value === undefined) return undefined
          if (typeof value !== 'string') throw new BoardError(400, `${name} must be a board id`)
          return value
        }
        // { boardId } is how an older page asks: a board id adds it, null clears the tab.
        if (boardId !== undefined && boardId !== null && typeof boardId !== 'string') throw new BoardError(400, 'boardId must be a board id or null')
        await boards.changeHome({ add: id('add', add) ?? (typeof boardId === 'string' ? boardId : undefined), remove: id('remove', remove), mode, clear: clear === true || boardId === null })
        return reply(res, 200, await answer())
      }
    }
    if (pathname === '/api/boards/builder' && req.method === 'GET') {
      return reply(res, 200, options.builder ? { enabled: true } : { enabled: false, reason: 'Building boards by chat needs a model: start the observer with OBSERVE_AI=real.' })
    }
    if (pathname === '/api/boards/pin' && req.method === 'POST') {
      const body = await json(req)
      const card = pinnableCard.safeParse(body.card)
      if (!card.success) throw new BoardError(400, `not a card that can be pinned: ${z.prettifyError(card.error)}`)
      const block = blockFromCard(card.data)
      // Checked before a new board is made for it: a block that cannot be added must not leave an empty board behind.
      makeBlock(block, [], 'b-check')
      const id = typeof body.boardId === 'string' ? body.boardId : (await boards.create({ title: typeof body.title === 'string' && body.title.trim() ? body.title : 'Pinned from chat' })).id
      const { board, added } = await boards.change(id, { action: 'add', blocks: [block] })
      return reply(res, 201, { board, blockId: added[0] })
    }
    const talk = /^\/api\/boards\/([a-z0-9]{12})\/(messages|chat)$/.exec(pathname)
    if (talk) {
      const [, id, what] = talk
      if (what === 'messages' && req.method === 'GET') {
        await boards.get(id)
        return reply(res, 200, (await boards.messages(id)).map((message) =>
          message.role === 'assistant' && isBoardToolReply(message.text) ? { ...message, text: INCOMPLETE_REPLY } : message))
      }
      if (what === 'chat' && req.method === 'POST') return chat(req, res, id)
      throw new BoardError(404, 'not found')
    }
    const match = /^\/api\/boards\/([a-z0-9]{12})(?:\/blocks\/([a-z0-9-]{1,40}))?$/.exec(pathname)
    if (!match) throw new BoardError(404, 'not found')
    const [, id, blockId] = match
    if (blockId) {
      if (req.method !== 'GET') throw new BoardError(404, 'not found')
      const block = (await boards.get(id)).blocks.find((b) => b.id === blockId)
      if (!block) throw new BoardError(404, `no block ${blockId} on this board`)
      const { data, fetchedAtMs } = blockData(block.source)
      return reply(res, 200, { data: await data, fetchedAtMs, refreshMs: sourceRefreshMs(block.source) })
    }
    if (req.method === 'GET') return reply(res, 200, await boards.get(id))
    if (req.method === 'POST') {
      const { version, ...action } = await json(req)
      if (version !== undefined && !Number.isSafeInteger(version)) throw new BoardError(400, 'version must be an integer')
      if (action.action === 'set_layout' && version === undefined) throw new BoardError(400, 'version is required to save a layout')
      if (action.action === 'delete') {
        await boards.remove(id)
        return reply(res, 200, { deleted: id })
      }
      return reply(res, 200, await boards.change(id, action, version as number | undefined))
    }
    throw new BoardError(404, 'not found')
  }
}
