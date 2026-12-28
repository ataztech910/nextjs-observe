// Boards in the records database the Client chose. Every saved board is also kept as a version, so a change can be
// taken back (the Undo of a later stage).
import { randomBytes, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'
import type { SessionGoalSource } from './session-goal.js'
import { arrangeLayout, overlaps, sameLayout } from './layout.js'
import { BoardError, DEFAULT_THEME, MAX_BLOCKS, layoutSchema, makeBlock, themeSchema, validBlock, validBoard, type Board, type Block } from './spec.js'

/** One line of a board's chat: what the person asked, or what the builder answered (with the board version it left). */
export interface BoardMessage {
  role: 'user' | 'assistant'
  text: string
  goalSource?: SessionGoalSource
  atMs: number
  /** The board's version after this message — an answer that changed the board names the version it made. */
  version?: number
}

/** How a board shares the Overview tab with the standard overview. */
export const HOME_MODES = ['tabs', 'stack', 'overview-collapsed', 'board-collapsed'] as const
export type HomeMode = (typeof HOME_MODES)[number]
/** The Overview tab holds up to this many boards, beside the standard overview. */
export const MAX_HOME_BOARDS = 10
/** The boards on the Overview tab, in the order they are shown, and how they sit there. */
export interface HomeSetting { boardIds: string[]; mode: HomeMode }

/** A stored setting: an observer before 0.3.46 kept one board, { boardId, mode }. */
export function homeSetting(raw: unknown): HomeSetting | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const value = raw as { boardIds?: unknown; boardId?: unknown; mode?: unknown }
  const boardIds = Array.isArray(value.boardIds) ? value.boardIds.filter((id): id is string => typeof id === 'string') : typeof value.boardId === 'string' ? [value.boardId] : []
  const mode = HOME_MODES.includes(value.mode as HomeMode) ? value.mode as HomeMode : 'stack'
  return boardIds.length ? { boardIds: boardIds.slice(0, MAX_HOME_BOARDS), mode } : undefined
}

/** The setting without one board; undefined when none is left. */
export function withoutBoard(setting: HomeSetting | undefined, id: string): HomeSetting | undefined {
  if (!setting) return undefined
  const boardIds = setting.boardIds.filter((b) => b !== id)
  return boardIds.length ? { ...setting, boardIds } : undefined
}

/** Chat lines kept per board; older ones go. */
export const KEPT_MESSAGES = 200

/** Versions kept per board; older ones go. */
export const KEPT_VERSIONS = 100

const boardTable: CollectionSchema = { key: ['id'], indexes: [['updatedAt']], fields: { id: 'text', updatedAt: 'real', board: 'json' } }
const versionTable: CollectionSchema = { key: ['id', 'version'], fields: { id: 'text', version: 'integer', board: 'json' } }
const messageTable: CollectionSchema = {
  key: ['id'], indexes: [['boardId', 'order']], fields: { id: 'text', boardId: 'text', order: 'real', message: 'json' },
}
const settingTable: CollectionSchema = { key: ['key'], fields: { key: 'text', value: 'json' } }

async function collections(store: RecordStore) {
  const [boards, versions, messages, settings] = await Promise.all([
    // Not the table names of the old SQLite board store: a trace file it wrote keeps those, unused.
    store.collection<{ id: string; updatedAt: number; board: Board }>('board_docs', boardTable),
    store.collection<{ id: string; version: number; board: Board }>('board_doc_versions', versionTable),
    store.collection<{ id: string; boardId: string; order: number; message: BoardMessage }>('board_chat', messageTable),
    store.collection<{ key: string; value: unknown }>('board_options', settingTable),
  ])
  return { boards, versions, messages, settings }
}
type Collections = Awaited<ReturnType<typeof collections>>

async function read(boards: Collection<{ id: string; board: Board }>, id: string): Promise<Board> {
  const row = await boards.get({ id })
  if (!row) throw new BoardError(404, 'board not found')
  return row.board
}

/** Saves the board and keeps it as a version. */
async function save({ boards, versions }: Collections, board: Board) {
  await boards.put({ id: board.id, updatedAt: board.updatedAt, board })
  await versions.put({ id: board.id, version: board.version, board })
  await versions.delete({ id: board.id, version: { lte: board.version - KEPT_VERSIONS } })
}

async function readHome({ settings }: Collections): Promise<HomeSetting | undefined> {
  const row = await settings.get({ key: 'home' })
  return row ? homeSetting(row.value) : undefined
}

async function writeHome({ settings }: Collections, setting: HomeSetting | undefined) {
  if (setting === undefined) await settings.delete({ key: 'home' })
  else await settings.put({ key: 'home', value: setting })
}

