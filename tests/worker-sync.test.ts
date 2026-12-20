import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, DAY } from '../src/game/config'
import { catchUp, deserialize, serialize } from '../src/game/storage'
import { dayGame } from '../src/game/dailyChallenge'
import { dayKeyAt } from '../src/game/quests'
import worker from '../worker/src/index'
import { resolveSync } from '../worker/src/sync'
import { HOUR, TEST_APPEARANCE, hatchedPet, makePet, signInitData } from './helpers'
import { FakeDb } from './worker-fake-db'

const config = DEFAULT_CONFIG
const BOT_TOKEN = '7000000001:TEST-TOKEN-abcdef'

/** Игра дня при tzOffset=0 — общее ожидание для тестов провоза lb. */
const expectedGame = () => dayGame(dayKeyAt(Date.now(), 0))

async function signedInitData(): Promise<string> {
  return signInitData(
    {
      auth_date: String(Math.floor(Date.now() / 1000) - 30),
      query_id: 'T',
      user: JSON.stringify({ id: 7, first_name: 'Кевин', username: 'kevin' }),
    },
    BOT_TOKEN,
  )
}

function dbWith(saveJson: string | null): FakeDb {
  return new FakeDb([
    // utc_offset 0 — как в expectedGame(): иначе вечером по UTC день уже другой,
    // и тесты провоза lb ждут не ту игру дня
    { telegram_id: 7, save_json: saveJson, stage: 'baby', push_enabled: 0, utc_offset: 0 },
  ])
}

function getSync(envDb: FakeDb, initData: string | null): Promise<Response> {
  const url = initData === null ? 'http://api.test/sync' : `http://api.test/sync?initData=${encodeURIComponent(initData)}`
  return worker.fetch(new Request(url), { DB: envDb, BOT_TOKEN, ALLOWED_ORIGIN: 'https://eggotg.ru' })
}

function saveAt(lastTickAt: number): string {
  return serialize(makePet(config, { lastTickAt }))
}

