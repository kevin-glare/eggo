/**
 * Интеграция с Telegram WebApp: хаптика, хром под цвет ночи,
 * синхронизация сейва с нашим API (Cloudflare Worker).
 * Вне Telegram всё превращается в безопасный no-op.
 */

import { track } from './metrika'

/** Минимальная типизация нужной части официального SDK. */
interface TgWebApp {
  ready: () => void
  expand: () => void
  /** вне Telegram SDK отдаёт platform 'unknown' — по этому и отличаем */
  platform: string
  /** подписанные данные пользователя — на них построен вход в API */
  initData: string
  /** разобранные данные запуска; нужны язык пользователя и его id (ссылка-приглашение) */
  initDataUnsafe?: { user?: { id?: number; language_code?: string } }
  setHeaderColor?: (color: string) => void
  setBackgroundColor?: (color: string) => void
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void
  }
  /** облако Telegram: аварийная копия сейва (живёт мимо Cloudflare и чистки localStorage) */
  CloudStorage?: {
    getItem: (key: string, cb?: (err: unknown, value: string | null) => void) => void
    setItem: (key: string, value: string, cb?: (err: unknown, ok: boolean) => void) => void
  }
  /** открыть ссылку t.me/… штатным клиентом Telegram (шер, канал, чат автора) */
  openTelegramLink?: (url: string) => void
  /** системная кнопка «Назад» в шапке Telegram: показываем в меню */
  BackButton?: {
    show: () => void
    hide: () => void
    onClick: (cb: () => void) => void
    offClick: (cb: () => void) => void
  }
  /** Bot API 7.7+: вертикальный свайп не сворачивает мини-апп — игры водят пальцем по экрану */
  disableVerticalSwipes?: () => void
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp }
  }
}

/** Цвет хрома Telegram совпадает с фоном приложения — бесшовный переход. */
const APP_BG = '#221736'

export const SAVE_KEY = 'tamagotchi.save.v1'

/** Отметка в localStorage: старое облако Telegram уже переехало на сервер. */
const MIGRATED_FLAG = 'tamagotchi.migrated.v1'

/** Адрес API-воркера; для продакшена задаётся VITE_API_URL при сборке. */
const envApiUrl: unknown = import.meta.env.VITE_API_URL
const API_URL = typeof envApiUrl === 'string' && envApiUrl !== '' ? envApiUrl : 'http://localhost:8787'

/** Ссылка на бота (t.me/…): шер и заглушка гейта; задаётся VITE_BOT_URL при сборке. */
const envBotUrl: unknown = import.meta.env.VITE_BOT_URL
export const BOT_URL: string | null = typeof envBotUrl === 'string' && envBotUrl !== '' ? envBotUrl : null

/** Сколько ждём ответа API, прежде чем жить дальше по локальному сейву. */
const SYNC_TIMEOUT_MS = 10_000

/** POST с телом часто теряется по пути (мобильные сети) — повторяем попытки. */
const SYNC_RETRIES = 3
/** Пауза перед ретраем растёт с номером попытки: душащая сеть отпускает не сразу. */
const SYNC_RETRY_DELAYS_MS = [1_500, 3_000, 6_000] as const

/**
 * Протухший initData: воркер отбраковывает подпись старше суток (401), а
 * Telegram-вебвью может неделями жить в фоне без перезагрузки — синк молча
 * умирает, устройство уходит в невидимый локальный режим. Считаем подряд
 * идущие 401 и перезагружаем страницу: при загрузке Telegram выдаёт свежий
 * initData. Guard'ы против цикла: не чаще раза в четверть часа и не больше
 * двух раз за сессию вебвью; не помогло — живём локально с тостом «нет связи».
 */
const AUTH_RELOAD_AFTER_STREAK = 8 // обмен планировщика даёт два 401 (POST и GET): серия — четыре обмена
const AUTH_RELOAD_COOLDOWN_MS = 15 * 60_000
const AUTH_RELOAD_STATE_KEY = 'eggo.authReload.v1'
const AUTH_RELOAD_NOTE_KEY = 'eggo.authReloadNote.v1'