const newId = (bytes: number) => randomBytes(bytes).toString('hex').slice(0, bytes * 2)
const boardId = () => randomBytes(6).toString('hex')
function blockId(board: Board): string {
  for (;;) {
    const id = `b-${newId(3)}`
    if (!board.blocks.some((block) => block.id === id)) return id
  }
}

/** One change to a board. Each one is checked in full before it is saved. */
export const boardAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('rename'), title: z.string(), description: z.string().optional() }),
  z.strictObject({ action: z.literal('add'), blocks: z.array(z.unknown()).min(1).max(24) }),
  z.strictObject({ action: z.literal('set_layout'), positions: z.array(z.strictObject({ id: z.string(), layout: layoutSchema })).max(MAX_BLOCKS) }),
  z.strictObject({ action: z.literal('layout'), id: z.string(), layout: layoutSchema }),
  z.strictObject({ action: z.literal('update'), id: z.string(), patch: z.record(z.string(), z.unknown()) }),
  z.strictObject({ action: z.literal('remove'), ids: z.array(z.string()).min(1) }),
  z.strictObject({ action: z.literal('theme'), theme: themeSchema.partial() }),
])
export type BoardAction = z.infer<typeof boardAction>

/** Board operations on top of a store: validation, ids, places and versions. A Context of the `RecordStore` Strategy. */
export class Boards {
  private opened?: Promise<Collections>
  private lastOrder = 0

  private store: RecordStore
  private readonly now: () => number