describe('resolveSync — слияние сейвов по полям (статы/возраст по максимуму, события у свежего)', () => {
  it('сервер пуст → клиентский сейв сохраняется как есть', () => {
    const decision = resolveSync(saveAt(1_000), null)
    expect(decision.raw).toBe(saveAt(1_000))
    expect(decision.stage).toBe('egg')
  })

  it('клиент пуст → серверный сейв возвращается без изменений', () => {
    const decision = resolveSync(null, saveAt(5_000))
    expect(decision.raw).toBe(saveAt(5_000))
    expect(decision.stage).toBe('egg')
  })

  it('битый клиентский сейв (не JSON / чужая версия) игнорируется', () => {
    expect(resolveSync('не json', saveAt(1_000)).raw).toBe(saveAt(1_000))
    expect(resolveSync('{"version":2,"pet":{}}', saveAt(1_000)).raw).toBe(saveAt(1_000))
  })

  it('битой строке в базе сервер не доверяет — клиент чинит', () => {
    const decision = resolveSync(saveAt(1_000), 'мусор из базы')
    expect(decision.raw).toBe(saveAt(1_000))
  })

  it('оба пусты → пусто', () => {
    const decision = resolveSync(null, null)
    expect(decision).toEqual({ raw: null, stage: null, minigameBest: {}, replacedPet: null })
  })

  it('безымянный клиентский сейв не перезаписывает именованного питомца, даже если он «новее»', () => {
    const freshEgg = serialize(makePet(config, { lastTickAt: 9_000, lastEventAt: 9_000, name: null }))
    const namedPet = saveAt(1_000) // makePet по умолчанию даёт имя
    const decision = resolveSync(freshEgg, namedPet)
    expect(decision.raw).toBe(namedPet)
  })

  it('именованный клиент не теряет имя и стадию из-за безымянного яйца в базе, даже «созданного позже»', () => {
    const named = serialize(hatchedPet(config, { lastTickAt: 1_500, lastEventAt: HOUR, name: 'Настоящий' }))
    const freshEgg = serialize(makePet(config, { lastTickAt: 9_000, lastEventAt: 9_000, name: null }))
    const decision = resolveSync(named, freshEgg)
    const merged = decision.raw === null ? null : deserialize(decision.raw, TEST_APPEARANCE)
    expect(merged?.name).toBe('Настоящий')
    expect(merged?.stage).toBe('baby')
    expect(decision.stage).toBe('baby')
  })

  it('кормление клиента выживает, хотя серверный сейв тикал до более позднего момента', () => {
    const base = hatchedPet(config, { lastTickAt: 0, lastEventAt: 0 }, { fullness: 70 })
    // клиент в момент HOUR кормит (→ 100) и уходит в оффлайн
    const client = { ...base, lastTickAt: HOUR, lastEventAt: HOUR, stats: { ...base.stats, fullness: 100 } }
    const clientRaw = serialize(client)
    // сервер без событий, но его lastTickAt «новее» — старое правило затёрло бы кормление
    const serverRaw = serialize(catchUp(base, 5 * HOUR, config))
    const decision = resolveSync(clientRaw, serverRaw)
    const merged = decision.raw === null ? null : deserialize(decision.raw, TEST_APPEARANCE)
    expect(merged?.stats.fullness).toBe(catchUp(client, 5 * HOUR, config).stats.fullness)
    expect(merged?.stats.fullness).toBeGreaterThan(70 - 12 * 5) // не распавшаяся серверная сытость
    expect(merged?.lastTickAt).toBe(5 * HOUR)
  })

  it('сон с сервера доезжает до клиента: событийные поля у более свежего события', () => {
    const base = hatchedPet(config, { lastTickAt: 0, lastEventAt: 0 })
    const clientRaw = serialize({ ...base, lastTickAt: HOUR, lastEventAt: HOUR })
    const serverRaw = serialize(catchUp({ ...base, lastEventAt: 2 * HOUR, sleeping: true }, 2 * HOUR, config))
    const decision = resolveSync(clientRaw, serverRaw)
    const merged = decision.raw === null ? null : deserialize(decision.raw, TEST_APPEARANCE)
    expect(merged?.sleeping).toBe(true)
  })

  it('стадия слитого сейва видна крону (для пушей о взрослении)', () => {
    const clientRaw = serialize(hatchedPet(config, { lastTickAt: 5_000, lastEventAt: 5_000 }))
    const decision = resolveSync(clientRaw, saveAt(1_000))
    expect(decision.stage).toBe('baby')
    expect(resolveSync(saveAt(1_000), null).stage).toBe('egg')
  })

  it('новый питомец сменил ушедшего в базе → прежний помечается для архива', () => {
    const gone = serialize(
      catchUp(hatchedPet(config, { createdAt: 0, lastTickAt: 0, lastEventAt: 0, name: 'Барсик' }), 10 * DAY, config),
    )
    const newbie = serialize(
      hatchedPet(config, { createdAt: 11 * DAY, lastTickAt: 11 * DAY, lastEventAt: 11 * DAY, name: 'Мурзик' }),
    )
    const decision = resolveSync(newbie, gone)
    expect(decision.replacedPet?.createdAt).toBe(0)
    const merged = decision.raw === null ? null : deserialize(decision.raw, TEST_APPEARANCE)
    expect(merged?.name).toBe('Мурзик')
  })

  it('оба ушедшие, питомцы разные → в архив уходит старый (не по createdAt слияния)', () => {
    const oldGone = serialize(
      catchUp(hatchedPet(config, { createdAt: 0, lastTickAt: 0, lastEventAt: 0, name: 'Барсик' }), 10 * DAY, config),
    )
    // новичок тоже ушедший: слияние оставит createdAt старого (min), но питомец
    // в живом сейве сменился — архив должен сработать по createdAt сторон
    const newGone = serialize(
      catchUp(hatchedPet(config, { createdAt: 11 * DAY, lastTickAt: 11 * DAY, lastEventAt: 11 * DAY, name: 'Мурзик' }), 14 * DAY, config),
    )
    const decision = resolveSync(newGone, oldGone)
    expect(decision.replacedPet?.createdAt).toBe(0)
    expect(decision.replacedPet?.name).toBe('Барсик')
  })

  it('тот же питомец — архива нет', () => {
    const raw = saveAt(1_000)
    expect(resolveSync(raw, raw).replacedPet).toBeNull()
    expect(resolveSync(saveAt(5_000), raw).replacedPet).toBeNull()
  })

  it('клиент без сервера и пустой клиент — архива нет', () => {
    expect(resolveSync(saveAt(1_000), null).replacedPet).toBeNull()
    expect(resolveSync(null, saveAt(1_000)).replacedPet).toBeNull()
  })
})

describe('GET /sync — запасной pull состояния из базы', () => {
  it('возвращает сейв из базы по подписанному initData (с таблицей игры дня)', async () => {
    const stored = saveAt(5_000)
    const response = await getSync(dbWith(stored), await signedInitData())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ save: stored, lb: { game: expectedGame(), rows: [], you: null } })
  })

  it('питомца в базе ещё нет → save: null', async () => {
    const response = await getSync(dbWith(null), await signedInitData())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ save: null, lb: { game: expectedGame(), rows: [], you: null } })
  })

  it('initData не подписан → 401; initData нет → 400', async () => {
    expect((await getSync(dbWith(null), 'auth_date=1&hash=fake')).status).toBe(401)
    expect((await getSync(dbWith(null), null)).status).toBe(400)
  })

  it('GET не пишет в базу: сейв не тронут', async () => {
    const db = dbWith(saveAt(5_000))
    await getSync(db, await signedInitData())
    expect(db.users[0]?.save_json).toBe(saveAt(5_000))
  })

  it('CORS: pull-GET разрешён явно, preflight кэшируется браузером', async () => {
    const response = await getSync(dbWith(null), await signedInitData())
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://eggotg.ru')
    const preflight = await worker.fetch(
      new Request('http://api.test/sync', { method: 'OPTIONS' }),
      { DB: dbWith(null), BOT_TOKEN, ALLOWED_ORIGIN: 'https://eggotg.ru' },
    )
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toContain('GET')
    expect(preflight.headers.get('Access-Control-Max-Age')).not.toBeNull()
  })

  it('ответ нельзя кэшировать: кэш по пути иначе годами отдаёт устаревший сейв', async () => {
    const response = await getSync(dbWith(saveAt(5_000)), await signedInitData())
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })
})

