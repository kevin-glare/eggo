import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG } from '../src/game/config'
import { serialize } from '../src/game/storage'
import type { PetState } from '../src/game/types'
import {
  BURST_INTERVAL_MS,
  BURST_WINDOW_MS,
  CLOUD_POLL_INTERVAL_MS,
  CLOUD_SAVE_INTERVAL_MS,
  OFFLINE_AFTER_MS,
  OP_DEADLINE_MS,
  PULL_INTERVAL_MS,
  POST_INTERVAL_MS,
  WARN_INTERVAL_MS,
  createSyncEngine,
  type PostReply,
  type SyncEngine,
  type SyncEvent,
  type SyncReply,
} from '../src/syncEngine'
import { HOUR, hatchedPet, makePet } from './helpers'

const T0 = 10 * HOUR

interface Harness {
  engine: SyncEngine
  current: PetState | null
  post: ReturnType<typeof vi.fn<(raw: string) => Promise<PostReply | null>>>
  pull: ReturnType<typeof vi.fn<() => Promise<SyncReply | null>>>
  cloudLoad: ReturnType<typeof vi.fn<() => Promise<string | null>>>
  cloudSave: ReturnType<typeof vi.fn<(raw: string) => Promise<void>>>
  events: SyncEvent[]
  /** что транспорт считает последней причиной провала */
  failure: string | null
  /** как в хуке: состояние стало текущим (рендер), затем ушло планировщику (эффект) */
  set(state: PetState | null): void
  /** перевести часы планировщика */
  elapse(ms: number): void
  /** сколько планировщик просил записать состояние (в хуке — перерисовки) */
  setStateCalls: number
  /** текущее время планировщика */
  now(): number
  /** регулярный тик (в хуке — каждую секунду) и дождаться конца обмена */
  tick(): Promise<void>
}

function harness(initial: PetState | null, serverAvailable = true, ready = true): Harness {
  let now = T0
  // общее облако: запись видна следующему чтению, как у настоящего Telegram
  let cloud: string | null = null
  const h: Harness = {
    engine: null as unknown as SyncEngine,
    current: initial,
    post: vi.fn<(raw: string) => Promise<PostReply | null>>(),
    pull: vi.fn<() => Promise<SyncReply | null>>(),
    cloudLoad: vi.fn(async () => cloud),
    cloudSave: vi.fn(async (raw: string) => {
      cloud = raw
    }),
    events: [],
    failure: null,
    setStateCalls: 0,
    set: (state) => {
      h.current = state
      h.engine.update(state)
    },
    elapse: (ms) => {
      now += ms
    },
    now: () => now,
    tick: async () => {
      h.engine.poll()
      await h.engine.idle()
    },
  }
  h.engine = createSyncEngine({
    config: DEFAULT_CONFIG,
    transport: {
      post: h.post,
      pull: h.pull,
      cloudLoad: h.cloudLoad,
      cloudSave: h.cloudSave,
      lastError: () => h.failure,
    },
    now: () => now,
    setState: (update) => {
      h.setStateCalls += 1
      h.current = update(h.current)
    },
    serverAvailable: () => serverAvailable,
    ready: () => ready,
    allowRunaway: () => true,
    onEvent: (event) => {
      h.events.push(event)
    },
  })
  return h
}

/** Сервер, который хранит ровно то, что ему прислали последним. */
function echoServer(h: Harness, base: PetState): void {
  h.post.mockImplementation(async (raw) => ({ save: raw, invited: 0 }))
  h.pull.mockResolvedValue({ save: serialize(base) })
}

/** Открытое приложение: состояние отдано планировщику, первый обмен завершён. */
async function opened(pet: PetState): Promise<Harness> {
  const h = harness(pet)
  echoServer(h, pet)
  h.set(pet)
  await h.engine.idle()
  return h
}

const pet = () => hatchedPet(DEFAULT_CONFIG, { lastTickAt: T0, lastEventAt: T0 })
const posted = (raw: string) => JSON.parse(raw) as { pet: PetState }