  constructor(store: RecordStore, now: () => number = Date.now) {
    this.store = store
    this.now = now
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collections> {
    const store = this.store
    this.opened ??= collections(store).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  async list() {
    const rows = await (await this.open()).boards.find({ orderBy: [['updatedAt', 'desc']] })
    return rows.map(({ board: { id, title, description, blocks, updatedAt } }) => ({ id, title, ...(description ? { description } : {}), blocks: blocks.length, updatedAt }))
  }

  async get(id: string): Promise<Board> {
    return read((await this.open()).boards, id)
  }

  /** Stored versions of a board, newest first. */
  async versions(id: string): Promise<Board[]> {
    return (await (await this.open()).versions.find({ where: { id }, orderBy: [['version', 'desc']] })).map((row) => row.board)
  }

  /** The board's chat, oldest first. */
  async messages(id: string): Promise<BoardMessage[]> {
    return (await (await this.open()).messages.find({ where: { boardId: id }, orderBy: [['order', 'asc']] })).map((row) => row.message)
  }

  /** Adds a chat line; `order` is the time plus a fraction, so lines of one millisecond keep the order they came in. */
  async addMessage(id: string, message: BoardMessage): Promise<void> {
    const { messages } = await this.open()
    this.lastOrder = Math.max(Date.now(), this.lastOrder + 0.001)
    await messages.insert({ id: randomUUID(), boardId: id, order: this.lastOrder, message })
    for (const old of await messages.find({ where: { boardId: id }, orderBy: [['order', 'desc']], offset: KEPT_MESSAGES })) {
      await messages.delete({ id: old.id })
    }
  }

  async create(input: { title: unknown; description?: unknown }): Promise<Board> {
    const board = validBoard({ id: boardId(), title: input.title, ...(input.description ? { description: input.description } : {}), theme: DEFAULT_THEME, blocks: [], version: 1, updatedAt: this.now() })
    await this.store.transaction(async (store) => save(await collections(store), board))
    return board
  }

  async remove(id: string): Promise<void> {
    const removed = await this.store.transaction(async (store) => {
      const c = await collections(store)
      await c.versions.delete({ id })
      await c.messages.delete({ boardId: id })
      const home = await readHome(c)
      if (home?.boardIds.includes(id)) await writeHome(c, withoutBoard(home, id))
      return await c.boards.delete({ id }) > 0
    })
    if (!removed) throw new BoardError(404, 'board not found')
  }

  /** The boards on the Overview tab, in order, and how they sit there; undefined: the standard overview alone. */
  async home(): Promise<{ boards: Board[]; mode: HomeMode } | undefined> {
    const c = await this.open()
    const setting = await readHome(c)
    const rows = await Promise.all((setting?.boardIds ?? []).map((id) => c.boards.get({ id })))
    const boards = rows.flatMap((row) => row ? [row.board] : [])
    return setting && boards.length ? { boards, mode: setting.mode } : undefined
  }

  /**
   * Changes what the Overview tab shows: `add` puts a board after the ones already there (up to MAX_HOME_BOARDS; one
   * already there stays where it is), `remove` takes one off, `mode` sets the layout (kept otherwise), `clear` leaves
   * the standard overview alone.
   */
  async changeHome(change: { add?: string; remove?: string; mode?: unknown; clear?: boolean }): Promise<void> {
    if (change.mode !== undefined && !HOME_MODES.includes(change.mode as HomeMode)) throw new BoardError(400, `mode is one of ${HOME_MODES.join(', ')}`)
    await this.store.transaction(async (store) => {
      const c = await collections(store)
      if (change.clear) return writeHome(c, undefined)
      let setting = await readHome(c)
      if (change.remove !== undefined) setting = withoutBoard(setting, change.remove)
      if (change.add !== undefined) {
        await read(c.boards, change.add)
        const boardIds = setting?.boardIds ?? []
        if (!boardIds.includes(change.add)) {
          if (boardIds.length >= MAX_HOME_BOARDS) throw new BoardError(409, `the Overview tab holds at most ${MAX_HOME_BOARDS} boards: take one off first`)
          setting = { mode: setting?.mode ?? 'stack', boardIds: [...boardIds, change.add] }
        }
      }
      if (setting && change.mode !== undefined) setting = { ...setting, mode: change.mode as HomeMode }
      await writeHome(c, setting)
    })
  }

  /**
   * Applies one change. `version` is the board the change was made on: when somebody else saved in between, the change
   * is refused (409) instead of overwriting theirs. Without it (a pin from the chat) the change goes on the latest.
   */
  async change(id: string, input: unknown, version?: number): Promise<{ board: Board; added: string[] }> {
    const parsed = boardAction.safeParse(input)
    if (!parsed.success) throw new BoardError(400, z.prettifyError(parsed.error))
    const action = parsed.data
    // Read, checked and saved in one transaction: two observers changing one board at once cannot overwrite each other.
    return await this.store.transaction(async (store) => this.apply(await collections(store), id, action, version))
  }

  private async apply(c: Collections, id: string, action: BoardAction, version?: number): Promise<{ board: Board; added: string[] }> {
    const current = await read(c.boards, id)
    if (version !== undefined && version !== current.version) throw new BoardError(409, `the board changed (version ${current.version}, not ${version}): reload it`)
    const added: string[] = []
    let blocks: Block[] = current.blocks
    let { title, description, theme } = current
    switch (action.action) {
      case 'rename':
        title = action.title
        description = action.description ?? description
        break
      case 'add':
        for (const raw of action.blocks) {
          if (blocks.length >= 24) throw new BoardError(400, 'a board holds at most 24 blocks')
          const block = makeBlock(raw, blocks, blockId({ ...current, blocks }))
          blocks = [...blocks, block]
          added.push(block.id)
        }
        break
      case 'set_layout': {
        const layouts = new Map(action.positions.map(({ id, layout }) => [id, layout]))
        if (layouts.size !== action.positions.length || layouts.size !== blocks.length || blocks.some(({ id }) => !layouts.has(id))) {
          throw new BoardError(400, 'Layout must contain each existing block exactly once.')
        }
        const positions = action.positions.map(({ layout }) => layout)
        if (positions.some((layout, i) => positions.slice(i + 1).some((other) => overlaps(layout, other)))) {
          throw new BoardError(400, 'Blocks cannot overlap.')
        }
        if (blocks.every((block) => sameLayout(block.layout, layouts.get(block.id)!))) return { board: current, added }
        blocks = blocks.map((block) => ({ ...block, layout: layouts.get(block.id)! }))
        break
      }
      case 'layout': {
        if (!blocks.some((block) => block.id === action.id)) throw new BoardError(404, `no block ${action.id} on this board`)
        const layouts = arrangeLayout(blocks, action.id, action.layout)
        if (!layouts) throw new BoardError(409, 'There is no space to move the neighboring blocks.')
        if (layouts.size === 0) return { board: current, added }
        blocks = blocks.map((block) => {
          const layout = layouts.get(block.id)
          return layout ? { ...block, layout } : block
        })
        break
      }
      case 'update': {
        const index = blocks.findIndex((block) => block.id === action.id)
        if (index === -1) throw new BoardError(404, `no block ${action.id} on this board`)
        if ('id' in action.patch) throw new BoardError(400, 'a block keeps its id')
        const block = validBlock({ ...blocks[index], ...action.patch })
        blocks = blocks.map((b, i) => (i === index ? block : b))
        break
      }
      case 'remove': {
        const missing = action.ids.filter((id) => !blocks.some((block) => block.id === id))
        if (missing.length) throw new BoardError(404, `no block ${missing.join(', ')} on this board`)
        blocks = blocks.filter((block) => !action.ids.includes(block.id))
        break
      }
      case 'theme':
        theme = { ...theme, ...action.theme }
        break
    }
    const board = validBoard({ ...current, title, ...(description ? { description } : {}), theme, blocks, version: current.version + 1, updatedAt: this.now() })
    await save(c, board)
    return { board, added }
  }
}
