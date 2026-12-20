import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/game/config'
import { serialize } from '../src/game/storage'
import { dayGame } from '../src/game/dailyChallenge'
import { dayKeyAt } from '../src/game/quests'
import worker from '../worker/src/index'
import { hatchedPet, signInitData } from './helpers'
import { FakeDb } from './worker-fake-db'

const BOT_TOKEN = '7000000001:TEST-TOKEN-abcdef'

function env(db: FakeDb) {
  return { DB: db, BOT_TOKEN, ALLOWED_ORIGIN: 'https://eggotg.ru' }
}

async function signedInitData(id: number, firstName: string): Promise<string> {
  return signInitData(
    {
      auth_date: String(Math.floor(Date.now() / 1000) - 30),
      query_id: 'T',
      user: JSON.stringify({ id, first_name: firstName }),
    },
    BOT_TOKEN,
  )
}

/** Сейв с рекордами мини-игр. */
function saveWithBest(best: Record<string, number>): string {
  return serialize(hatchedPet(DEFAULT_CONFIG, { minigameBest: best }))
}

function postSync(db: FakeDb, initData: string, save: string): Promise<Response> {
  return worker.fetch(
    new Request('http://api.test/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData, save, tzOffset: 0 }),
    }),
    env(db),
  )
}

function getLeaderboard(db: FakeDb, initData: string | null, game: string | null): Promise<Response> {
  const params = new URLSearchParams()
  if (initData !== null) params.set('initData', initData)
  if (game !== null) params.set('game', game)
  return worker.fetch(new Request(`http://api.test/leaderboard?${params}`), env(db))
}

describe('POST /sync льёт рекорды в лидерборд', () => {
  it('рекорды сейва оказываются в таблице', async () => {
    const db = new FakeDb()
    const initData = await signedInitData(7, 'Кевин')
    const response = await postSync(db, initData, saveWithBest({ snake: 120, memory: 8 }))
    expect(response.status).toBe(200)
    expect(db.scores).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ telegram_id: 7, game: 'snake', best: 120 }),
        expect.objectContaining({ telegram_id: 7, game: 'memory', best: 8 }),
      ]),
    )
  })

  it('повторный синк с меньшим счётом ничего не портит', async () => {
    const db = new FakeDb()
    const initData = await signedInitData(7, 'Кевин')
    await postSync(db, initData, saveWithBest({ snake: 120 }))
    await postSync(db, initData, saveWithBest({ snake: 90 }))
    const row = db.scores.find((s) => s.game === 'snake')
    expect(row?.best).toBe(120)
  })

  it('новый рекорд растёт по максимуму', async () => {
    const db = new FakeDb()
    const initData = await signedInitData(7, 'Кевин')
    await postSync(db, initData, saveWithBest({ snake: 120 }))
    await postSync(db, initData, saveWithBest({ snake: 300 }))
    expect(db.scores.find((s) => s.game === 'snake')?.best).toBe(300)
  })

  it('мусор в рекордах (нуль, отрицательный) не записывается', async () => {
    const db = new FakeDb()
    const initData = await signedInitData(7, 'Кевин')
    await postSync(db, initData, saveWithBest({ snake: 0, memory: -5, flappy: 42 }))
    expect(db.scores.map((s) => s.game)).toEqual(['flappy'])
  })

  it('неизменный рекорд не переписывается: записи в базу тарифицируются, лимит общий на всех', async () => {
    const db = new FakeDb()
    const initData = await signedInitData(7, 'Кевин')
    const scoreWrites = () => db.runs.filter((query) => query.startsWith('INSERT INTO scores')).length
    await postSync(db, initData, saveWithBest({ snake: 120, memory: 8 }))
    expect(scoreWrites()).toBe(2)

    // те же рекорды: пишется только новая игра
    await postSync(db, initData, saveWithBest({ snake: 120, memory: 8, flappy: 5 }))
    expect(scoreWrites()).toBe(3)

    // вырос один: пишется только он
    await postSync(db, initData, saveWithBest({ snake: 130, memory: 8, flappy: 5 }))
    expect(scoreWrites()).toBe(4)
    expect(db.scores.find((s) => s.game === 'snake')?.best).toBe(130)
  })
})

/** База с тремя игроками и рекордами в двух играх — общая для тестов чтения. */
async function filledDb(): Promise<FakeDb> {
  const db = new FakeDb([
    { telegram_id: 1, first_name: 'Аня' },
    { telegram_id: 2, first_name: 'Борис' },
    { telegram_id: 3, first_name: 'Вера' },
  ])
  db.scores.push(
    { telegram_id: 1, game: 'snake', best: 80, updated_at: 100 },
    { telegram_id: 2, game: 'snake', best: 200, updated_at: 100 },
    { telegram_id: 3, game: 'snake', best: 150, updated_at: 50 },
    { telegram_id: 1, game: 'memory', best: 9, updated_at: 100 },
  )
  return db
}

