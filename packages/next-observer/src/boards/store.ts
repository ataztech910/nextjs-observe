// Where boards live. Two stores with one contract: in memory (no --trace-db) and in the --trace-db SQLite file.
// Every saved board is also kept as a version, so a change can be taken back (the Undo of a later stage).
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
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

export interface BoardStore {
  /** Newest change first. */
  list(): Board[]
  get(id: string): Board | undefined
  /** Saves the board and keeps it as a version. */
  put(board: Board): void
  remove(id: string): boolean
  /** Stored versions of a board, newest first. */
  versions(id: string): Board[]
  /** The board's chat, oldest first. */
  messages(id: string): BoardMessage[]
  addMessage(id: string, message: BoardMessage): void
  /** The board shown on the Overview tab next to the standard overview, and how; undefined: the overview alone. */
  home(): HomeSetting | undefined
  setHome(setting: HomeSetting | undefined): void
  close?(): void
}

/** Versions kept per board; older ones go. */
export const KEPT_VERSIONS = 100

export class MemoryBoardStore implements BoardStore {
  private readonly boards = new Map<string, Board>()
  private readonly history = new Map<string, Board[]>()
  private readonly chats = new Map<string, BoardMessage[]>()
  private homeSetting: HomeSetting | undefined

  list(): Board[] {
    return [...this.boards.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }
  get(id: string): Board | undefined {
    return this.boards.get(id)
  }
  put(board: Board): void {
    this.boards.set(board.id, board)
    const versions = [board, ...(this.history.get(board.id) ?? [])].slice(0, KEPT_VERSIONS)
    this.history.set(board.id, versions)
  }
  remove(id: string): boolean {
    this.history.delete(id)
    this.chats.delete(id)
    this.homeSetting = withoutBoard(this.homeSetting, id)
    return this.boards.delete(id)
  }
  versions(id: string): Board[] {
    return this.history.get(id) ?? []
  }
  messages(id: string): BoardMessage[] {
    return this.chats.get(id) ?? []
  }
  addMessage(id: string, message: BoardMessage): void {
    this.chats.set(id, [...(this.chats.get(id) ?? []), message].slice(-KEPT_MESSAGES))
  }
  home(): HomeSetting | undefined {
    return this.homeSetting
  }
  setHome(setting: HomeSetting | undefined): void {
    this.homeSetting = setting
  }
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

/** Board operations on top of a store: validation, ids, places and versions. */
export class Boards {
  readonly store: BoardStore
  private readonly now: () => number

  constructor(store: BoardStore, now: () => number = Date.now) {
    this.store = store
    this.now = now
  }

  async list() {
    return this.store.list().map(({ id, title, description, blocks, updatedAt }) => ({ id, title, ...(description ? { description } : {}), blocks: blocks.length, updatedAt }))
  }

  async get(id: string): Promise<Board> {
    const board = this.store.get(id)
    if (!board) throw new BoardError(404, 'board not found')
    return board
  }

  /** Stored versions of a board, newest first. */
  async versions(id: string): Promise<Board[]> {
    return this.store.versions(id)
  }

  /** The board's chat, oldest first. */
  async messages(id: string): Promise<BoardMessage[]> {
    return this.store.messages(id)
  }

  async addMessage(id: string, message: BoardMessage): Promise<void> {
    this.store.addMessage(id, message)
  }

  async create(input: { title: unknown; description?: unknown }): Promise<Board> {
    const board = validBoard({ id: boardId(), title: input.title, ...(input.description ? { description: input.description } : {}), theme: DEFAULT_THEME, blocks: [], version: 1, updatedAt: this.now() })
    this.store.put(board)
    return board
  }

  async remove(id: string): Promise<void> {
    if (!this.store.remove(id)) throw new BoardError(404, 'board not found')
  }

  /** The boards on the Overview tab, in order, and how they sit there; undefined: the standard overview alone. */
  async home(): Promise<{ boards: Board[]; mode: HomeMode } | undefined> {
    const setting = this.store.home()
    const boards = (setting?.boardIds ?? []).map((id) => this.store.get(id)).filter((b): b is Board => b !== undefined)
    return setting && boards.length ? { boards, mode: setting.mode } : undefined
  }

  /**
   * Changes what the Overview tab shows: `add` puts a board after the ones already there (up to MAX_HOME_BOARDS; one
   * already there stays where it is), `remove` takes one off, `mode` sets the layout (kept otherwise), `clear` leaves
   * the standard overview alone.
   */
  async changeHome(change: { add?: string; remove?: string; mode?: unknown; clear?: boolean }): Promise<void> {
    if (change.mode !== undefined && !HOME_MODES.includes(change.mode as HomeMode)) throw new BoardError(400, `mode is one of ${HOME_MODES.join(', ')}`)
    if (change.clear) return this.store.setHome(undefined)
    let setting = this.store.home()
    if (change.remove !== undefined) setting = withoutBoard(setting, change.remove)
    if (change.add !== undefined) {
      await this.get(change.add)
      const boardIds = setting?.boardIds ?? []
      if (!boardIds.includes(change.add)) {
        if (boardIds.length >= MAX_HOME_BOARDS) throw new BoardError(409, `the Overview tab holds at most ${MAX_HOME_BOARDS} boards: take one off first`)
        setting = { mode: setting?.mode ?? 'stack', boardIds: [...boardIds, change.add] }
      }
    }
    if (setting && change.mode !== undefined) setting = { ...setting, mode: change.mode as HomeMode }
    this.store.setHome(setting)
  }

  /**
   * Applies one change. `version` is the board the change was made on: when somebody else saved in between, the change
   * is refused (409) instead of overwriting theirs. Without it (a pin from the chat) the change goes on the latest.
   */
  async change(id: string, input: unknown, version?: number): Promise<{ board: Board; added: string[] }> {
    const parsed = boardAction.safeParse(input)
    if (!parsed.success) throw new BoardError(400, z.prettifyError(parsed.error))
    const action = parsed.data
    const current = await this.get(id)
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
    this.store.put(board)
    return { board, added }
  }
}
