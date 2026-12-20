import type { D1Database, UserRow } from '../worker/src/repo'

/** Ряд таблицы рекордов лидерборда (worker/migrations/0005_scores.sql). */
export interface FakeScoreRow {
  telegram_id: number
  game: string
  best: number
  updated_at: number
}

/** Ряд архива ушедших питомцев (worker/migrations/0006_departed_pets.sql). */
export interface FakeDepartedRow {
  telegram_id: number
  pet_created_at: number
  save_json: string
  archived_at: number
}

/** Ряд кэша лидерборда (worker/migrations/0007_lb_cache.sql). */
export interface FakeLbCacheRow {
  game: string
  payload: string
  updated_at: number
}

/**
 * Фейковая D1 в памяти: понимает ровно те запросы, что пишет worker/src/repo.ts.
 * Запросы опознаются по началу строки, параметры — по порядку bind.
 */
export class FakeDb implements D1Database {
  users: UserRow[] = []
  /** ключ `${telegram_id}:${kind}` → sent_at */
  sent = new Map<string, number>()
  /** таблица рекордов лидерборда */
  scores: FakeScoreRow[] = []
  /** архив ушедших питомцев */
  departed: FakeDepartedRow[] = []
  /** кэш лидерборда */
  lb_cache: FakeLbCacheRow[] = []
  /** какие запросы выполнялись на запись — по началу SQL-строки */
  runs: string[] = []

  constructor(rows: Array<Partial<UserRow> & { telegram_id: number }> = []) {
    this.users = rows.map((row) => ({
      username: null,
      first_name: null,
      save_json: null,
      stage: null,
      push_enabled: 0,
      bot_blocked: 0,
      utc_offset: 180,
      last_seen_at: 0,
      updated_at: 0,
      created_at: 0,
      referrer_tg_id: 0,
      ...row,
    }))
  }

  prepare(query: string) {
    return this.statement(query, [])
  }