describe('POST /sync — архив сменившегося питомца (departed_pets)', () => {
  function postSync(db: FakeDb, initData: string, save: string): Promise<Response> {
    return worker.fetch(
      new Request('http://api.test/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData, save, tzOffset: 180 }),
      }),
      { DB: db, BOT_TOKEN, ALLOWED_ORIGIN: 'https://eggotg.ru' },
    )
  }

  it('питомец в базе сменился другим: старый сейв уходит в архив, новый — в users', async () => {
    const gone = serialize(
      catchUp(hatchedPet(config, { createdAt: 0, lastTickAt: 0, lastEventAt: 0, name: 'Барсик' }), 10 * DAY, config),
    )
    const db = dbWith(gone)
    const newbie = serialize(
      hatchedPet(config, { createdAt: 11 * DAY, lastTickAt: 11 * DAY, lastEventAt: 11 * DAY, name: 'Мурзик' }),
    )
    const response = await postSync(db, await signedInitData(), newbie)
    expect(response.status).toBe(200)
    expect(db.departed).toHaveLength(1)
    expect(db.departed[0]?.pet_created_at).toBe(0)
    expect(db.departed[0]?.save_json).toBe(gone)
    const user = db.users.find((u) => u.telegram_id === 7)
    const saved = user?.save_json != null ? deserialize(user.save_json, TEST_APPEARANCE) : null
    expect(saved?.name).toBe('Мурзик')
  })

  it('тот же питомец — таблица архива пуста', async () => {
    const db = dbWith(saveAt(1_000))
    await postSync(db, await signedInitData(), saveAt(2_000))
    expect(db.departed).toHaveLength(0)
  })
})

describe('таблица игры дня в ответах /sync (провоз lb)', () => {
  function postSync(db: FakeDb, initData: string, save: string): Promise<Response> {
    return worker.fetch(
      new Request('http://api.test/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData, save, tzOffset: 0 }),
      }),
      { DB: db, BOT_TOKEN, ALLOWED_ORIGIN: 'https://eggotg.ru' },
    )
  }

  function saveWithBest(best: Record<string, number>): string {
    return serialize(hatchedPet(config, { minigameBest: best }))
  }

  it('POST отдаёт lb — топ игры дня и место звонящего', async () => {
    const db = new FakeDb([
      { telegram_id: 1, first_name: 'Аня' },
      { telegram_id: 7, first_name: 'Кевин' },
    ])
    db.scores.push(
      { telegram_id: 1, game: expectedGame(), best: 100, updated_at: 100 },
      { telegram_id: 7, game: expectedGame(), best: 50, updated_at: 100 },
    )
    const response = await postSync(db, await signedInitData(), saveAt(1_000))
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      lb: { game: string; rows: { place: number; name: string; best: number }[]; you: number | null }
    }
    expect(body.lb.game).toBe(expectedGame())
    expect(body.lb.rows).toEqual([
      { place: 1, name: 'Аня', best: 100 },
      { place: 2, name: 'Кевин', best: 50 },
    ])
    expect(body.lb.you).toBe(2)
  })

  it('только что побитый рекорд виден в lb того же ответа', async () => {
    const db = new FakeDb([
      { telegram_id: 1, first_name: 'Аня' },
      { telegram_id: 7, first_name: 'Кевин' },
    ])
    db.scores.push({ telegram_id: 1, game: expectedGame(), best: 100, updated_at: 100 })
    const body = (await (await postSync(db, await signedInitData(), saveWithBest({ [expectedGame()]: 300 }))).json()) as {
      lb: { rows: { place: number; name: string; best: number }[]; you: number | null }
    }
    expect(body.lb.rows).toEqual([
      { place: 1, name: 'Кевин', best: 300 },
      { place: 2, name: 'Аня', best: 100 },
    ])
    expect(body.lb.you).toBe(1)
  })

  it('GET отдаёт lb тем же составом', async () => {
    const db = new FakeDb([
      { telegram_id: 1, first_name: 'Аня', utc_offset: 0 },
      { telegram_id: 7, first_name: 'Кевин', utc_offset: 0 },
    ])
    db.scores.push({ telegram_id: 1, game: expectedGame(), best: 100, updated_at: 100 })
    const response = await getSync(db, await signedInitData())
    expect(response.status).toBe(200)
    const body = (await response.json()) as { save: string | null; lb: { game: string; rows: unknown[] } }
    expect(body.lb.game).toBe(expectedGame())
    expect(body.lb.rows).toEqual([{ place: 1, name: 'Аня', best: 100 }])
  })
})
