import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CONFIG } from '../src/game/config'
import { serialize } from '../src/game/storage'
import type { PetState } from '../src/game/types'
import {
  BURST_INTERVAL_MS,
  BURST_WINDOW_MS,
  CLOUD_POLL_INTERVAL_MS,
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
  /** регулярный тик (в хуке — каждую секунду) и дождаться конца обмена */
  tick(): Promise<void>
}

function harness(initial: PetState | null, serverAvailable = true, ready = true): Harness {
  let now = T0
  const h: Harness = {
    engine: null as unknown as SyncEngine,
    current: initial,
    post: vi.fn<(raw: string) => Promise<PostReply | null>>(),
    pull: vi.fn<() => Promise<SyncReply | null>>(),
    cloudLoad: vi.fn<() => Promise<string | null>>().mockResolvedValue(null),
    cloudSave: vi.fn<(raw: string) => Promise<void>>().mockResolvedValue(undefined),
    events: [],
    failure: null,
    set: (state) => {
      h.current = state
      h.engine.update(state)
    },
    elapse: (ms) => {
      now += ms
    },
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
    // каждый ответ приходит через 600 мс
    h.pull.mockImplementation(async () => {
      h.elapse(600)
      return { save: null }
    })
    h.engine.refresh()
    await h.engine.idle()
    h.elapse(BURST_INTERVAL_MS)
    await h.tick()
    h.elapse(BURST_INTERVAL_MS)
    await h.tick()
    // шаг ровно 2 с: опрос в 0, 2 и 4 с, а не в 0, 2,6 и 5,2
    expect(h.pull).toHaveBeenCalledTimes(3)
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

  it('изменение без штампа, сделанное пока другой POST в полёте, не съедается его успехом', async () => {
    const local = pet()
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