describe('syncEngine — устройство видит то же, что и сервер', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('ответ на POST несёт чужое событие: питомец уснул на другом устройстве', async () => {
    const local = pet()
    const server = { ...local, sleeping: true, lastEventAt: T0 + 1_000 }
    const h = harness(local)
    h.post.mockResolvedValue({ save: serialize(server), invited: 0 })
    h.set(local)
    await h.engine.idle()
    expect(h.current?.sleeping).toBe(true)
  })

  it('POST потерялся — чужое событие приезжает первым же GET-ом', async () => {
    const local = pet()
    const server = { ...local, sleeping: false, lastEventAt: T0 + 1_000 }
    const h = harness({ ...local, sleeping: true })
    h.post.mockResolvedValue(null)
    h.pull.mockResolvedValue({ save: serialize(server) })
    h.set(h.current)
    await h.engine.idle()
    expect(h.current?.sleeping).toBe(false)
    expect(h.pull).toHaveBeenCalledTimes(1)
  })

  it('возврат из игры, меню или фона: залп опросов, затем обычный ритм', async () => {
    const h = await opened(pet())
    h.pull.mockClear()

    h.engine.refresh()
    await h.engine.idle()
    h.elapse(BURST_INTERVAL_MS)
    await h.tick()
    h.elapse(BURST_INTERVAL_MS)
    await h.tick()
    expect(h.pull).toHaveBeenCalledTimes(3)

    // окно залпа кончилось: следующий опрос — через обычный интервал
    h.elapse(BURST_WINDOW_MS)
    await h.tick()
    expect(h.pull).toHaveBeenCalledTimes(4)
    h.elapse(PULL_INTERVAL_MS - 1_000)
    await h.tick()
    expect(h.pull).toHaveBeenCalledTimes(4)
    h.elapse(1_000)
    await h.tick()
    expect(h.pull).toHaveBeenCalledTimes(5)
  })

  it('пачка событий возврата (focus, pageshow, visibilitychange) стоит один опрос, а не три', async () => {
    const h = await opened(pet())
    h.pull.mockClear()

    h.engine.refresh()
    h.engine.refresh()
    h.engine.refresh()
    await h.engine.idle()
    expect(h.pull).toHaveBeenCalledTimes(1)
  })

  it('залп идёт от начала запроса: медленный ответ не растягивает шаг', async () => {
    const h = await opened(pet())
    h.pull.mockClear()
    const base = T0
    const sentAt: number[] = []
    // каждый ответ приходит через 1,2 с
    h.pull.mockImplementation(async () => {
      sentAt.push(h.now() - base)
      h.elapse(1_200)
      return { save: null }
    })
    h.engine.refresh()
    await h.engine.idle()
    // секундные тики, как в хуке
    for (let i = 0; i < 7; i++) {
      h.elapse(1_000)
      await h.tick()
    }
    // шаг 2 с от начала запроса: 0 → 2,2 → 4,4 → 6,6. От ответа выходило 0 → 3,2 → 6,4 → 9,6
    expect(sentAt).toEqual([0, 2_200, 4_400, 6_600, 8_800, 11_000, 13_200, 15_400])
  })

  it('новое устройство, стартовый синк не доехал: питомец с сервера приезжает первым опросом', async () => {
    const server = pet()
    const h = harness(null)
    h.pull.mockResolvedValue({ save: serialize(server) })
    h.set(null)
    await h.tick()
    expect(h.current?.name).toBe('Тест')
  })
})