let authFailStreak = 0

/** Любой внятный ответ сервера сбрасывает серию; 401 копит и, дождавшись порога, перезагружает. */
function noteAuthResult(ok: boolean, status: number): void {
  if (ok) {
    authFailStreak = 0
    return
  }
  if (status !== 401) return
  authFailStreak += 1
  if (authFailStreak >= AUTH_RELOAD_AFTER_STREAK) reloadForFreshAuth()
}

function reloadForFreshAuth(): void {
  try {
    const raw = window.sessionStorage.getItem(AUTH_RELOAD_STATE_KEY)
    const state = raw !== null ? (JSON.parse(raw) as { count: number; at: number }) : { count: 0, at: 0 }
    const now = Date.now()
    if (state.count >= 2 || now - state.at < AUTH_RELOAD_COOLDOWN_MS) return
    window.sessionStorage.setItem(AUTH_RELOAD_STATE_KEY, JSON.stringify({ count: state.count + 1, at: now }))
    window.sessionStorage.setItem(AUTH_RELOAD_NOTE_KEY, '1')
    track('sync-auth-reload')
    window.location.reload()
  } catch {
    // sessionStorage недоступен — живём как жили, без перезагрузки
  }
}

/** Перезагрузка ради свежего initData была: игроку положено объяснение. */
export function consumeAuthReloadNote(): boolean {
  try {
    if (window.sessionStorage.getItem(AUTH_RELOAD_NOTE_KEY) !== '1') return false
    window.sessionStorage.removeItem(AUTH_RELOAD_NOTE_KEY)
    return true
  } catch {
    return false
  }
}

/** Сколько ждём старое облако Telegram: замолчавший колбэк не должен вешать загрузку. */
const CLOUD_STORAGE_TIMEOUT_MS = 5_000

export function tg(): TgWebApp | null {
  const app = window.Telegram?.WebApp
  if (!app || app.platform === 'unknown') return null
  return app
}

/** Ссылка «позови друга»: t.me/<бот>?startapp=ref_<мой id>. null — вне Telegram или нет ссылки на бота. */
export function referralLink(): string | null {
  if (BOT_URL === null) return null
  const id = tg()?.initDataUnsafe?.user?.id
  return typeof id === 'number' ? `${BOT_URL}?startapp=ref_${id}` : null
}

/**
 * Открыто как мини-апп: подписанные данные запуска на месте.
 * Платформу намеренно не проверяем: часть клиентов (старые десктопы,
 * сторонние сборки) отдаёт platform 'unknown', но initData им приходит.
 */
export function hasTelegramSession(): boolean {
  const data = window.Telegram?.WebApp?.initData
  return typeof data === 'string' && data !== ''
}

/**
 * Доступен ли канал синка с сервером — ровно предикат serverSync/serverPull:
 * tg() отдаёт null на platform 'unknown' (старые десктопы, сторонние сборки),
 * так что initData у них есть, а транспорт — нет. «Приговор об уходе» и
 * транспорт должны иметь одно мнение о том, что «сервера нет вовсе».
 */
export function canSyncToServer(): boolean {
  return tg()?.initData != null
}

/** Вызвать один раз на старте. */
export function initTelegram(): void {
  const app = tg()
  if (!app) return
  app.ready()
  app.expand()
  app.setHeaderColor?.(APP_BG)
  app.setBackgroundColor?.(APP_BG)
  // свайп вниз не должен сворачивать мини-апп: змейка и кормление водят пальцем вниз
  app.disableVerticalSwipes?.()
}

export function hapticTap(): void {
  tg()?.HapticFeedback?.impactOccurred('light')
}

export function hapticSuccess(): void {
  tg()?.HapticFeedback?.notificationOccurred('success')
}

export function hapticWarning(): void {
  tg()?.HapticFeedback?.notificationOccurred('warning')
}

function loadLocalRaw(): string | null {
  try {
    return localStorage.getItem(SAVE_KEY)
  } catch {
    return null
  }
}

