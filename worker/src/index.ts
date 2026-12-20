import { validateInitData } from './auth'
import { runPushCron } from './pushes'
import {
  archiveDepartedPet,
  countInvited,
  ensureUser,
  fetchLbCache,
  fetchScoreRank,
  fetchUser,
  markNotificationSent,
  refreshLbCache,
  setBotBlocked,
  setPushEnabled,
  upsertScores,
  upsertSyncUser,
  FALLBACK_UTC_OFFSET_MIN,
  type D1Database,
} from './repo'
import { resolveSync } from './sync'
import { sendBotMessage } from './telegram-api'
import { MINIGAME_IDS } from '../../src/game/minigames'
import { dayGame } from '../../src/game/dailyChallenge'
import { dayKeyAt } from '../../src/game/quests'

/** Сколько строк лидерборда отдавать: топ-таблица целиком на экран пикера. */
const LEADERBOARD_TOP = 20

export interface Env {
  DB: D1Database
  BOT_TOKEN: string
  ALLOWED_ORIGIN: string
}

interface SyncBody {
  initData?: unknown
  save?: unknown
  tzOffset?: unknown
}

interface NotifyBody {
  initData?: unknown
  enabled?: unknown
}

/** Структурные типы контекста крона (без @cloudflare/workers-types). */
interface ScheduledController {
  scheduledTime: number
  cron: string
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}

function json(data: unknown, status: number, cors: Record<string, string>): Response {
  // ответы /sync нельзя кэшировать: клиент опрашивает один и тот же адрес,
  // и кэш по пути (проки операторов) иначе годами отдаёт устаревший сейв
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors },
  })
}

/**
 * Топ-таблица одной игры и место звонящего: единый источник для /leaderboard
 * и для провоза таблицы игры дня в ответах /sync (отдельный запрос таблицы
 * не доезжает в части мобильных сетей, а /sync доезжает). Живой кэш стоит
 * одну строку базы; нет — пересчитали и запомнили.
 */
async function boardFor(db: D1Database, nowMs: number, game: string, telegramId: number) {
  const cached = await fetchLbCache(db, game)
  const entries = cached ?? (await refreshLbCache(db, game, nowMs))
  const mine = entries.findIndex((e) => e.telegram_id === telegramId)
  const you = mine !== -1 ? mine + 1 : await fetchScoreRank(db, game, telegramId)
  return {
    game,
    rows: entries.slice(0, LEADERBOARD_TOP).map((r, i) => ({ place: i + 1, name: r.name ?? '', best: r.best })),
    you: typeof you === 'number' ? you : null,
  }
}