describe('syncEngine — свои события доходят до сервера', () => {
  it('действие игрока уходит сразу, не дожидаясь интервала', async () => {
    const local = pet()
    const h = await opened(local)
    h.post.mockClear()

    h.elapse(1_000)
    h.set({ ...local, stars: 5, lastEventAt: T0 + 1_000 })
    await h.engine.idle()

    expect(h.post).toHaveBeenCalledTimes(1)
    expect(posted(h.post.mock.calls[0]![0]).pet.stars).toBe(5)
  })

  it('два действия подряд: второе уходит следом за первым, а не ждёт ближайшего heartbeat', async () => {
    const local = pet()
    const h = harness(local)
    let release: (reply: PostReply) => void = () => {}
    h.post.mockImplementationOnce(() => new Promise<PostReply | null>((resolve) => (release = resolve)))
    h.post.mockImplementation(async (raw) => ({ save: raw, invited: 0 }))

    h.set(local)
    // первое действие ещё в полёте — игрок успел сделать второе
    h.set({ ...local, stars: 5, lastEventAt: T0 + 1_000 })
    release({ save: serialize(local), invited: 0 })
    await h.engine.idle()

    expect(h.post).toHaveBeenCalledTimes(2)
    expect(posted(h.post.mock.calls[1]![0]).pet.stars).toBe(5)
  })

  it('изменение без штампа события (достижение, покупка) тоже уходит сразу — flush', async () => {
    const local = pet()
    const h = await opened(pet())
    h.post.mockClear()

    h.elapse(1_000)
    h.set({ ...local, achievements: ['streak-7'] })
    h.engine.flush()
    await h.engine.idle()

    expect(h.post).toHaveBeenCalledTimes(1)
  })

  it('изменение без штампа, сделанное пока другой POST в полёте, не съедается его успехом', async () => {    const local = pet()
    const h = harness(local)
    let release: (reply: PostReply) => void = () => {}
    h.post.mockImplementationOnce(() => new Promise<PostReply | null>((resolve) => (release = resolve)))
    h.post.mockImplementation(async (raw) => ({ save: raw, invited: 0 }))

    h.set(local)
    // первый POST ещё летит — а достижение уже открылось
    h.set({ ...local, achievements: ['streak-7'] })
    h.engine.flush()
    release({ save: serialize(local), invited: 0 })
    await h.engine.idle()

    expect(h.post).toHaveBeenCalledTimes(2)
    expect(posted(h.post.mock.calls[1]![0]).pet.achievements).toEqual(['streak-7'])
  })

  it('возврат в приложение и изменение, случившиеся пока обмен в полёте, не теряются', async () => {
    const local = pet()
    const server = { ...local, sleeping: true, lastEventAt: T0 + 5_000 }
    const h = harness(local)
    let release: (reply: PostReply) => void = () => {}
    // сервер в полёте успел услышать сон с другого устройства
    h.post.mockImplementationOnce(() => new Promise<PostReply | null>((resolve) => (release = resolve)))
    h.post.mockImplementation(async (raw) => ({ save: raw === serialize(local) ? serialize(server) : raw, invited: 0 }))

    h.set(local)
    h.engine.refresh()
    h.set({ ...local, stars: 5 })
    h.engine.flush()
    release({ save: serialize(server), invited: 0 })
    await h.engine.idle()

    // изменение не потеряно: второй POST его унёс; чужой сон приехал ответом сервера
    expect(h.post).toHaveBeenCalledTimes(2)
    expect(posted(h.post.mock.calls[1]![0]).pet.stars).toBe(5)
    expect(h.current?.sleeping).toBe(true)
  })

  it('стартовый синк уже доставил событие — планировщик не повторяет тот же POST', async () => {
    const local = pet()
    const h = harness(local)
    echoServer(h, local)
    h.engine.acknowledged(local.lastEventAt)
    h.set(local)
    await h.tick()
    expect(h.post).not.toHaveBeenCalled()
  })

  it('в покое свой сейв уходит раз в минуту: каждый POST пишет в базу, а лимит записей общий на всех', async () => {
    const h = await opened(pet())
    h.post.mockClear()

    h.elapse(POST_INTERVAL_MS / 2)
    await h.tick()
    expect(h.post).not.toHaveBeenCalled()
    h.elapse(POST_INTERVAL_MS / 2)
    await h.tick()
    expect(h.post).toHaveBeenCalledTimes(1)
  })

  it('безымянное яйцо — ещё не питомец: ни на сервер не уезжает, ни опрос не делает', async () => {
    const egg = makePet(DEFAULT_CONFIG, { name: null, lastTickAt: T0, lastEventAt: T0 })
    const h = harness(egg)
    h.pull.mockResolvedValue({ save: null })
    h.set(egg)
    await h.engine.idle()
    h.elapse(POST_INTERVAL_MS * 2)
    await h.tick()
    expect(h.post).not.toHaveBeenCalled()
    expect(h.pull).not.toHaveBeenCalled()
    expect(h.cloudSave).not.toHaveBeenCalled()
  })

  it('пока стартовый синк не закончился, планировщик стоит: старт принадлежит ему', async () => {
    const local = pet()
    const h = harness(local, true, false)
    echoServer(h, local)
    h.set(local)
    await h.tick()
    expect(h.post).not.toHaveBeenCalled()
    expect(h.pull).not.toHaveBeenCalled()
  })

  it('счётчик приглашённых и факт связи с сервером уходят наружу', async () => {
    const local = pet()
    const h = harness(local)
    h.post.mockResolvedValue({ save: serialize(local), invited: 2 })
    h.set(local)
    await h.engine.idle()
    expect(h.events).toContainEqual({ type: 'invited', count: 2 })
    expect(h.events).toContainEqual({ type: 'contact' })
  })

  it('таблица игры дня, провезённая с синком, уходит наружу событием dayLb (POST и GET)', async () => {
    const local = pet()
    const board = { game: 'snake', rows: [{ place: 1, name: 'Аня', best: 100 }], you: null }

    const post = harness(local)
    post.post.mockResolvedValue({ save: serialize(local), invited: 0, lb: board })
    post.set(local)
    await post.engine.idle()
    expect(post.events).toContainEqual({ type: 'dayLb', board })

    // POST теряется — планировщик сразу тянет GET, таблица едет и в нём
    const pull = harness(local)
    pull.post.mockResolvedValue(null)
    pull.pull.mockResolvedValue({ save: serialize(local), lb: board })
    pull.set(local)
    await pull.engine.idle()
    expect(pull.events).toContainEqual({ type: 'dayLb', board })

    // без таблицы в ответе события нет: клиент не должен обнулять свой топ
    const bare = harness(local)
    bare.post.mockResolvedValue({ save: serialize(local), invited: 0 })
    bare.set(local)
    await bare.engine.idle()
    expect(bare.events).not.toContainEqual(expect.objectContaining({ type: 'dayLb' }))
  })
})

