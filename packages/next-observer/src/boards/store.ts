// Where boards live. Two stores with one contract: in memory (no --trace-db) and in the --trace-db SQLite file.
// Every saved board is also kept as a version, so a change can be taken back (the Undo of a later stage).
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { BoardError, DEFAULT_THEME, makeBlock, themeSchema, validBlock, validBoard, type Board, type Block } from './spec.js'

/** One line of a board's chat: what the person asked, or what the builder answered (with the board version it left). */
export interface BoardMessage {
  role: 'user' | 'assistant'
  text: string
  atMs: number
  /** The board's version after this message — an answer that changed the board names the version it made. */
  version?: number
}

/** How a board shares the Overview tab with the standard overview. */
export const HOME_MODES = ['tabs', 'stack', 'overview-collapsed', 'board-collapsed'] as const
export type HomeMode = (typeof HOME_MODES)[number]
export interface HomeSetting { boardId: string; mode: HomeMode }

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
    if (this.homeSetting?.boardId === id) this.homeSetting = undefined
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

  list() {
    return this.store.list().map(({ id, title, description, blocks, updatedAt }) => ({ id, title, ...(description ? { description } : {}), blocks: blocks.length, updatedAt }))
  }

  get(id: string): Board {
    const board = this.store.get(id)
    if (!board) throw new BoardError(404, 'board not found')
    return board
  }

  create(input: { title: unknown; description?: unknown }): Board {
    const board = validBoard({ id: boardId(), title: input.title, ...(input.description ? { description: input.description } : {}), theme: DEFAULT_THEME, blocks: [], version: 1, updatedAt: this.now() })
    this.store.put(board)
    return board
  }

  remove(id: string): void {
    if (!this.store.remove(id)) throw new BoardError(404, 'board not found')
  }

  /** The board on the Overview tab and how it sits there; undefined: the standard overview alone. */
  home(): { board: Board; mode: HomeMode } | undefined {
    const setting = this.store.home()
    const board = setting && this.store.get(setting.boardId)
    return setting && board ? { board, mode: setting.mode } : undefined
  }

  /** Puts a board on the Overview tab (keeping the layout chosen before, unless a new one is given), or takes it off. */
  setHome(boardId: string | undefined, mode?: unknown): void {
    if (boardId === undefined) return this.store.setHome(undefined)
    this.get(boardId)
    if (mode !== undefined && !HOME_MODES.includes(mode as HomeMode)) throw new BoardError(400, `mode is one of ${HOME_MODES.join(', ')}`)
    this.store.setHome({ boardId, mode: (mode as HomeMode | undefined) ?? this.store.home()?.mode ?? 'stack' })
  }

  /**
   * Applies one change. `version` is the board the change was made on: when somebody else saved in between, the change
   * is refused (409) instead of overwriting theirs. Without it (a pin from the chat) the change goes on the latest.
   */
  change(id: string, input: unknown, version?: number): { board: Board; added: string[] } {
    const parsed = boardAction.safeParse(input)
    if (!parsed.success) throw new BoardError(400, z.prettifyError(parsed.error))
    const action = parsed.data
    const current = this.get(id)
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
