/**
 * Планировщик синка: решает, когда нести свой сейв на сервер (POST), когда
 * спрашивать чужие изменения (GET) и когда сказать игроку, что связи нет.
 *
 * Правила простые и выведены из того, как игрок пользуется несколькими
 * устройствами:
 *  - событие игрока (покормил, уложил, купил) уходит на сервер сразу;
 *  - открытие и возврат из фона, игры или меню — залп частых опросов: именно
 *    в этот момент другое устройство успело что-то сделать;
 *  - в покое опрос редкий, а свой сейв уходит ещё реже: POST пишет в базу,
 *    и дневной лимит записей у бесплатного тарифа один на всех игроков.
 *
 * Резервный канал — облако Telegram: оно ходит через сам Telegram, мимо
 * Cloudflare, поэтому устройства обмениваются событиями, даже когда наш
 * сервер для одного из них недоступен.
 *
 * Модуль без React и без сети: транспорт, часы и запись состояния
 * внедряются — потому всё проверяется юнит-тестами. Хук лишь вызывает
 * update/flush/refresh/poll.
 */

import type { GameConfig } from './game/config'
import { rollAppearance } from './game/appearance'
import { catchUp, deserialize, mergeRemoteSave, serialize } from './game/storage'
import type { PetState } from './game/types'
import type { DayBoard, PostReply, SyncReply } from './telegram'

export type { PostReply, SyncReply, DayBoard }

/**
 * Как часто в покое спрашиваем сервер о чужих изменениях. Это лёгкий GET —
 * базу он не пишет, но запросы тарифа ограничены (100k в день на всех).
 */
export const PULL_INTERVAL_MS = 10_000
/** Возврат из фона, игры или меню: опрос идёт залпом, пока открыто окно. */
export const BURST_INTERVAL_MS = 2_000
export const BURST_WINDOW_MS = 30_000
/** События возврата в приложение приходят пачкой: ближе друг к другу, чем этот интервал, считаются одним возвращением. */
export const REFRESH_COALESCE_MS = 1_000
/**
 * Как часто в покое отдаём свой сейв целиком. Событие игрока уходит сразу,
 * а heartbeat нужен лишь затем, чтобы сервер знал, что игрок рядом: каждый
 * POST пишет в базу до шести строк, и лимит записей общий на всех.
 */
export const POST_INTERVAL_MS = 60_000
/** Пауза перед повтором после провала: сеть чаще отпускает быстро, поэтому лестница короткая. */
export const RETRY_BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const
/** Сколько связи нет непрерывно, прежде чем предупредить игрока, и как часто повторять. */
export const OFFLINE_AFTER_MS = 20_000
export const WARN_INTERVAL_MS = 5 * 60_000
/** Резервный канал: как часто читаем облако Telegram и как часто пишем в него в покое (событие — сразу). */
export const CLOUD_POLL_INTERVAL_MS = 8_000
export const CLOUD_SAVE_INTERVAL_MS = 15_000
/** Страховка: транспорт обязан завершаться сам, но планировщик не может зависнуть вместе с ним. */
export const OP_DEADLINE_MS = 15_000
/** Сколько раундов подряд обмен повторяется, если во время него пришли новые просьбы. */
const MAX_ROUNDS = 3

/** Транспорт: одиночные попытки, без внутренних ретраев — частотой распоряжается планировщик. */
export interface SyncTransport {
  /** одна попытка POST своего сейва; null — не доехал */
  post(raw: string): Promise<PostReply | null>
  /** одна попытка GET: слитый сейв из базы; null — не доехал */
  pull(): Promise<SyncReply | null>
  /** причина последнего провала ('network', 'http-401'…); null — транспорт не знает */
  lastError?(): string | null
  /** резервный канал: аварийная копия сейва в облаке Telegram; null — облака нет или оно молчит */
  cloudLoad(): Promise<string | null>
  cloudSave(raw: string): Promise<void>
}

export type SyncEvent =
  /** сервер ответил: его слово считается (в том числе об уходе питомца) */
  | { type: 'contact' }
  /** сколько друзей пришло по ссылке — по счётчику на сервере */
  | { type: 'invited'; count: number | null }
  /** таблица игры дня, провезённая в ответе синка: пикер рисует её мгновенно */
  | { type: 'dayLb'; board: DayBoard }
  /** связи с сервером нет долго — предупредить игрока */
  | { type: 'offline' }
  /** связь вернулась после предупреждения */
  | { type: 'online' }