describe('syncEngine — резервный канал: облако Telegram', () => {
  it('сервер молчит, облако работает: чужое событие приезжает по облаку', async () => {
    const local = pet()
    const other = { ...local, sleeping: true, lastEventAt: T0 + 1_000 }
    const h = harness(local)
    h.post.mockResolvedValue(null)
    h.pull.mockResolvedValue(null)
    h.cloudLoad.mockResolvedValue(serialize(other))

    h.set(local)
    await h.engine.idle()

    expect(h.current?.sleeping).toBe(true)
  })

  it('своё событие сразу уходит в облако: его заберут другие устройства, даже когда сервер молчит', async () => {
    const local = pet()
    const h = await opened(pet())
    h.cloudSave.mockClear()

    h.elapse(1_000)
    h.set({ ...local, stars: 5, lastEventAt: T0 + 1_000 })
    await h.engine.idle()

    expect(h.cloudSave).toHaveBeenCalledTimes(1)
    expect(JSON.parse(h.cloudSave.mock.calls[0]![0]) as { pet: PetState }).toMatchObject({ pet: { stars: 5 } })
  })

  it('устаревшая запись в облаке не откатывает состояние', async () => {
    const local = { ...pet(), stars: 7 }
    const h = await opened(local)
    const older = { ...pet(), stars: 0, lastEventAt: T0 - HOUR }
    h.cloudLoad.mockResolvedValue(serialize(older))

    h.engine.refresh()
    await h.engine.idle()

    expect(h.current?.stars).toBe(7)
    expect(h.current?.lastEventAt).toBe(T0)
  })

  it('в покое облако читается редко, а пишется только по событию', async () => {
    const h = await opened(pet())
    h.cloudLoad.mockClear()
    h.cloudSave.mockClear()

    h.elapse(CLOUD_POLL_INTERVAL_MS / 2)
    await h.tick()
    expect(h.cloudLoad).not.toHaveBeenCalled()

    h.elapse(CLOUD_POLL_INTERVAL_MS / 2)
    await h.tick()
    expect(h.cloudLoad).toHaveBeenCalledTimes(1)
    expect(h.cloudSave).not.toHaveBeenCalled()
  })

  it('в покое аварийная копия обновляется раз в CLOUD_SAVE_INTERVAL', async () => {
    const h = await opened(pet())
    h.cloudSave.mockClear()

    h.elapse(CLOUD_SAVE_INTERVAL_MS - 1_000)
    await h.tick()
    expect(h.cloudSave).not.toHaveBeenCalled()
    h.elapse(1_000)
    await h.tick()
    expect(h.cloudSave).toHaveBeenCalledTimes(1)
  })

  it('своя запись не затирает чужое событие: перед записью облако читается даже вне расписания', async () => {
    // общее облако Telegram: значение целиком, как его видят оба устройства
    let cloud: string | null = null
    const shared = {
      cloudLoad: async () => cloud,
      cloudSave: async (raw: string) => {
        cloud = raw
      },
    }
    const openOn = async (state: PetState) => {
      const h = harness(state)
      echoServer(h, state)
      h.cloudLoad.mockImplementation(shared.cloudLoad)
      h.cloudSave.mockImplementation(shared.cloudSave)
      h.set(state)
      await h.engine.idle()
      return h
    }
    const local = pet()
    const a = await openOn(local)
    const b = await openOn(local)

    // B уложил питомца — событие ушло и на сервер, и в облако
    b.elapse(1_000)
    b.set({ ...local, sleeping: true, lastEventAt: T0 + 1_000 })
    await b.engine.idle()
    expect(cloud).toContain('"sleeping":true')

    // A открывает достижение: запись в облако назрела, а опрос по расписанию — нет
    a.elapse(2_000)
    a.set({ ...local, achievements: ['streak-7'] })
    a.engine.flush()
    await a.engine.idle()

    // A сначала прочёл чужое — и не затёр его своим снимком
    expect(a.current?.sleeping).toBe(true)
    expect(cloud).toContain('"sleeping":true')
  })

  it('запись в облако не держит канал дольше дедлайна', async () => {
    vi.useFakeTimers()
    const local = pet()
    const h = harness(local)
    echoServer(h, local)
    // облако приняло запись и замолчало навсегда
    h.cloudSave.mockImplementationOnce(() => new Promise<void>(() => {}))
    h.set(local)
    await vi.advanceTimersByTimeAsync(OP_DEADLINE_MS + 1)
    await h.engine.idle()

    h.cloudLoad.mockClear()
    h.elapse(CLOUD_POLL_INTERVAL_MS)
    await h.tick()
    expect(h.cloudLoad).toHaveBeenCalledTimes(1)
  })

  it('свой снимок из облака не считается чужим: лишней перерисовки нет', async () => {
    const local = pet()
    // в облаке лежит свой старый снимок — содержательно другой
    let cloud: string | null = serialize({ ...local, stars: 0, lastEventAt: T0 - HOUR })
    const h = harness(local)
    echoServer(h, local)
    h.cloudLoad.mockImplementation(async () => cloud)
    h.cloudSave.mockImplementation(async (raw: string) => {
      cloud = raw
    })
    h.set(local)
    await h.engine.idle()
    // первое чтение: снимок ещё не видели — запись пропущена; второе: пишем свой
    h.elapse(1_000)
    await h.tick()
    expect(posted(cloud ?? '').pet.lastEventAt).toBe(T0)

    h.setStateCalls = 0
    h.elapse(CLOUD_POLL_INTERVAL_MS)
    await h.tick()
    expect(h.setStateCalls).toBe(0)
  })

  it('пустое облако — не препятствие: на новом устройстве копия появляется', async () => {
    const h = await opened(pet())
    expect(h.cloudSave).toHaveBeenCalledTimes(1)
  })
})