function saveLocalRaw(raw: string): void {
  try {
    localStorage.setItem(SAVE_KEY, raw)
  } catch {
    // приватный режим браузера — сейв просто останется только в памяти сессии
  }
}

/**
 * Разовая миграция: последний раз читаем сейв из облака Telegram
 * (теперь главное облако — наш сервер). null — мигрировать нечего или уже.
 */
async function legacyCloudLoadRaw(): Promise<string | null> {
  try {
    if (localStorage.getItem(MIGRATED_FLAG) !== null) return null
  } catch {
    return null
  }
  // ответ «окончательный», только если колбэк пришёл: при таймауте миграцию
  // не отмечаем — вдруг облако просто медленное, попробуем в следующий запуск
  let definitive = false
  const raw = await new Promise<string | null>((resolve) => {
    const cs = tg()?.CloudStorage
    if (!cs) {
      definitive = true
      resolve(null)
      return
    }
    const timer = setTimeout(() => resolve(null), CLOUD_STORAGE_TIMEOUT_MS)
    cs.getItem(SAVE_KEY, (err, value) => {
      clearTimeout(timer)
      definitive = true
      resolve(err ? null : value)
    })
  })
  if (!definitive) return raw
  try {
    localStorage.setItem(MIGRATED_FLAG, '1')
  } catch {
    // приватный режим: попробуем ещё в следующий запуск
  }
  return raw
}

/** Ответ сервера: слитый сейв (null — в базе пусто). */
export interface SyncReply {
  save: string | null
  /** таблица игры дня, провезённая с синком; поля нет — старый сервер или данных не было */
  lb?: DayBoard | null
}

/** Ответ POST: сверху счётчик пришедших друзей — по нему выдаются звёзды дружбы; null — сервер не сказал. */
export interface PostReply extends SyncReply {
  invited: number | null
}

/** Таблица игры дня: топ и место игрока — рисуется мгновенно, без отдельного запроса. */
export interface DayBoard {
  game: string
  rows: LeaderboardView['rows']
  you: number | null
}

/**
 * Разбор таблицы из чужих данных (ответ сервера, localStorage-кэш).
 * null — форма не та: считаем, что таблицы нет, а не показываем мусор.
 */
export function parseDayBoard(raw: unknown): DayBoard | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const board = raw as { game?: unknown; rows?: unknown; you?: unknown }
  if (typeof board.game !== 'string' || !Array.isArray(board.rows)) return null
  const rows: LeaderboardView['rows'] = []
  for (const item of board.rows) {
    const r = item as { place?: unknown; name?: unknown; best?: unknown }
    if (typeof r.place === 'number' && typeof r.name === 'string' && typeof r.best === 'number') {
      rows.push({ place: r.place, name: r.name, best: r.best })
    }
  }
  return { game: board.game, rows, you: typeof board.you === 'number' ? board.you : null }
}

/** Последний провал транспорта: 'network' (не доехал или завис) либо 'http-401', 'http-429'… */
let lastFailure: string | null = null

/** Чем кончилась последняя неудачная попытка; null — неудач не было с прошлого успеха. */
export function lastSyncFailure(): string | null {
  return lastFailure
}

/**
 * Запрос с жёстким дедлайном: попытка обязана завершиться, даже если вебвью
 * не отзывается на abort. Повисший fetch иначе навсегда оставляет синк
 * «в полёте» — устройство молча живёт на локальном сейве, пока его не
 * перезагрузят. Таймер — отдельная ветка гонки, фетч его не блокирует.
 */