function readBody(body: SyncBody): { initData: string; save: string | null; tzOffset: number | null } | null {
  if (typeof body.initData !== 'string' || body.initData === '') return null
  if (body.save !== null && typeof body.save !== 'string') return null
  // таймзона игрока: минуты к востоку от UTC (UTC−12…+14); без поля оставляем прежнюю
  if (body.tzOffset !== undefined && typeof body.tzOffset !== 'number') return null
  if (typeof body.tzOffset === 'number' && (!Number.isSafeInteger(body.tzOffset) || body.tzOffset < -720 || body.tzOffset > 840)) return null
  return { initData: body.initData, save: body.save ?? null, tzOffset: body.tzOffset ?? null }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // фронт живёт на GitHub Pages, API — на своём домене, поэтому нужен CORS
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      // кэш preflight: без него мобильные клиенты шлют OPTIONS перед каждым синком
      'Access-Control-Max-Age': '86400',
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

    const url = new URL(request.url)
    if (url.pathname === '/sync' && request.method === 'GET') {
      // запасной pull: часть мобильных сетей теряет POST с телом, а простой GET доезжает.
      // Сейв не меняем; с собой едет таблица игры дня — при промахе кэша её снимок
      // пересчитается (одна запись в lb_cache), сами рекорды и сейвы не трогаются
      const initData = url.searchParams.get('initData')
      if (!initData) return json({ error: 'bad request' }, 400, cors)
      const auth = await validateInitData(initData, env.BOT_TOKEN, Math.floor(Date.now() / 1000))
      if (!auth) return json({ error: 'unauthorized' }, 401, cors)
      const nowMs = Date.now()
      const row = await fetchUser(env.DB, auth.user.id)
      const lb = await boardFor(
        env.DB,
        nowMs,
        dayGame(dayKeyAt(nowMs, row?.utc_offset ?? FALLBACK_UTC_OFFSET_MIN)),
        auth.user.id,
      )
      return json({ save: row?.save_json ?? null, lb }, 200, cors)
    }

    if (url.pathname === '/sync' && request.method === 'POST') {
      let parsed: SyncBody
      try {
        parsed = (await request.json()) as SyncBody
      } catch {
        return json({ error: 'bad request' }, 400, cors)
      }
      const body = readBody(parsed)
      if (!body) return json({ error: 'bad request' }, 400, cors)

      const auth = await validateInitData(body.initData, env.BOT_TOKEN, Math.floor(Date.now() / 1000))
      if (!auth) return json({ error: 'unauthorized' }, 401, cors)

      const nowMs = Date.now()
      const row = await fetchUser(env.DB, auth.user.id)
      const decision = resolveSync(body.save, row?.save_json ?? null)
      // питомца в базе сменил другой — снимок прежнего в архив departed_pets,
      // пока старый сейв ещё не перезаписан апсертом ниже
      if (decision.replacedPet !== null && row?.save_json != null) {
        await archiveDepartedPet(env.DB, {
          telegramId: auth.user.id,
          petCreatedAt: decision.replacedPet.createdAt,
          saveJson: row.save_json,
          archivedAt: nowMs,
        })
      }
      // рефералка: подписанный Telegram start_param «ref_<id>» — кто пригласил.
      // Сам себя приглашать бессмысленно; заполнение — раз и навсегда (repo)
      const refMatch = /^ref_(\d+)$/.exec(auth.startParam ?? '')
      const referrerTgId = refMatch !== null && Number(refMatch[1]!) !== auth.user.id ? Number(refMatch[1]) : null
      await upsertSyncUser(env.DB, {
        telegramId: auth.user.id,
        username: auth.user.username,
        firstName: auth.user.first_name,
        // сервер хранит слитый сейв — его же вернёт следующему синку
        saveJson: decision.raw,
        stage: decision.stage,
        utcOffsetMin: body.tzOffset ?? row?.utc_offset ?? FALLBACK_UTC_OFFSET_MIN,
        lastSeenAt: nowMs,
        referrerTgId,
      })
      // счётчик приглашённых клиенту: по нему выдаются звёзды дружбы
      const invited = await countInvited(env.DB, auth.user.id)
      // рекорды слитого сейва едут в лидерборд: по максимуму, идемпотентно.
      // Таблицу строим ПОСЛЕ апсерта — только что побитый рекорд виден сразу
      await upsertScores(env.DB, auth.user.id, decision.minigameBest, nowMs)
      const lb = await boardFor(
        env.DB,
        nowMs,
        dayGame(dayKeyAt(nowMs, body.tzOffset ?? row?.utc_offset ?? FALLBACK_UTC_OFFSET_MIN)),
        auth.user.id,
      )
      return json({ save: decision.raw, invited, lb }, 200, cors)
    }

    if (url.pathname === '/leaderboard' && request.method === 'GET') {
      // топ-таблица одной мини-игры и место звонящего; только чтение
      const initData = url.searchParams.get('initData')
      const game = url.searchParams.get('game')
      if (!initData || !game || !MINIGAME_IDS.includes(game as (typeof MINIGAME_IDS)[number])) {
        return json({ error: 'bad request' }, 400, cors)
      }
      const auth = await validateInitData(initData, env.BOT_TOKEN, Math.floor(Date.now() / 1000))
      if (!auth) return json({ error: 'unauthorized' }, 401, cors)
      const board = await boardFor(env.DB, Date.now(), game, auth.user.id)
      return json({ rows: board.rows, you: board.you }, 200, cors)
    }

    if (url.pathname === '/notify') {
      if (request.method === 'GET') {
        const initData = url.searchParams.get('initData')
        if (!initData) return json({ error: 'bad request' }, 400, cors)
        const auth = await validateInitData(initData, env.BOT_TOKEN, Math.floor(Date.now() / 1000))
        if (!auth) return json({ error: 'unauthorized' }, 401, cors)
        const row = await fetchUser(env.DB, auth.user.id)
        return json({ enabled: row?.push_enabled === 1 }, 200, cors)
      }

      if (request.method === 'POST') {
        let parsed: NotifyBody
        try {
          parsed = (await request.json()) as NotifyBody
        } catch {
          return json({ error: 'bad request' }, 400, cors)
        }
        if (typeof parsed.initData !== 'string' || parsed.initData === '' || typeof parsed.enabled !== 'boolean') {
          return json({ error: 'bad request' }, 400, cors)
        }
        const auth = await validateInitData(parsed.initData, env.BOT_TOKEN, Math.floor(Date.now() / 1000))
        if (!auth) return json({ error: 'unauthorized' }, 401, cors)

        const nowMs = Date.now()
        await ensureUser(env.DB, { telegramId: auth.user.id, username: auth.user.username, firstName: auth.user.first_name }, nowMs)

        if (parsed.enabled) {
          // тестовое сообщение гарантирует, что юзер стартовал бота
          const test = await sendBotMessage(
            env.BOT_TOKEN,
            auth.user.id,
            '🔔 Уведомления включены: напишу, если питомец в беде, вырастет или заскучает, и вечером напомню про награду дня.',
          )
          if (test === 'blocked') {
            await setPushEnabled(env.DB, auth.user.id, false, nowMs)
            await setBotBlocked(env.DB, auth.user.id, nowMs)
            return json({ ok: false, error: 'blocked' }, 200, cors)
          }
          // текущую стадию не поздравляем задним числом
          const row = await fetchUser(env.DB, auth.user.id)
          if (row?.stage && row.stage !== 'egg') {
            await markNotificationSent(env.DB, auth.user.id, `grown:${row.stage}`, nowMs)
          }
          await setPushEnabled(env.DB, auth.user.id, true, nowMs)
          return json({ ok: true }, 200, cors)
        }

        await setPushEnabled(env.DB, auth.user.id, false, nowMs)
        return json({ ok: true }, 200, cors)
      }
    }

    return json({ error: 'not found' }, 404, cors)
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runPushCron(env.DB, env.BOT_TOKEN))
  },
}