  private statement(query: string, vals: unknown[]) {
    return {
      bind: (...next: unknown[]) => this.statement(query, next),
      first: async <T>(): Promise<T | null> => {
        if (query.startsWith('SELECT * FROM users')) {
          const id = vals[0] as number
          return (this.users.find((u) => u.telegram_id === id) ?? null) as T | null
        }
        if (query.startsWith('SELECT COUNT(*) AS n FROM users WHERE referrer_tg_id')) {
          const id = vals[0] as number
          const n = this.users.filter((u) => u.referrer_tg_id === id).length
          return { n } as T | null
        }
        if (query.startsWith('SELECT best FROM scores')) {
          const [game, id] = vals as [string, number]
          const row = this.scores.find((s) => s.game === game && s.telegram_id === id)
          return (row ? { best: row.best } : null) as T | null
        }
        if (query.startsWith('SELECT payload FROM lb_cache')) {
          const game = vals[0] as string
          const row = this.lb_cache.find((c) => c.game === game)
          return (row ? { payload: row.payload } : null) as T | null
        }
        if (query.startsWith('SELECT COUNT(*) AS n FROM scores')) {
          const [game, best] = vals as [string, number]
          const n = this.scores.filter((s) => s.game === game && s.best > best).length
          return { n } as T | null
        }
        return null
      },
      all: async <T>(): Promise<{ results: T[] }> => {
        if (query.includes('WHERE push_enabled')) {
          const results = this.users.filter((u) => u.push_enabled === 1 && u.bot_blocked === 0)
          return { results: results as unknown as T[] }
        }
        if (query.startsWith('SELECT kind, sent_at')) {
          const id = vals[0] as number
          const results = [...this.sent.entries()]
            .filter(([key]) => key.startsWith(`${id}:`))
            .map(([key, sent_at]) => ({ kind: key.slice(String(id).length + 1), sent_at }))
          return { results: results as unknown as T[] }
        }
        if (query.includes('FROM scores s JOIN')) {
          const [game, limit] = vals as [string, number]
          const rows = this.scores
            .filter((s) => s.game === game)
            .sort((a, b) => b.best - a.best || a.updated_at - b.updated_at)
            .slice(0, limit)
            .map((s) => ({
              telegram_id: s.telegram_id,
              first_name: this.users.find((u) => u.telegram_id === s.telegram_id)?.first_name ?? null,
              best: s.best,
            }))
          return { results: rows as unknown as T[] }
        }
        return { results: [] }
      },
      run: async (): Promise<unknown> => {
        this.runs.push(query)
        if (query.startsWith('INSERT INTO departed_pets')) {
          // апсерт: повторный архив одного питомца обновляет снимок
          const [telegram_id, pet_created_at, save_json, archived_at] = vals as [number, number, string, number]
          const row = this.departed.find((d) => d.telegram_id === telegram_id && d.pet_created_at === pet_created_at)
          if (row) {
            row.save_json = save_json
            row.archived_at = archived_at
          } else {
            this.departed.push({ telegram_id, pet_created_at, save_json, archived_at })
          }
        } else if (query.startsWith('INSERT INTO scores')) {
          // апсерт по максимуму, как в SQL: MAX(best, excluded.best)
          const [telegram_id, game, best, updated_at] = vals as [number, string, number, number]
          const row = this.scores.find((s) => s.telegram_id === telegram_id && s.game === game)
          if (row) {
            if (best > row.best) row.best = best
            row.updated_at = updated_at
          } else {
            this.scores.push({ telegram_id, game, best, updated_at })
          }
        } else if (query.startsWith('INSERT INTO lb_cache')) {
          // апсерт снимка: повторный пересчёт одной игры обновляет payload
          const [game, payload, updated_at] = vals as [string, string, number]
          const row = this.lb_cache.find((c) => c.game === game)
          if (row) {
            row.payload = payload
            row.updated_at = updated_at
          } else {
            this.lb_cache.push({ game, payload, updated_at })
          }
        } else if (query.startsWith('INSERT INTO notifications')) {
          const [telegram_id, kind, sent_at] = vals as [number, string, number]
          this.sent.set(`${telegram_id}:${kind}`, sent_at)
        } else if (query.startsWith('INSERT INTO users')) {
          if (vals.length === 6) {
            // ensureUser: создать, если ещё нет
            const [telegram_id, username, first_name, last_seen_at, updated_at, created_at] = vals as [
              number, string | null, string | null, number, number, number,
            ]
            if (!this.users.some((u) => u.telegram_id === telegram_id)) {
              this.users.push({
                telegram_id, username, first_name, save_json: null, stage: null,
                push_enabled: 0, bot_blocked: 0, utc_offset: 180, last_seen_at, updated_at, created_at,
                referrer_tg_id: 0,
              })
            }
          } else {
            // upsertSyncUser: обновить профиль, сейв и таймзону
            const [telegram_id, username, first_name, save_json, stage, utc_offset, last_seen_at, updated_at, created_at, referrer_tg_id] =
              vals as [number, string | null, string | null, string | null, string | null, number, number, number, number, number]
            const user = this.users.find((u) => u.telegram_id === telegram_id)
            if (user) {
              // правило заполнения как в SQL: пустого пригласившего (0) можно
              // записать один раз, дальше поле не меняется
              if (user.referrer_tg_id === 0 && referrer_tg_id > 0) user.referrer_tg_id = referrer_tg_id
              Object.assign(user, {
                username, first_name, save_json, stage, utc_offset, last_seen_at, updated_at,
              })
            } else {
              this.users.push({
                telegram_id, username, first_name, save_json, stage,
                push_enabled: 0, bot_blocked: 0, utc_offset, last_seen_at, updated_at, created_at,
                referrer_tg_id,
              })
            }
          }
        } else if (query.includes('bot_blocked = 1')) {
          const id = vals[1] as number
          const user = this.users.find((u) => u.telegram_id === id)
          if (user) user.bot_blocked = 1
        } else if (query.includes('push_enabled = ?')) {
          const id = vals[2] as number
          const user = this.users.find((u) => u.telegram_id === id)
          if (user) {
            user.push_enabled = vals[0] as number
            user.bot_blocked = 0
          }
        }
        return {}
      },
    }
  }
}