export interface SyncDeps {
  transport: SyncTransport
  config: GameConfig
  /** часы планировщика; в тестах — управляемые */
  now(): number
  setState(update: (current: PetState | null) => PetState | null): void
  /** канал до сервера есть вовсе? Вне Telegram его нет — и это не «потеря связи» */
  serverAvailable(): boolean
  /**
   * стартовый синк закончился: до этого устройством владеет он — он же
   * встречает игрока приветствием, и перебивать его нельзя
   */
  ready(): boolean
  /** можно ли решать уход питомца по этому слиянию (сервер свершился с устройством) */
  allowRunaway(): boolean
  onEvent(event: SyncEvent): void
}

/** Что известно о связи устройства — для строки статуса в меню. */
export interface SyncHealth {
  /** последний успешный обмен с сервером; null — в этой сессии его не было */
  lastServerOkAt: number | null
  /** последний успешный обмен с облаком Telegram; null — не было или облака нет */
  lastCloudOkAt: number | null
  /** с какого момента попытки падают подряд; null — связь есть */
  failingSince: number | null
  /** последняя причина провала ('network', 'http-401'…); null — неизвестна */
  failure: string | null
}

export interface SyncEngine {
  /** состояние изменилось (тик или действие): запомнить сейв; новое событие игрока — отправить сейчас */
  update(state: PetState | null): void
  /** изменение без штампа события (достижение, покупка) — отправить сейчас */
  flush(): void
  /** вернуть свежесть немедленно: открытие, возврат из фона, игры или меню */
  refresh(): void
  /** регулярный тик: планировщик сам решает, что пора */
  poll(): void
  /** как дела со связью — для строки статуса в меню */
  health(): SyncHealth
  /**
   * Стартовый синк уже отдал серверу событие с этим штампом: повторять его
   * тем же POST сразу после старта незачем (каждый POST — записи в базу).
   */
  acknowledged(eventAt: number): void
  /** дождаться конца всех обменов в полёте (сеть и облако) — для тестов */
  idle(): Promise<void>
}

function backoffMs(failures: number): number {
  return RETRY_BACKOFF_MS[Math.min(failures, RETRY_BACKOFF_MS.length) - 1]!
}