async function within<T>(ms: number, request: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
  const controller = new AbortController()
  let timer = 0
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(null)
    }, ms)
  })
  // обёртка в промис: синхронный бросок транспорта тоже проигрывает гонку, а не рвёт её
  const work = Promise.resolve().then(() => request(controller.signal))
  try {
    return await Promise.race([work, deadline])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function parseSave(text: string): { save: string | null; invited: unknown; lb: DayBoard | null } | null {
  try {
    const data = JSON.parse(text) as unknown
    // ответ сервера — всегда объект; строка, число или HTML-заглушка с кодом
    // 200 (captive portal) — не сервер, и «услышанным» считать нельзя
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null
    const { save, invited, lb } = data as { save?: unknown; invited?: unknown; lb?: unknown }
    return { save: typeof save === 'string' ? save : null, invited, lb: parseDayBoard(lb) }
  } catch {
    return null
  }
}

function parseReply(text: string): SyncReply | null {
  const parsed = parseSave(text)
  if (parsed === null) return null
  // поле lb появляется в ответе, только если таблица действительно приехала:
  // старый сервер не должен обнулять состояние таблицы на клиенте
  return parsed.lb !== null ? { save: parsed.save, lb: parsed.lb } : { save: parsed.save }
}

function parsePostReply(text: string): PostReply | null {
  const parsed = parseSave(text)
  if (parsed === null) return null
  const { invited } = parsed
  return {
    save: parsed.save,
    invited: typeof invited === 'number' && invited >= 0 ? invited : null,
    ...(parsed.lb !== null ? { lb: parsed.lb } : {}),
  }
}

/**
 * Один запрос к /sync и разбор ответа. null — не в Telegram, не доехал,
 * завис либо сервер ответил не-2xx (причина — в lastSyncFailure).
 */
async function requestSync<T extends SyncReply>(
  path: string,
  init: RequestInit,
  parse: (text: string) => T | null,
): Promise<T | null> {
  if (!tg()?.initData) return null
  const response = await within(SYNC_TIMEOUT_MS, (signal) => fetch(`${API_URL}${path}`, { ...init, signal }))
  if (response === null) {
    lastFailure = 'network'
    return null
  }
  if (!response.ok) {
    lastFailure = `http-${response.status}`
    noteAuthResult(false, response.status)
    return null
  }
  noteAuthResult(true, response.status)
  const text = await within(SYNC_TIMEOUT_MS, () => response.text())
  if (text === null) {
    lastFailure = 'network'
    return null
  }
  const parsed = parse(text)
  // 200 с непонятным телом — обманка сети, а не ответ сервера: попытку
  // считаем проваленной, иначе событие «доехало» без сервера
  if (parsed === null) {
    lastFailure = 'protocol'
    return null
  }
  lastFailure = null
  return parsed
}

/**
 * Одна попытка POST /sync: шлём свой сейв, получаем слитый и счётчик
 * приглашённых. Частотой попыток распоряжается планировщик (syncEngine).
 */
export function postSyncOnce(clientRaw: string | null, keepalive = false): Promise<PostReply | null> {
  return requestSync(
    '/sync',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // tzOffset — таймзона устройства в минутах к востоку от UTC:
      // по ней сервер знает местный час и не будит ночными пушами
      body: JSON.stringify({ initData: tg()?.initData, save: clientRaw, tzOffset: -new Date().getTimezoneOffset() }),
      keepalive,
    },
    parsePostReply,
  )
}

/** Счётчик опросов: метка времени одна на миллисекунду, а попытки идут и чаще. */
let pullSeq = 0

/**
 * Одна попытка GET — опрос чужих изменений: читает слитый сейв из базы,
 * ничего не пишет. Без Content-Type — нет preflight-OPTIONS. no-store и
 * уникальный адрес: initData в сессии не меняется, и любой кэш по пути
 * (браузерный, проки оператора) годами отдавал бы устаревший ответ.
 */
export function pullSyncOnce(): Promise<SyncReply | null> {
  const initData = tg()?.initData
  if (!initData) return Promise.resolve(null)
  const nonce = `${Date.now().toString(36)}-${++pullSeq}`
  return requestSync(`/sync?initData=${encodeURIComponent(initData)}&_=${nonce}`, { cache: 'no-store' }, parseReply)
}

/**
 * Пауза перед ретраем: база растёт с номером попытки (1.5с → 3с → 6с),
 * поверх — джиттер ±30%, чтобы ретраи разных устройств не ходили стаей.
 */