describe('syncEngine — когда связи нет', () => {
  it('зависший запрос не блокирует синк: после дедлайна обмен продолжается', async () => {
    vi.useFakeTimers()
    const local = pet()
    const server = { ...local, sleeping: true, lastEventAt: T0 + 1_000 }
    const h = harness(local)
    // висит и не отзывается ни на abort, ни на что-либо ещё
    h.post.mockImplementationOnce(() => new Promise<PostReply | null>(() => {}))
    h.post.mockResolvedValue({ save: serialize(local), invited: 0 })
    h.pull.mockResolvedValue({ save: serialize(server) })

    h.set(local)
    const hung = h.engine.idle()
    await vi.advanceTimersByTimeAsync(OP_DEADLINE_MS + 1)
    await hung
    // повисший POST брошен по дедлайну — событие доехало запасным GET-ом
    expect(h.current?.sleeping).toBe(true)

    h.elapse(POST_INTERVAL_MS * 2)
    await h.tick()
    expect(h.post).toHaveBeenCalledTimes(2)
  })

  it('после провала попытки повторяются по нарастающей паузе, а не подряд', async () => {
    const local = pet()
    const h = harness(local)
    h.post.mockResolvedValue(null)
    h.pull.mockResolvedValue(null)
    h.set(local)
    await h.engine.idle()
    expect(h.post).toHaveBeenCalledTimes(1)
    expect(h.pull).toHaveBeenCalledTimes(1)

    h.elapse(500)
    await h.tick()
    expect(h.post).toHaveBeenCalledTimes(1)

    h.elapse(500)
    await h.tick()
    expect(h.post).toHaveBeenCalledTimes(2)
    expect(h.pull).toHaveBeenCalledTimes(2)

    // вторая пауза длиннее первой
    h.elapse(1_000)
    await h.tick()
    expect(h.post).toHaveBeenCalledTimes(2)
    h.elapse(1_000)
    await h.tick()
    expect(h.post).toHaveBeenCalledTimes(3)
  })

  it('короткий сбой — молча; долгая потеря связи — одно предупреждение и «восстановлена» при успехе', async () => {
    const local = pet()
    const h = harness(local)
    h.post.mockResolvedValue(null)
    h.pull.mockResolvedValue(null)
    h.set(local)
    await h.engine.idle()
    h.elapse(OFFLINE_AFTER_MS / 2)
    await h.tick()
    expect(h.events).not.toContainEqual({ type: 'offline' })

    h.elapse(OFFLINE_AFTER_MS)
    await h.tick()
    expect(h.events).toContainEqual({ type: 'offline' })
    // связи по-прежнему нет: повтор — не чаще раза в WARN_INTERVAL
    h.elapse(WARN_INTERVAL_MS / 2)
    await h.tick()
    expect(h.events.filter((e) => e.type === 'offline')).toHaveLength(1)

    echoServer(h, local)
    // связь вернулась: следующая попытка — по истечении паузы повтора
    h.elapse(POST_INTERVAL_MS)
    await h.tick()
    expect(h.events).toContainEqual({ type: 'online' })
  })

  it('вне Telegram канала нет по определению: ни запросов, ни тревоги', async () => {
    const local = pet()
    const h = harness(local, false)
    h.set(local)
    h.elapse(OFFLINE_AFTER_MS * 2)
    await h.tick()
    expect(h.post).not.toHaveBeenCalled()
    expect(h.pull).not.toHaveBeenCalled()
    expect(h.events).toEqual([])
  })

  it('здоровье синка видно снаружи: когда последний раз слышали сервер и что не так', async () => {
    const local = pet()
    const h = harness(local)
    h.failure = 'http-429'
    h.post.mockResolvedValue(null)
    h.pull.mockResolvedValue(null)
    h.set(local)
    await h.engine.idle()
    expect(h.engine.health()).toEqual({ lastServerOkAt: null, lastCloudOkAt: null, failingSince: T0, failure: 'http-429' })

    h.failure = null
    echoServer(h, local)
    h.elapse(POST_INTERVAL_MS)
    await h.tick()
    expect(h.engine.health()).toMatchObject({
      lastServerOkAt: T0 + POST_INTERVAL_MS,
      failingSince: null,
      failure: null,
    })
  })
})