export function createSyncEngine(deps: SyncDeps): SyncEngine {
  const { config, transport } = deps
  const NEVER = Number.NEGATIVE_INFINITY

  /** последний сейв, штамп события в нём и назван ли питомец: уносить на сервер нужно именно его */
  let raw: string | null = null
  let rawEventAt: number | null = null
  let rawNamed = false
  /** номер поколения сейва: растёт с каждым update */
  let rawSeq = 0
  /**
   * Изменение без штампа события (достижение, покупка) — в каком поколении
   * оно случилось. Успех POST очищает счёт, только если POST унёс это
   * поколение: изменение, сделанное пока запрос летел, не должно пропадать.
   */
  let dirtySeq = 0
  /** событие, о котором сервер уже знает (дошло последним POST) */
  let ackedEventAt: number | null = null
  let seenEventAt: number | null = null
  let lastPostOkAt = NEVER
  let lastPullOkAt = NEVER
  let nextPostAt = 0
  let nextPullAt = 0
  let postFailures = 0
  let pullFailures = 0
  let forcePull = false
  let refreshedAt = NEVER
  let burstUntil = 0
  /** с какого момента связь пропала; null — связь есть */
  let failingSince: number | null = null
  let failure: string | null = null
  let lastCloudOkAt: number | null = null
  let warnedAt = NEVER
  let warned = false
  let inFlight: Promise<void> | null = null
  let queued = false
  /** все обмены в полёте — с сетью и с облаком; idle ждёт, пока не опустеет */
  const pending = new Set<Promise<void>>()
  /** резервный канал: что видели в облаке, когда читали и писали, есть ли незаписанное */
  let cloudBusy = false
  let cloudSeen: string | null = null
  let cloudPollAt = NEVER
  let cloudSaveAt = NEVER
  let cloudDirty = false
  let forceCloud = false

  function applyRemote(saveRaw: string | null): void {
    if (saveRaw === null) return
    const now = deps.now()
    deps.setState((current) => {
      if (current === null) {
        // питомца на устройстве нет — стартовый синк не доехал; сервер привозит своего
        const remote = deserialize(saveRaw, rollAppearance(Math.random))
        return remote !== null && remote.name !== null ? catchUp(remote, now, config, { allowRunaway: deps.allowRunaway() }) : current
      }
      // слияние честное, по полям: своё свежее событие остаётся, чужое — приезжает
      const merged = mergeRemoteSave(saveRaw, current, current.appearance, config)
      if (merged === current || merged === null) return current
      return catchUp(merged, now, config, { allowRunaway: deps.allowRunaway() })
    })
  }

  /** Транспорт обязан завершаться сам; это вторая страховка — планировщик не виснет вместе с ним. */
  function settled<T>(promise: Promise<T>): Promise<T | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), OP_DEADLINE_MS)
      promise.then(
        (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        () => {
          clearTimeout(timer)
          resolve(null)
        },
      )
    })
  }

  function noteSuccess(): void {
    failingSince = null
    failure = null
    if (warned) {
      warned = false
      deps.onEvent({ type: 'online' })
    }
    deps.onEvent({ type: 'contact' })
  }

  function noteFailure(): void {
    const now = deps.now()
    if (failingSince === null) failingSince = now
    failure = transport.lastError?.() ?? 'network'
    // короткий сбой — не повод для тоста; предупреждаем, только когда связи нет долго
    if (now - failingSince >= OFFLINE_AFTER_MS && now - warnedAt >= WARN_INTERVAL_MS) {
      warnedAt = now
      warned = true
      deps.onEvent({ type: 'offline' })
    }
  }

  /** Один обмен с сервером: при необходимости POST, за ним — GET. */
  async function exchange(): Promise<void> {
    const now = deps.now()
    if (!deps.ready()) return
    // безымянное яйцо — ещё не питомец: на сервер не льём, иначе второй девайс
    // с новым яйцом перезапишет настоящего питомца из базы, — и не спрашиваем:
    // яйцо принимает стартовый синк, а не опрос
    if (raw !== null && !rawNamed) return
    // резервный канал идёт своим ходом, параллельно сети: живёт в Telegram,
    // поэтому работает и там, где наш сервер недоступен
    if (raw !== null) void cloudExchange()
    // событие считается неотправленным по сейву, который уйдёт: живое
    // состояние в этот момент может быть уже новее
    const canPost = raw !== null
    const eventUnsent = rawEventAt !== null && rawEventAt !== ackedEventAt
    const postDue =
      canPost && now >= nextPostAt && (dirtySeq > 0 || eventUnsent || now - lastPostOkAt >= POST_INTERVAL_MS)
    const interval = now < burstUntil ? BURST_INTERVAL_MS : PULL_INTERVAL_MS
    const pullDue = forcePull || (now >= nextPullAt && now - lastPullOkAt >= interval)
    forcePull = false
    if (!postDue && !pullDue) return
    if (!deps.serverAvailable()) return

    const posted = raw
    const postedEventAt = rawEventAt
    const postedSeq = rawSeq
    if (postDue && posted !== null) {
      const reply = await settled(transport.post(posted))
      if (reply !== null) {
        // ответ POST — тот же слитый сейв, что дал бы GET: отдельный опрос не нужен
        ackedEventAt = postedEventAt ?? ackedEventAt
        if (dirtySeq <= postedSeq) dirtySeq = 0
        postFailures = 0
        // ритм считаем от начала запроса: медленный ответ не растягивает шаг
        lastPostOkAt = now
        lastPullOkAt = now
        deps.onEvent({ type: 'invited', count: reply.invited ?? null })
        // таблица игры дня приехала с синком — пикер нарисует её без запроса
        if (reply.lb !== undefined && reply.lb !== null) deps.onEvent({ type: 'dayLb', board: reply.lb })
        // сначала «сервер услышал» — и только потом слияние: оно решает уход
        noteSuccess()
        applyRemote(reply.save)
        return
      }
      postFailures += 1
      nextPostAt = deps.now() + backoffMs(postFailures)
      noteFailure()
      // POST потерялся — сразу спрашиваем GET-ом: часть сетей теряет только POST с телом
    }
    const pullSentAt = deps.now()
    const reply = await settled(transport.pull())
    if (reply !== null) {
      pullFailures = 0
      lastPullOkAt = pullSentAt
      noteSuccess()
      if (reply.lb !== undefined && reply.lb !== null) deps.onEvent({ type: 'dayLb', board: reply.lb })
      applyRemote(reply.save)
      return
    }
    pullFailures += 1
    nextPullAt = deps.now() + backoffMs(pullFailures)
    noteFailure()
  }

  /** Один обмен с облаком: обязательно читаем, затем — нужно ли — пишем свою копию. */
  async function cloudLoop(): Promise<void> {
    const now = deps.now()
    const pollDue = forceCloud || now - cloudPollAt >= CLOUD_POLL_INTERVAL_MS
    const saveDue = rawNamed && raw !== null && (cloudDirty || now - cloudSaveAt >= CLOUD_SAVE_INTERVAL_MS)
    if (!pollDue && !saveDue) return
    // Чтение — перед КАЖДОЙ записью, а не только по расписанию опроса:
    // своё событие отправляется сразу, и без чтения оно затирало бы чужое,
    // положенное другим устройством между опросами. Расписание опроса
    // ограничивает, как часто читаем, когда писать нечего
    cloudPollAt = now
    forceCloud = false
    const cloudRaw = await settled(transport.cloudLoad())
    if (cloudRaw !== null) lastCloudOkAt = deps.now()
    // не прочитали при чужой записи в облаке — писать вслепую нельзя: затрём
    // её. Пустое облако — не препятствие: новому устройству копия нужна
    if (cloudRaw === null && cloudSeen !== null) return
    if (cloudRaw !== null && cloudRaw !== cloudSeen) {
      cloudSeen = cloudRaw
      applyRemote(cloudRaw)
      // сейчас в raw ещё дослияние — своей снимок уйдёт следующим проходом
      return
    }
    if (!saveDue || raw === null) return
    cloudSaveAt = now
    cloudDirty = false
    const saved = raw
    await settled(transport.cloudSave(saved))
    // своя запись — это и есть «что мы видели»: следующее чтение не должно
    // принимать её за чужое событие и зря перерисовывать
    cloudSeen = saved
  }

  function cloudExchange(): Promise<void> {
    if (cloudBusy) return Promise.resolve()
    cloudBusy = true
    const task = cloudLoop()
      .catch(() => {
        // облако — страховочный канал: его сбой ничего не ломает, вернёмся следующим проходом
      })
      .finally(() => {
        cloudBusy = false
        pending.delete(task)
      })
    pending.add(task)
    return task
  }

  async function loop(): Promise<void> {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      queued = false
      try {
        await exchange()
      } catch {
        // транспорт бросил синхронно — это провал попытки, а не конец синка
        noteFailure()
      }
      if (!queued) return
    }
  }

  function run(): Promise<void> {
    if (inFlight !== null) {
      queued = true
      return inFlight
    }
    const cycle = loop().finally(() => {
      inFlight = null
      pending.delete(cycle)
      // просьба пришла в щель между концом цикла и освобождением
      if (queued) {
        queued = false
        void run()
      }
    })
    inFlight = cycle
    pending.add(cycle)
    return cycle
  }

  return {
    update(state) {
      if (state === null) {
        raw = null
        return
      }
      raw = serialize(state)
      rawEventAt = state.lastEventAt
      rawNamed = state.name !== null
      rawSeq += 1
      if (seenEventAt === state.lastEventAt) return
      seenEventAt = state.lastEventAt
      // новое событие игрока — своя попытка, без ожидания паузы прошлых неудач;
      // и в облако оно тоже уходит сразу
      postFailures = 0
      nextPostAt = 0
      cloudDirty = true
      void run()
    },

    flush() {
      dirtySeq = Math.max(dirtySeq, rawSeq)
      cloudDirty = true
      void run()
    },

    refresh() {
      const now = deps.now()
      // focus, pageshow и visibilitychange приходят пачкой: один опрос на всех
      if (now - refreshedAt < REFRESH_COALESCE_MS) return
      refreshedAt = now
      // активный залп не продлеваем: каждое следующее возвращение в приложение
      // и так заставляет спросить сразу
      if (now >= burstUntil) burstUntil = now + BURST_WINDOW_MS
      forcePull = true
      forceCloud = true
      void run()
    },

    poll() {
      // пока обмен идёт, не подталкиваем: закончив, он сам решит, что пора
      if (inFlight === null) void run()
    },

    async idle() {
      while (pending.size > 0) await Promise.all([...pending])
    },

    health() {
      return { lastServerOkAt: okAtOrNull(lastPostOkAt, lastPullOkAt), lastCloudOkAt, failingSince, failure }
    },

    acknowledged(eventAt) {
      // стартовый синк только что отдал этот сейв серверу: и событие
      // подтверждено, и heartbeat не нужен до обычного интервала
      ackedEventAt = eventAt
      lastPostOkAt = deps.now()
      lastPullOkAt = deps.now()
    },
  }
}

/** Общий момент последнего успеха: null — успеха в этой сессии не было. */
function okAtOrNull(...moments: number[]): number | null {
  const latest = Math.max(...moments)
  return Number.isFinite(latest) ? latest : null
}
