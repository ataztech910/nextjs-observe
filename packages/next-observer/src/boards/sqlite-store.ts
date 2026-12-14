// Boards in the --trace-db file, next to the traces: a board is small configuration, retention does not touch it.
// Its own connection to the file (WAL lets it share with the trace store). Loaded only with --trace-db.
import { DatabaseSync } from 'node:sqlite'
import { KEPT_MESSAGES, KEPT_VERSIONS, type BoardMessage, type BoardStore, type HomeSetting, homeSetting, withoutBoard } from './store.js'
import type { Board } from './spec.js'

export class SqliteBoardStore implements BoardStore {
  private readonly db: DatabaseSync

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 2000;
      CREATE TABLE IF NOT EXISTS boards (id TEXT PRIMARY KEY, updated_at REAL NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS board_versions (id TEXT NOT NULL, version INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY (id, version));
      CREATE TABLE IF NOT EXISTS board_messages (seq INTEGER PRIMARY KEY, id TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS board_messages_board ON board_messages(id, seq);
      CREATE TABLE IF NOT EXISTS board_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
  }

  close(): void {
    this.db.close()
  }

  list(): Board[] {
    return this.db.prepare(`SELECT body FROM boards ORDER BY updated_at DESC`).all().map((row) => JSON.parse(row.body as string) as Board)
  }

  get(id: string): Board | undefined {
    const row = this.db.prepare(`SELECT body FROM boards WHERE id = ?`).get(id)
    return row ? JSON.parse(row.body as string) as Board : undefined
  }

  put(board: Board): void {
    const body = JSON.stringify(board)
    this.db.exec('BEGIN')
    try {
      this.db.prepare(`INSERT INTO boards (id, updated_at, body) VALUES (?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at, body = excluded.body`).run(board.id, board.updatedAt, body)
      this.db.prepare(`INSERT OR REPLACE INTO board_versions (id, version, body) VALUES (?, ?, ?)`).run(board.id, board.version, body)
      this.db.prepare(`DELETE FROM board_versions WHERE id = ? AND version <= ?`).run(board.id, board.version - KEPT_VERSIONS)
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  remove(id: string): boolean {
    this.db.prepare(`DELETE FROM board_versions WHERE id = ?`).run(id)
    this.db.prepare(`DELETE FROM board_messages WHERE id = ?`).run(id)
    const home = this.home()
    if (home?.boardIds.includes(id)) this.setHome(withoutBoard(home, id))
    return Number(this.db.prepare(`DELETE FROM boards WHERE id = ?`).run(id).changes) > 0
  }

  versions(id: string): Board[] {
    return this.db.prepare(`SELECT body FROM board_versions WHERE id = ? ORDER BY version DESC`).all(id).map((row) => JSON.parse(row.body as string) as Board)
  }

  messages(id: string): BoardMessage[] {
    return this.db.prepare(`SELECT body FROM board_messages WHERE id = ? ORDER BY seq`).all(id).map((row) => JSON.parse(row.body as string) as BoardMessage)
  }

  addMessage(id: string, message: BoardMessage): void {
    this.db.prepare(`INSERT INTO board_messages (id, body) VALUES (?, ?)`).run(id, JSON.stringify(message))
    this.db.prepare(`DELETE FROM board_messages WHERE id = ? AND seq NOT IN (SELECT seq FROM board_messages WHERE id = ? ORDER BY seq DESC LIMIT ?)`).run(id, id, KEPT_MESSAGES)
  }

  home(): HomeSetting | undefined {
    const row = this.db.prepare(`SELECT value FROM board_settings WHERE key = 'home'`).get()
    return row ? homeSetting(JSON.parse(row.value as string)) : undefined
  }

  setHome(setting: HomeSetting | undefined): void {
    if (setting === undefined) this.db.prepare(`DELETE FROM board_settings WHERE key = 'home'`).run()
    else this.db.prepare(`INSERT INTO board_settings (key, value) VALUES ('home', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(JSON.stringify(setting))
  }
}