function retryDelayMs(attempt: number): number {
  const index = Math.max(0, Math.min(attempt - 1, SYNC_RETRY_DELAYS_MS.length - 1))
  const base = SYNC_RETRY_DELAYS_MS[index] ?? SYNC_RETRY_DELAYS_MS[0]
  return Math.round(base * (0.7 + Math.random() * 0.6))
}

/**
 * Стартовый синк с ретраями: мобильные сети нередко теряют POST с телом,
 * повторные попытки через растущую паузу часто доезжают. Успех со 2+ попытки
 * и полный провал считаем в Метрике — видно, скольким сетям не везёт.
 * keepalive (финальное сохранение при уходе со страницы) не повторяется —
 * страница умирает. Дальше частоту попыток ведёт планировщик (syncEngine).
 */
async function serverSyncRaw(clientRaw: string | null, keepalive = false): Promise<PostReply | null> {
  if (!tg()?.initData) return null
  const attempts = keepalive ? 1 : 1 + SYNC_RETRIES
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, retryDelayMs(attempt)))
    const result = await postSyncOnce(clientRaw, keepalive)
    if (result !== null) {
      if (attempt > 0) track('sync-recovered')
      return result
    }
  }
  track('sync-fail')
  return null
}

/**
 * Одна запись в CloudStorage с таймаутом: замолчавший колбэк не вешает сохранение.
 * false — вне Telegram, нет API или сеть подвела.
 */
function cloudSetItem(key: string, value: string): Promise<boolean> {
  return new Promise((resolve) => {
    const cs = tg()?.CloudStorage
    if (!cs?.setItem) {
      resolve(false)
      return
    }
    const timer = setTimeout(() => resolve(false), CLOUD_STORAGE_TIMEOUT_MS)
    cs.setItem(key, value, (err) => {
      clearTimeout(timer)
      resolve(!err)
    })
  })
}

/** Одно чтение из CloudStorage с таймаутом; null — нет API, ошибка или тишина. */
function cloudGetItem(key: string): Promise<string | null> {
  return new Promise((resolve) => {
    const cs = tg()?.CloudStorage
    if (!cs) {
      resolve(null)
      return
    }
    const timer = setTimeout(() => resolve(null), CLOUD_STORAGE_TIMEOUT_MS)
    cs.getItem(key, (err, value) => {
      clearTimeout(timer)
      resolve(err ? null : value)
    })
  })
}

/** Лимит значения CloudStorage — 4096 символов: чанк с запасом. */
const BACKUP_CHUNK_CHARS = 3600
/** Ключи бэкапа: счётчик чанков и сами чанки (точки в ключах CloudStorage запрещены). */
const BACKUP_COUNT_KEY = 'eggo_bk_n'
const BACKUP_MAX_CHUNKS = 8
const backupChunkKey = (i: number): string => `eggo_bk_${i}`

/**
 * Аварийная копия сейва в облаке Telegram: localStorage в мини-аппе вычищается
 * между сессиями, а сервер может не получить последний POST (душащая сеть).
 * Облако ходит через Telegram, мимо Cloudflare, и переживает чистку хранилища.
 * Чанки ≤ BACKUP_CHUNK_CHARS, счётчик {n, len} пишется последним и служит
 * маркером целостности: оборванная или перемешанная с предыдущей запись
 * (уменьшившийся сейв, смерть страницы посреди цикла) отбракуется по длине.
 */
export async function cloudBackupSave(raw: string): Promise<void> {
  const chunks: string[] = []
  for (let i = 0; i < raw.length; i += BACKUP_CHUNK_CHARS) chunks.push(raw.slice(i, i + BACKUP_CHUNK_CHARS))
  if (chunks.length > BACKUP_MAX_CHUNKS) return
  for (const [i, chunk] of chunks.entries()) {
    if (!(await cloudSetItem(backupChunkKey(i), chunk))) return
  }
  await cloudSetItem(BACKUP_COUNT_KEY, JSON.stringify({ n: chunks.length, len: raw.length }))
}