describe('GET /leaderboard', () => {
  it('топ одной игры отсортирован, места с единицы', async () => {
    const db = await filledDb()
    const response = await getLeaderboard(db, await signedInitData(3, 'Вера'), 'snake')
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      rows: { place: number; name: string; best: number }[]
      you: number
    }
    expect(body.rows).toEqual([
      { place: 1, name: 'Борис', best: 200 },
      { place: 2, name: 'Вера', best: 150 },
      { place: 3, name: 'Аня', best: 80 },
    ])
    // у второй по счёту Веры — второе место (Борис выше)
    expect(body.you).toBe(2)
  })

  it('без рекорда в этой игре место не выдаётся', async () => {
    const db = await filledDb()
    const response = await getLeaderboard(db, await signedInitData(2, 'Борис'), 'memory')
    const body = (await response.json()) as { rows: unknown[]; you: number | null }
    expect(body.rows).toEqual([{ place: 1, name: 'Аня', best: 9 }])
    expect(body.you).toBeNull()
  })

  it('без auth — 401, битый запрос или чужая игра — 400 (как у GET /sync)', async () => {
    const db = await filledDb()
    // initData нет вовсе — битый запрос, как в GET /sync
    expect((await getLeaderboard(db, null, 'snake')).status).toBe(400)
    const badToken = await signInitData({}, 'другой-токен')
    expect((await getLeaderboard(db, badToken, 'snake')).status).toBe(401)
    expect((await getLeaderboard(db, await signedInitData(1, 'Аня'), null)).status).toBe(400)
    expect((await getLeaderboard(db, await signedInitData(1, 'Аня'), 'tetris')).status).toBe(400)
  })
})

describe('кэш лидерборда (lb_cache)', () => {
  const cacheWrites = (db: FakeDb) => db.runs.filter((q) => q.startsWith('INSERT INTO lb_cache')).length

  it('первый GET строит снимок, повторные читают его без пересчёта', async () => {
    const db = await filledDb()
    const initData = await signedInitData(3, 'Вера')
    const body = (await (await getLeaderboard(db, initData, 'snake')).json()) as { rows: unknown[]; you: number }
    expect(cacheWrites(db)).toBe(1)
    const again = (await (await getLeaderboard(db, initData, 'snake')).json()) as typeof body
    expect(again).toEqual(body)
    expect(cacheWrites(db)).toBe(1)
  })

  it('синк с побитым рекордом обновляет снимок, синк без рекорда — нет', async () => {
    const db = new FakeDb()
    const initData = await signedInitData(7, 'Кевин')
    // синкуем сегодняшнюю игру дня: тогда побитый рекорд и «провоз lb» трогают
    // одну таблицу, и счёт записей не зависит от того, какая игра выпала
    const game = dayGame(dayKeyAt(Date.now(), 0))
    // побил: снимок пересчитан и отдаёт свежий топ с именем из users
    await postSync(db, initData, saveWithBest({ [game]: 120 }))
    expect(cacheWrites(db)).toBe(1)
    // рекорд не побит: ни один снимок не пересчитывается
    await postSync(db, initData, saveWithBest({ [game]: 90 }))
    expect(cacheWrites(db)).toBe(1)
    await postSync(db, initData, saveWithBest({ [game]: 300 }))
    expect(cacheWrites(db)).toBe(2)
    const body = (await (await getLeaderboard(db, initData, game)).json()) as {
      rows: { place: number; name: string; best: number }[]
    }
    expect(body.rows).toEqual([{ place: 1, name: 'Кевин', best: 300 }])
  })

  it('звонящий вне снимка получает точное место досчётом по таблице рекордов', async () => {
    const db = await filledDb()
    // снимок протух: в нём только Борис
    db.lb_cache.push({
      game: 'snake',
      payload: JSON.stringify([{ telegram_id: 2, name: 'Борис', best: 200 }]),
      updated_at: 1,
    })
    const body = (await (await getLeaderboard(db, await signedInitData(3, 'Вера'), 'snake')).json()) as {
      rows: { place: number; name: string; best: number }[]
      you: number
    }
    expect(body.rows).toEqual([{ place: 1, name: 'Борис', best: 200 }])
    // Веры в снимке нет, но COUNT по scores даёт её второе место; снимок при этом не трогается
    expect(body.you).toBe(2)
    expect(cacheWrites(db)).toBe(0)
  })
})
