import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type TelegramModule = typeof import('../src/telegram')

/** Подписанные данные запуска: транспорту нужен только сам факт initData. */
const INIT_DATA = 'query_id=qa&auth_date=1&user=%7B%22id%22%3A1%7D&hash=zz'

const SAVE = JSON.stringify({ version: 1, pet: { name: 'Тест' } })

/** Свежий модуль с заглушкой Telegram: счётчики 401 и ретраев не текут между тестами. */
async function loadTelegram(extraWindow: Record<string, unknown> = {}): Promise<TelegramModule> {
  vi.resetModules()
  vi.stubGlobal('window', {
    Telegram: { WebApp: { platform: 'android', initData: INIT_DATA } },
    ...extraWindow,
  })
  return import('../src/telegram')
}

function jsonFetch(status: number, body: unknown, calls: { url: string; init?: RequestInit }[] = []) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    return new Response(JSON.stringify(body), { status })
  })
}

describe('транспорт синка', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('повисший fetch не держит синк в полёте навсегда: попытка завершается по таймауту', async () => {
    // часть вебвью не отзывается на abort — такой запрос висит вечность
    const { petStore } = await loadTelegram()
    const hanging = vi.fn(() => new Promise<Response>(() => {}))
    vi.stubGlobal('fetch', hanging)

    const result = petStore.serverSync(SAVE)
    await vi.advanceTimersByTimeAsync(70_000)

    await expect(result).resolves.toBeNull()
    // цепочка не застряла на первой попытке: все ретраи состоялись
    expect(hanging).toHaveBeenCalledTimes(4)
  })

  it('GET-опрос ходит мимо кэшей: no-store и новый адрес на каждый запрос', async () => {
    // адрес опроса в рамках сессии постоянен (initData не меняется): кэш по
    // пути — браузерный или проки оператора — годами отдавал бы устаревший сейв
    const { petStore } = await loadTelegram()
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', jsonFetch(200, { save: null }, calls))

    await petStore.serverPull()
    await petStore.serverPull()

    expect(calls.map((c) => c.init?.cache)).toEqual(['no-store', 'no-store'])
    expect(calls[0]!.url).not.toBe(calls[1]!.url)
  })

  it('одиночный POST возвращает слитый сейв и счётчик приглашённых', async () => {
    const { postSyncOnce } = await loadTelegram()
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal('fetch', jsonFetch(200, { save: SAVE, invited: 3 }, calls))

    const reply = await postSyncOnce(SAVE)

    expect(reply).toEqual({ save: SAVE, invited: 3 })
    const body = JSON.parse(String(calls[0]!.init?.body)) as { initData: string; save: string }
    expect(body).toMatchObject({ initData: INIT_DATA, save: SAVE })
  })

  it('таблица игры дня разбирается из ответа синка; битая и отсутствующая — её просто нет', async () => {
    const { petStore } = await loadTelegram()
    const board = { game: 'snake', rows: [{ place: 1, name: 'Аня', best: 100 }], you: 2 }

    vi.stubGlobal('fetch', jsonFetch(200, { save: SAVE, invited: 0, lb: board }))
    expect((await petStore.serverPull())?.lb).toEqual(board)

    vi.stubGlobal('fetch', jsonFetch(200, { save: SAVE, invited: 0, lb: { game: 42, rows: 'нет' } }))
    expect((await petStore.serverPull())?.lb).toBeUndefined()

    // старый сервер без поля lb: состояние таблицы на клиенте не обнуляется
    vi.stubGlobal('fetch', jsonFetch(200, { save: SAVE, invited: 0 }))
    expect((await petStore.serverPull())?.lb).toBeUndefined()
  })

  it('одиночные попытки честно сдаются после провала: сеть и не-2xx — оба null', async () => {
    const { postSyncOnce, pullSyncOnce, lastSyncFailure } = await loadTelegram()
    const forbidden = vi.fn(async () => new Response('forbidden', { status: 403 }))
    vi.stubGlobal('fetch', forbidden)

    expect(await pullSyncOnce()).toBeNull()
    expect(lastSyncFailure()).toBe('http-403')

    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    })
    vi.stubGlobal('fetch', offline)
    expect(await postSyncOnce(SAVE)).toBeNull()
    expect(lastSyncFailure()).toBe('network')
  })

  it('«200» с не-JSON телом (заглушка вместо сервера) — провал, а не «сервер услышал»', async () => {
    // иначе заглушка помечает событие доставленным и разрешает решать уход питомца
    const { postSyncOnce, pullSyncOnce, lastSyncFailure } = await loadTelegram()
    const captive = vi.fn(async () => new Response('<html>Войдите в сеть</html>', { status: 200 }))
    vi.stubGlobal('fetch', captive)

    expect(await pullSyncOnce()).toBeNull()
    expect(await postSyncOnce(SAVE)).toBeNull()
    expect(lastSyncFailure()).toBe('protocol')

    // число — тоже не ответ сервера
    vi.stubGlobal('fetch', vi.fn(async () => new Response('42', { status: 200 })))
    expect(await postSyncOnce(SAVE)).toBeNull()
    expect(lastSyncFailure()).toBe('protocol')
  })

  it('протухший initData: серия 401 перезагружает страницу один раз, а не по кругу', async () => {
    const reload = vi.fn()
    const sessionStorage = new Map<string, string>()
    const { petStore } = await loadTelegram({
      sessionStorage: {
        getItem: (key: string) => sessionStorage.get(key) ?? null,
        setItem: (key: string, value: string) => void sessionStorage.set(key, value),
        removeItem: (key: string) => void sessionStorage.delete(key),
      },
      location: { reload },
    })
    const unauthorized = vi.fn(async () => new Response('{"error":"unauthorized"}', { status: 401 }))
    vi.stubGlobal('fetch', unauthorized)

    // вторая мёртвая цепочка сразу за первой — в пределах паузы 15 минут
    const chains = [petStore.serverSync(SAVE), petStore.serverSync(SAVE)]
    await vi.advanceTimersByTimeAsync(70_000)

    expect(await Promise.all(chains)).toEqual([null, null])
    expect(unauthorized).toHaveBeenCalledTimes(8)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})