/** Аварийная копия из облака Telegram; частичный, перемешанный или кривой набор — null. */
export async function cloudBackupLoad(): Promise<string | null> {
  let count = 0
  let len = -1
  try {
    const meta = JSON.parse((await cloudGetItem(BACKUP_COUNT_KEY)) ?? '') as { n?: unknown; len?: unknown }
    if (typeof meta.n === 'number' && Number.isInteger(meta.n)) count = meta.n
    if (typeof meta.len === 'number' && Number.isInteger(meta.len)) len = meta.len
  } catch {
    return null
  }
  if (count < 1 || count > BACKUP_MAX_CHUNKS || len < 0) return null
  const parts = await Promise.all(Array.from({ length: count }, (_, i) => cloudGetItem(backupChunkKey(i))))
  if (parts.some((part) => part === null)) return null
  const joined = parts.join('')
  return joined.length === len ? joined : null
}

/** Публичное API хранилища для usePet. */
export const petStore = {
  loadLocal: loadLocalRaw,
  saveLocal: saveLocalRaw,
  legacyCloudLoad: legacyCloudLoadRaw,
  cloudBackupSave,
  cloudBackupLoad,
  serverSync: serverSyncRaw,
  serverPull: pullSyncOnce,
} as const

/** Состояние пушей: 'on' | 'off'; null — не в Telegram или сеть подвела. */
export async function fetchNotifyState(): Promise<'on' | 'off' | null> {
  const initData = tg()?.initData
  if (!initData) return null
  try {
    const response = await fetch(`${API_URL}/notify?initData=${encodeURIComponent(initData)}`)
    if (!response.ok) return null
    const data = JSON.parse(await response.text()) as { enabled?: unknown }
    return data.enabled === true ? 'on' : 'off'
  } catch {
    return null
  }
}

/** Топ-таблица мини-игры: имена из Telegram и место звонящего. */
export interface LeaderboardView {
  rows: { place: number; name: string; best: number }[]
  /** место игрока в этой игре; null — своего рекорда ещё нет */
  you: number | null
}

/**
 * Результат запроса топа: таблица; 'empty' — в игре ещё нет рекордов;
 * 'offline' — сеть подвела или ответ не разобрался; null — не в Telegram.
 */
export type LeaderboardResult = LeaderboardView | 'empty' | 'offline' | null

/** Лидерборд одной игры. */
export async function fetchLeaderboard(game: string): Promise<LeaderboardResult> {
  const initData = tg()?.initData
  if (!initData) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS)
  try {
    const response = await fetch(
      `${API_URL}/leaderboard?initData=${encodeURIComponent(initData)}&game=${encodeURIComponent(game)}`,
      { signal: controller.signal },
    )
    if (!response.ok) return 'offline'
    const data = JSON.parse(await response.text()) as { rows?: unknown; you?: unknown }
    if (!Array.isArray(data.rows)) return 'offline'
    const rows: LeaderboardView['rows'] = []
    for (const r of data.rows) {
      const row = r as { place?: unknown; name?: unknown; best?: unknown }
      if (typeof row.place === 'number' && typeof row.name === 'string' && typeof row.best === 'number') {
        rows.push({ place: row.place, name: row.name, best: row.best })
      }
    }
    if (rows.length === 0) return 'empty'
    return { rows, you: typeof data.you === 'number' ? data.you : null }
  } catch {
    return 'offline'
  } finally {
    clearTimeout(timer)
  }
}

/** Включить/выключить пуши. 'blocked' — юзер не стартовал бота или заблокировал его. */
export async function setNotifyEnabled(enabled: boolean): Promise<'ok' | 'blocked' | 'error'> {
  const initData = tg()?.initData
  if (!initData) return 'error'
  try {
    const response = await fetch(`${API_URL}/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData, enabled }),
    })
    if (!response.ok) return 'error'
    const data = JSON.parse(await response.text()) as { ok?: unknown; error?: unknown }
    if (data.ok === true) return 'ok'
    return data.error === 'blocked' ? 'blocked' : 'error'
  } catch {
    return 'error'
  }
}
