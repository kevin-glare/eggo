import { useCallback, useEffect, useRef, useState } from 'react'
import { rollAppearance } from '../game/appearance'
import {
  feed,
  namePet,
  pet as petAction,
  play,
  startSleep,
  wake,
  wash,
  renamePet as renamePetAction,
  type ActionResult,
} from '../game/actions'
import type { GameConfig } from '../game/config'
import { DAY } from '../game/config'
import { createPet, tick } from '../game/engine'
import { dayGame } from '../game/dailyChallenge'
import { evaluateAchievements } from '../game/achievements'
import { activateItem, buyItem, type BuyReason } from '../game/economy'
import { buyService as buyServiceAction, useVitamin as useVitaminAction, type ServiceId, type VitaminReason } from '../game/services'
import { addXp, friendshipLevel } from '../game/friendship'
import { applyTraitHappiness, characterLevels, countTrait, traitHappinessBonus, TRAIT_IDS } from '../game/character'
import { claimReward, dayKey, ensureDaily, recordQuest, type QuestId } from '../game/quests'
import { convertStreakStars, friendshipDay, missYou, touchStreak } from '../game/streak'
import { catchUp, deserialize, mergeRemoteSave, serialize, settleStartSync } from '../game/storage'
import type { PetState, SceneEventKind } from '../game/types'
import type { MinigameId, MinigameOutcome } from '../game/minigames/types'
import { applyMinigameOutcome } from '../game/minigames/reward'
import { feedCatch } from '../game/actions'
import { updateRequest } from '../game/requests'
import { claimEvent, maybeSpawnEvent } from '../game/events'
import { applyReferralReward } from '../game/referrals'
import { useStrings } from './i18n'
import {
  isEventHintDone,
  isHintDone,
  isLeaveWarnHintDone,
  markEventHintDone,
  markHintDone,
  markLeaveWarnHintDone,
  markRequestHintDone,
} from './hints'
import { hapticSuccess, hapticWarning, canSyncToServer, consumeAuthReloadNote, initTelegram, lastSyncFailure, petStore, postSyncOnce, pullSyncOnce, parseDayBoard, type DayBoard } from '../telegram'
import { createSyncEngine, type SyncEvent } from '../syncEngine'
import { track } from '../metrika'

/** Как часто планировщик синка сверяется с часами: сам решает, что пора. */
const SYNC_TICK_MS = 1_000

/**
 * В dev-режиме (время ×60, длинные паузы во время отладки) питомец не уходит:
 * правило недели — механика для игроков, а не для дев-сессий.
 */
const ALLOW_RUNAWAY = !import.meta.env.DEV

/**
 * Страховка от вечной загрузки: у некоторых вебвью фетч может зависнуть
 * навсегда и не отозваться на abort. Худший честный путь стартового синка —
 * 5с легаси-облако + 5с счётчик бэкапа + 5с чанки параллельно + 10с фетч = 25с,
 * поэтому сторож срабатывает позже — на 30-й секунде.
 */
const SYNC_WATCHDOG_MS = 30_000

function initialPet(): PetState | null {
  // локальный сейв; если его нет — null: новое яйцо не создаём, пока
  // стартовый синк не выяснит, есть ли питомец у пользователя на сервере
  const raw = petStore.loadLocal()
  if (raw === null) return null
  return deserialize(raw, rollAppearance(Math.random))
}

/** Кэш последней таблицы игры дня: холодный старт рисует её до первого синка. */
const DAY_LB_KEY = 'eggo.dayLb.v1'

function loadDayLb(): DayBoard | null {
  try {
    const raw = window.localStorage.getItem(DAY_LB_KEY)
    if (raw === null) return null
    return parseDayBoard(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

function saveDayLb(board: DayBoard | null): void {
  try {
    if (board === null) window.localStorage.removeItem(DAY_LB_KEY)
    else window.localStorage.setItem(DAY_LB_KEY, JSON.stringify(board))
  } catch {
    // приватный режим — переживём без кэша таблицы
  }
}

/**
 * Жизненный цикл питомца в React: сейв (локально + сервер),
 * тик раз в секунду, действия с обратной связью и хаптикой.
 */
export function usePet(config: GameConfig) {
  const str = useStrings()
  const [pet, setPet] = useState<PetState | null>(() => initialPet())
  const [notice, setNotice] = useState<string | null>(null)
  /** счётчик праздников (конфетти в канвасе): награда дня, порог серии, «скучал» */
  const [celebrate, setCelebrate] = useState(0)
  /** сколько друзей пришло по ссылке — с сервера при каждом синке (звёзды дружбы) */
  const [invited, setInvited] = useState<number | null>(null)
  /** таблица игры дня: едет с каждым синком + кэш прошлого синка в localStorage */
  const [dayLb, setDayLb] = useState<DayBoard | null>(() => loadDayLb())
  const petRef = useRef(pet)
  petRef.current = pet
  const prevStageRef = useRef<PetState['stage'] | null>(pet?.stage ?? null)
  /** действие игрока сменило состояние — сейв уедет на сервер сразу */
  const forceSyncRef = useRef(false)
  /**
   * Сверились с сервером (или сервера нет вовсе) — можно решать уход.
   * Визит — понятие пользователя, а не девайса: пока сервер не подтвердил
   * «по всем копиям питомца неделя тишины», локальная разлука не приговор.
   */
  const serverConsultedRef = useRef(false)
  /** стартовый синк закончился (любым исходом) — сторожу больше нечего делать */
  const startSyncSettledRef = useRef(false)
  /** когда уход в фон последний раз отправлял сейв (pagehide не дублирует POST) */
  const lastFlushAtRef = useRef(0)
  /** события планировщика — тосты и счётчик друзей; тексты зависят от языка, поэтому через ref */
  const onSyncEventRef = useRef<(event: SyncEvent) => void>(() => {})
  onSyncEventRef.current = (event) => {
    switch (event.type) {
      case 'contact':
        // сервер ответил — с этого момента уход можно решать и в тиках
        serverConsultedRef.current = true
        break
      case 'invited':
        setInvited(event.count)
        break
      case 'dayLb':
        setDayLb(event.board)
        saveDayLb(event.board)
        break
      case 'offline':
        setNotice(str.syncOffline)
        track('sync-offline-notice')
        break
      case 'online':
        setNotice(str.syncOnline)
        break
    }
  }
  /** планировщик синка: когда нести свой сейв, когда спрашивать чужие изменения */
  const [sync] = useState(() =>
    createSyncEngine({
      transport: {
        post: postSyncOnce,
        pull: pullSyncOnce,
        lastError: lastSyncFailure,
        // резервный канал: облако Telegram живёт мимо Cloudflare — аварийная
        // копия при вычищенном localStorage и обмен, когда сервер недоступен
        cloudLoad: petStore.cloudBackupLoad,
        cloudSave: petStore.cloudBackupSave,
      },
      config,
      now: () => Date.now(),
      setState: setPet,
      serverAvailable: canSyncToServer,
      ready: () => startSyncSettledRef.current,
      allowRunaway: () => serverConsultedRef.current && ALLOW_RUNAWAY,
      onEvent: (event) => onSyncEventRef.current(event),
    }),
  )

  // старт: Telegram-инициализация, разовая миграция старого облака Telegram
  // и сервер-синк. Слияние честное — по полям, через mergeRemoteSave.
  // Своего питомца нет или он ещё без имени — серверу ничего не предлагаем:
  // новый девайс сначала узнаёт, есть ли питомец в базе, а не плодит яйцо
  useEffect(() => {
    initTelegram()
    // авторелоад ради свежего initData уже случился — объясняем игроку перезапуск
    if (consumeAuthReloadNote()) setNotice(str.syncReloaded)
    let cancelled = false
    void (async () => {
      const local = petRef.current
      const fallbackAppearance = local?.appearance ?? rollAppearance(Math.random)
      let best = local
      // подстраховка: непредвиденный бросок не должен оставлять экран загрузки навсегда
      try {
        const legacyRaw = await petStore.legacyCloudLoad()
        if (legacyRaw !== null) best = mergeRemoteSave(legacyRaw, best, fallbackAppearance, config) ?? best
        // аварийная копия из облака Telegram: вычищенный localStorage на этом
        // девайсе и сон, уложенный на другом, приезжают ещё до сервера
        const backupRaw = await petStore.cloudBackupLoad()
        if (backupRaw !== null) {
          // бэкап новее локали — прогресс выжил после вычистки хранилища
          // (или приехал с другого девайса); яйцо-бэкап настоящего питомца не «спасает»
          const backup = deserialize(backupRaw, fallbackAppearance)
          if (backup?.name != null && (best === null || backup.lastEventAt > best.lastEventAt)) track('backup-rescued')
          best = mergeRemoteSave(backupRaw, best, fallbackAppearance, config) ?? best
        }
        const payload = best?.name != null ? serialize(best) : null
        const posted = await petStore.serverSync(payload)
        // POST потерялся по пути — тянем состояние GET-ом: часть мобильных
        // сетей режет POST с телом, а pull без тела доезжает
        const response = posted ?? (await petStore.serverPull())
        // сервер ответил (или канала нет вовсе — дев, заглушка): после слияния
        // можно решать уход. Сеть упала — решение откладывается до следующего синка
        serverConsultedRef.current = response !== null || !canSyncToServer()
        let serverStamp = 0
        if (response !== null) {
          setInvited('invited' in response && typeof response.invited === 'number' ? response.invited : null)
          // таблица из стартового синка: до неё пикер ещё не открывался, но кэш
          // должен быть готов к первому открытию — «отображаться сразу»
          if (response.lb !== undefined && response.lb !== null) {
            setDayLb(response.lb)
            saveDayLb(response.lb)
          }
          serverStamp =
            response.save !== null ? (deserialize(response.save, fallbackAppearance)?.lastEventAt ?? 0) : 0
          best = mergeRemoteSave(response.save, best, fallbackAppearance, config) ?? best
          // сервер отстал от СОБСТВЕННЫХ событий девайса — где-то по пути погиб
          // POST (sync-fail не успевает: страницу закрыли раньше). Сравнивать
          // «спасённое» с чужого девайса нельзя: часы устройств расходятся
          if (response.save !== null && local?.name != null && local.lastEventAt > serverStamp) {
            track('open-stale-server')
          }
        }
        // локали не было, а питомец на девайсе всё же есть и сервер его свежее
        // не отдаёт (пуст или отстал) — хранилище вычистили с реальной потерей,
        // выжило только то, что привёз бэкап/слияние. Чистое «новое устройство»
        // не попадает: там сервер приносит питомца целиком (штампы совпадают)
        if (local === null && best?.name != null && (best?.lastEventAt ?? 0) > serverStamp) {
          track('open-local-missing')
        }
    } catch {
      // живём на локальном сейве (или новом яйце ниже)
      serverConsultedRef.current = !canSyncToServer()
    }
    startSyncSettledRef.current = true
    // стартовый синк только что отдал серверу этот сейв — планировщику незачем
    // повторять тот же POST сразу после старта (каждый POST пишет в базу)
    if (best !== null && best.name !== null && serverConsultedRef.current) {
      sync.acknowledged(best.lastEventAt)
    }
    // питомца нет нигде — новая игра; чужой сейв досчитываем по времени отсутствия
    const resolved = best ?? createPet(Date.now(), config, rollAppearance(Math.random))
    if (!cancelled) {
      // «скучал»: absence считается до досчёта — lastTickAt ещё старый.
      // Ушедшему конфетти не положены, а при разлуке дольше awayToastAfterMs
      // вместо радости — честное предупреждение: правило недели проговариваем сразу
      const absenceMs = best !== null ? Date.now() - best.lastTickAt : 0
      const goneOrLeaving = best !== null && (best.ranAwayAt !== null || absenceMs >= config.runaway.afterMs)
      if (best !== null && !goneOrLeaving && absenceMs >= config.runaway.awayToastAfterMs) {
        setNotice(str.awayToast(Math.floor(absenceMs / DAY)))
      } else if (best !== null && !goneOrLeaving && missYou(best, config, Date.now())) {
        setNotice(str.missYou(best.name ?? str.petFallbackName))
        setCelebrate((n) => n + 1)
      }
      // пока синк висел, сторож мог дать яйцо — не отбираем его запоздалым
      // ответом: при следующем запуске слияние само разберётся, чей сейв главный
      if (local === null && petRef.current !== null) return
      // синк летел по сети, а игрок успел разбудить-покормить-помыть: снимок
      // на входе устарел — сливаем с живым состоянием, а не подменяем его
      if (resolved !== local) {
        setPet((current) =>
          current === null
            ? current
            : settleStartSync(current, resolved, config, Date.now(), { allowRunaway: serverConsultedRef.current && ALLOW_RUNAWAY }),
        )
      }
    }
  })()
  return () => {
    cancelled = true
  }
}, [config])

// сторож вечной загрузки: локаль пуста, синк завис — начинаем с нового яйца.
// Безымянное яйцо сервер не перебьёт, а настоящий питомец с сервера выиграет
// у него при следующем запуске по правилам слияния
useEffect(() => {
  const timer = window.setTimeout(() => {
    if (startSyncSettledRef.current || petRef.current !== null) return
    const fresh = catchUp(createPet(Date.now(), config, rollAppearance(Math.random)), Date.now(), config)
    setPet(fresh)
  }, SYNC_WATCHDOG_MS)
  return () => window.clearTimeout(timer)
}, [config])

  // при запуске досчитываем всё время, пока приложение было закрыто,
  // разыгрываем задания сегодняшнего дня, просрочиваем просьбу
  // и показываем ждущее событие сцены — всё видно сразу после входа
  useEffect(() => {
    setPet((p) =>
      p === null
        ? p
        : maybeSpawnEvent(
            updateRequest(
              ensureDaily(catchUp(p, Date.now(), config, { allowRunaway: serverConsultedRef.current && ALLOW_RUNAWAY }), config, Date.now()),
              config,
              Date.now(),
            ),
            config,
            Date.now(),
          ),
    )
  }, [config])

  useEffect(() => {
    const id = window.setInterval(
      () =>
        setPet((p) =>
          p === null
            ? p
            : maybeSpawnEvent(
                updateRequest(
                  ensureDaily(catchUp(p, Date.now(), config, { allowRunaway: serverConsultedRef.current && ALLOW_RUNAWAY }), config, Date.now()),
                  config,
                  Date.now(),
                ),
                config,
                Date.now(),
              ),
        ),
      1000,
    )
    return () => window.clearInterval(id)
  }, [config])

  // сохранение: локально сразу, а дальше сейвом распоряжается планировщик —
  // событие игрока уходит на сервер немедленно, опрос и heartbeat по своему
  // ритму. Безымянное яйцо — ещё не питомец: на сервер не льём, иначе второй
  // девайс с новым яйцом перезапишет настоящего питомца из базы
  useEffect(() => {
    if (pet === null) return
    const raw = serialize(pet)
    petStore.saveLocal(raw)
    // безымянное яйцо — ещё не питомец: ни на сервер, ни в облако, иначе яйцо
    // от сторожа или нового девайса перезапишет аварийную копию настоящего питомца
    if (pet.name === null) {
      sync.update(pet)
      return
    }
    const forced = forceSyncRef.current
    forceSyncRef.current = false
    sync.update(pet)
    // событие планировщик отправляет сам — на сервер и в облако Telegram;
    // изменение без штампа (достижение, покупка, награда дня) помечаем явно:
    // оно тоже уходит сейчас. Повтора не будет: изменение, которое уже летит
    // в POST, планировщик не шлёт заново
    if (forced) sync.flush()
  }, [pet, config, sync])

  // регулярный тик планировщика: он сам знает, что пора — залп после возврата,
  // опрос чужих изменений, heartbeat своего сейва
  useEffect(() => {
    const id = window.setInterval(() => sync.poll(), SYNC_TICK_MS)
    return () => window.clearInterval(id)
  }, [sync])

  // возврат в приложение — из фона, игры или меню: свежесть нужна сразу,
  // пока игрок не успел ничего сделать на устаревшем состоянии. Уход в фон —
  // наоборот, оставляем серверу свежий снимок: страница вот-вот замрёт
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) {
        lastFlushAtRef.current = Date.now()
        sync.flush()
      } else sync.refresh()
    }
    const refresh = () => sync.refresh()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [sync])

  // при уходе со страницы — аварийная копия в облако Telegram (IPC переживёт
  // смерть страницы, в отличие от fetch через душащую сеть) и POST на сервер
  useEffect(() => {
    const flush = () => {
      const current = petRef.current
      // яйцо — не питомец: ни в облако, ни на сервер (сместил бы бэкап настоящего)
      if (current === null || current.name === null) return
      const raw = serialize(current)
      void petStore.cloudBackupSave(raw)
      // уход в фон только что отправил сейв обычным POST — keepalive-повтор
      // был бы лишней записью в базу. Он нужен, только если flush не случился
      if (Date.now() - lastFlushAtRef.current > 2_000) void petStore.serverSync(raw, true)
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  }, [])

  // событие вылупления
  useEffect(() => {
    if (pet !== null) {
      if (prevStageRef.current === 'egg' && pet.stage !== 'egg') {
        setNotice(str.hatched(pet.name ?? str.petFallbackName))
      }
      prevStageRef.current = pet.stage
    }
  }, [pet?.stage, pet?.name])

  // уведомления сами исчезают
  useEffect(() => {
    if (!notice) return
    const id = window.setTimeout(() => setNotice(null), 2600)
    return () => window.clearTimeout(id)
  }, [notice])

  // звёзды дружбы: за каждого друга — питомцу звезда и звёздочки.
  // Награда выводится из счётчика, поэтому идемпотентна и не теряется при слиянии
  useEffect(() => {
    if (pet === null || invited === null) return
    const reward = applyReferralReward(pet, invited, config)
    if (reward.friends <= pet.appearance.refMark) return
      setPet({ ...reward.state, lastEventAt: Date.now() })
      forceSyncRef.current = true
      setNotice(str.inviteReward(reward.friends, reward.stars))
      setCelebrate((n) => n + 1)
      hapticSuccess()
  }, [invited, pet, config])

  // праздник дружбы: тост и конфетти один раз на юбилейный день
  const anniversaryRef = useRef<number | null>(null)
  useEffect(() => {
    if (pet === null) return
    const weeks = friendshipDay(pet, Date.now())
    if (weeks === null || anniversaryRef.current === weeks) return
    anniversaryRef.current = weeks
    setNotice(str.weeksOfFriendship(weeks))
    setCelebrate((n) => n + 1)
  }, [pet])

  // достижения: пороги поверх существующих полей; новые открываются в сейв
  // и празднуются. Слияние девайсов — union, штамп события не нужен
  useEffect(() => {
    if (pet === null) return
    const fresh = evaluateAchievements(pet, config, Date.now()).filter((id) => !pet.achievements.includes(id))
    if (fresh.length === 0) return
    setPet({ ...pet, achievements: [...pet.achievements, ...fresh] })
    forceSyncRef.current = true
    const title = str.achievements[fresh[0]!]?.title ?? fresh[0]!
    setNotice(str.achievementUnlocked(title))
    setCelebrate((n) => n + 1)
    hapticSuccess()
  }, [pet, config, str])

  // разовая конвертация: огоньки стрика, накопленные до валюты, — в звёздочки
  useEffect(() => {
    if (pet === null) return
    const converted = convertStreakStars(pet)
    if (converted === pet) return
    setPet({ ...converted, lastEventAt: Date.now() })
    forceSyncRef.current = true
    setNotice(str.streakConverted)
  }, [pet, str])

  // характер: черта раскрылась на новый уровень — праздник и объяснение.
  // Уровни выводятся из счётчиков, поэтому ловим только рост
  const traitLevelsRef = useRef<Record<string, number> | null>(null)
  useEffect(() => {
    if (pet === null) return
    const levels = characterLevels(pet, config)
    const prev = traitLevelsRef.current
    traitLevelsRef.current = levels
    if (prev === null) return
    const grew = TRAIT_IDS.find((t) => levels[t] > (prev[t] ?? 0))
    if (grew === undefined) return
    setNotice(str.traitUp(str.traits[grew]))
    setCelebrate((n) => n + 1)
    hapticSuccess()
  }, [pet?.character, config, str])

  const apply = useCallback(
    (action: (p: PetState, c: GameConfig) => ActionResult, successText: string, questId?: QuestId) => {
      const current = petRef.current
      if (current === null) return null
      const result = action(current, config)
      if (!result.ok) {
        setNotice(str.reason[result.reason ?? 'not-hatched'])
        hapticWarning()
        return result
      }
      // событие игрока: штамп для мультидевайс-слияния — по нему сервер поймёт,
      // что это событие свежее распада с другого девайса
      let next: PetState = { ...result.state, lastEventAt: Date.now() }
      // просьба закрыта этим действием: пауза до следующей — от текущего момента
      if (result.requestBonus === true) {
        next = { ...next, nextRequestAt: Date.now() + config.requests.cooldownMs }
        markRequestHintDone()
      }
      // успешное действие отмечается в заданиях дня и в серии дней
      let streakToast: string | null = null
      if (questId) {
        next = recordQuest(next, questId, config, Date.now())
        const streak = touchStreak(next, config, Date.now())
        next = streak.state
        if (streak.extended) {
          // каждый день серии — тост с наградой; конфетти — только в пороговый день
          streakToast = str.daysInRow(streak.days, streak.stars)
          if (streak.milestone !== null) setCelebrate((n) => n + 1)
        }
      }
      // забота капает в опыт дружбы; перешагнули порог — праздник
      const prevLevel = friendshipLevel(current.xp, config)
      next = addXp(next, config.friendship.xpPerAction)
      const nextLevel = friendshipLevel(next.xp, config)
      if (nextLevel > prevLevel) setCelebrate((n) => n + 1)
      setPet(next)
      forceSyncRef.current = true
      // один тост по старшинству: просьба ×2 > уровень дружбы > серия дней > текст действия
      const levelUpToast = nextLevel > prevLevel
        ? str.levelUp(str.friendshipTitles[Math.min(nextLevel, str.friendshipTitles.length) - 1] ?? '')
        : null
      setNotice(
        result.requestBonus === true
          ? str.requestBonus(current.name ?? str.petFallbackName)
          : levelUpToast ?? streakToast ?? successText,
      )
      hapticSuccess()
      return { ...result, state: next }
    },
    [config, str],
  )

  const feedPet = useCallback(() => apply(feed, str.actionSuccess.feed, 'feed'), [apply])
  const playPet = useCallback(() => apply(play, str.actionSuccess.play, 'play'), [apply])
  const washPet = useCallback(() => apply(wash, str.actionSuccess.wash, 'wash'), [apply])

  /**
   * Партия мини-игры доиграна: база — обычный play() (радость, усталость,
   * просьба ×2, квест и серия — всё как у прежней кнопки «Играть»), сверху
   * бонус за победу и запись рекорда. Весь итог — одно событие игрока.
   */
  const finishMinigame = useCallback(
    (id: MinigameId, outcome: MinigameOutcome): { isRecord: boolean; bonus: number; stars: number; counted: boolean } => {
      // базовое «поиграли»: отказ (уже счастлив и т.п.) не мешает рекорду
      const base = playPet()
      const current = base?.state ?? petRef.current
      if (current === null) return { isRecord: false, bonus: 0, stars: 0, counted: false }
      // рекорд и задание игры дня — за любую доигранную партию; звёздочка,
      // опыт и «Непоседа» — только сыгранной (не короче playMinMs)
      const nowMs = Date.now()
      const rec = applyMinigameOutcome(current, id, outcome, config, dayGame(dayKey(nowMs)) === id, nowMs)
      if (rec.state !== current) {
        setPet({ ...rec.state, lastEventAt: nowMs })
        forceSyncRef.current = true
      }
      if (rec.isRecord) {
        setNotice(str.mgRecordToast(outcome.score))
        setCelebrate((n) => n + 1)
      }
      return { isRecord: rec.isRecord, bonus: rec.bonus, stars: rec.stars, counted: rec.counted }
    },
    [config, playPet, str],
  )

  // кулдаун поглаживания живёт в сессии: сердечки при любом тапе остаются,
  // но счастье капает не чаще config.actions.pet.cooldownMs
  const lastPetAtRef = useRef(0)
  const petPet = useCallback(() => {
    const now = Date.now()
    if (now - lastPetAtRef.current < config.actions.pet.cooldownMs) return null
    const result = apply(petAction, str.actionSuccess.pet, 'pet')
    if (result?.ok) {
      lastPetAtRef.current = now
      // ласка растит Неженку; раскрывшаяся черта греет сильнее
      setPet((p) => {
        if (p === null) return p
        const grown = countTrait(p, 'affectionate')
        return applyTraitHappiness(grown, traitHappinessBonus(grown, 'affectionate', config))
      })
    }
    return result
  }, [apply, config])

  /** Забрать награду за задания дня; отказ — с тостом-подсказкой. */
  const claimDaily = useCallback(() => {
    const current = petRef.current
    if (current === null) return false
    const result = claimReward(current, config)
    if (result.ok) {
      // награда — событие игрока: штамп для мультидевайс-слияния; квест капает в опыт
      setPet({ ...addXp(result.state, config.friendship.xpPerClaim), lastEventAt: Date.now() })
      forceSyncRef.current = true
      setNotice(str.claimReward(config.shop.questStars))
      setCelebrate((n) => n + 1)
      hapticSuccess()
    } else {
      setPet(result.state)
      setNotice(result.reason === 'already-claimed' ? str.claimAlready : str.claimNotReady)
      hapticWarning()
    }
    return result.ok
  }, [config, str])

  /** Показать разовое сообщение (подсказки интерфейса). */
  const showNotice = useCallback((text: string) => setNotice(text), [])

  /**
   * Открыть магазин — событие дня: отмечается в задании «загляни в магазин».
   * Вызывается, когда магазин реально открыт (из панели действий, меню
   * или карточки «что нового»).
   */
  const visitShop = useCallback(() => {
    const current = petRef.current
    if (current === null) return
    // открытие магазина — событие игрока: штамп для мультидевайс-слияния
    setPet({ ...recordQuest(current, 'shopVisit', config, Date.now()), lastEventAt: Date.now() })
  }, [config])

  /**
   * Сессия кормления-ловли доиграла: сытость капает за пойманное (просьба ×2,
   * квест, серия — как у обычного кормления). Добил сытость до сотни —
   * питомец объелся: перерыв в сейве и мягкий тост.
   */
  const finishFeeding = useCallback(
    (caught: number) => {
      const result = apply((p, c) => feedCatch(p, caught, c, Date.now()), str.actionSuccess.feed, 'feed')
      if (result?.ok) {
        // премиум-блюдо подано и съедено: слот освобождается до следующей покупки,
        // а сытая трапеза растит Сладкоежку — раскрывшаяся черта радуется сладкому
        if (result.state.dish !== null) {
          setPet((p) => {
            if (p === null) return p
            const grown = countTrait(p, 'sweetTooth')
            return { ...applyTraitHappiness(grown, traitHappinessBonus(grown, 'sweetTooth', config)), dish: null }
          })
        }
        if (result.state.overfedUntil > Date.now()) setNotice(str.overfed)
      }
    },
    [apply, str],
  )

  /** Купить товар магазина: отказ возвращает reason для тоста в меню. */
  const buy = useCallback((id: string): { ok: boolean; reason?: BuyReason } => {
    const current = petRef.current
    if (current === null) return { ok: false, reason: 'unknown-item' }
    const res = buyItem(current, id, config)
    if (res.ok) {
      // покупка — событие игрока: штамп для мультидевайс-слияния
      setPet({ ...res.state, lastEventAt: Date.now() })
      forceSyncRef.current = true
    }
    return { ok: res.ok, reason: res.reason }
  }, [config])

  /** Купить суточный пропуск автосервиса («няня» — все три). */
  const buyService = useCallback((id: ServiceId | 'nanny'): { ok: boolean; reason?: 'no-stars' } => {    const current = petRef.current
    if (current === null) return { ok: false, reason: 'no-stars' }
    const res = buyServiceAction(current, id, config, Date.now())
    if (res.ok) {
      setPet({ ...res.state, lastEventAt: Date.now() })
      forceSyncRef.current = true
    }
    return { ok: res.ok, reason: res.reason }
  }, [config])

  /** Витамин из магазина: лечит сразу; здоровому не нужен. */
  const useVitaminItem = useCallback((): { ok: boolean; reason?: VitaminReason } => {
    const current = petRef.current
    if (current === null) return { ok: false, reason: 'healthy' }
    const res = useVitaminAction(current, config)
    if (res.ok) {
      setPet({ ...res.state, lastEventAt: Date.now() })
      forceSyncRef.current = true
    }
    return { ok: res.ok, reason: res.reason }
  }, [config])

  /** Надеть/снять купленную косметику (декор — тумблер слота). */
  const activate = useCallback((id: string): { ok: boolean; reason?: 'unknown-item' | 'not-owned' } => {
    const current = petRef.current
    if (current === null) return { ok: false, reason: 'not-owned' }
    const res = activateItem(current, id, config)
    if (res.ok) {
      setPet({ ...res.state, lastEventAt: Date.now() })
      forceSyncRef.current = true
    }
    return { ok: res.ok, reason: res.reason }
  }, [config])

  // первая заработанная звёздочка: намекаем, что её можно потратить
  useEffect(() => {
    if (pet === null || pet.stars <= 0 || isHintDone('stars')) return
    markHintDone('stars')
    showNotice(str.shopStarsHint)
  }, [pet, showNotice, str])

  // событие на сцене должно само объясниться: тост при каждом появлении,
  // пока игрок ни разу ничего не поймал (отметка — в claimSceneEvent)
  useEffect(() => {
    if (pet?.event == null || isEventHintDone()) return
    showNotice(str.eventHint)
  }, [pet?.event, showNotice, str])

  /** Поймать событие на сцене: награда и тост; отказ (окно вышло) — тихо. */
  const claimSceneEvent = useCallback(
    (kind: SceneEventKind) => {
      const current = petRef.current
      if (current === null) return
      const result = claimEvent(current, kind, config, Date.now())
      if (!result.ok) return
      // поимка — событие игрока: штамп для мультидевайс-слияния
      // пойманная звёздочка отмечается в задании «поймать звёздочку»
      const next = recordQuest({ ...result.state, lastEventAt: Date.now() }, 'catchStar', config, Date.now())
      setPet(next)
      forceSyncRef.current = true
      markEventHintDone()
      const reward = result.reward
      setNotice(
        reward.kind === 'star'
          ? str.eventStar(reward.stars)
          : reward.kind === 'butterfly'
            ? str.eventButterfly(reward.happiness)
            : str.eventBubbles(reward.cleanliness),
      )
      hapticSuccess()
    },
    [config, str],
  )

  /**
   * Дать имя питомцу: без имени игра не начинается.
   * Работает и для свежего яйца, и для старого безымянного сейва.
   */
  const startGame = useCallback(
    (rawName: string) => {
      const current = petRef.current
      if (current === null) return false
      const result = namePet(current, rawName, config)
      if (!result.ok) {
        setNotice(str.reason[result.reason ?? 'invalid-name'])
        hapticWarning()
        return false
      }
      forceSyncRef.current = true
      // имя — первое событие питомца: штамп для мультидевайс-слияния
      setPet({ ...result.state, lastEventAt: Date.now() })
      hapticSuccess()
      // жизнь питомца началась — самое время проговорить правило недели
      // (одноразовая подсказка, флаг в localStorage)
      if (!isLeaveWarnHintDone()) {
        markLeaveWarnHintDone()
        setNotice(str.hintLeaveWarn)
      } else {
        setNotice(result.state.stage === 'egg' ? str.eggAppeared : str.named(result.state.name ?? str.petFallbackName))
      }
      return true
    },
    [config, str],
  )
  const toggleSleep = useCallback(() => {
    const current = petRef.current
    if (current === null) return null
    const sleeping = current.sleeping
    // укладывание — тоже задание дня; пробуждение не считается
    return sleeping ? apply(wake, str.sleepWake) : apply(startSleep, str.sleepStart, 'sleep')
  }, [apply])

  /** Dev-инструмент: прокрутить игровое время вперёд. */
  const advanceTime = useCallback(
    (gameMs: number) => {
      setPet((p) => (p === null ? p : tick(p, gameMs, config)))
    },
    [config],
  )

  const reset = useCallback(() => {
    // новая игра — новая случайная внешность
    setPet(createPet(Date.now(), config, rollAppearance(Math.random)))
    setNotice(str.newGame)
  }, [config])

  /** Переименовать из меню: null — питомца ещё нет; отказ несёт reason для формы. */
  const renamePet = useCallback((rawName: string): ActionResult | null => {
    const current = petRef.current
    if (current === null) return null
    const result = renamePetAction(current, rawName, config)
    if (result.ok) {
      // переименование — событие игрока: штамп для мультидевайс-слияния
      setPet({ ...result.state, lastEventAt: Date.now() })
      forceSyncRef.current = true
    }
    return result
  }, [config])

  // строка состояния синка для меню: на каждом устройстве видно, когда оно
  // последний раз слышало сервер. Вне Telegram канала нет — строки тоже
  const health = sync.health()
  const statusNow = Date.now()
  const syncStatus = canSyncToServer()
    ? str.syncStatus(
        health.lastServerOkAt === null ? null : statusNow - health.lastServerOkAt,
        health.failingSince === null ? null : statusNow - health.failingSince,
        health.lastCloudOkAt === null ? null : statusNow - health.lastCloudOkAt,
      )
    : null

  return {
    pet,
    notice,
    celebrate,
    invited,
    dayLb,
    feedPet,
    playPet,
    washPet,
    finishMinigame,
    finishFeeding,
    petPet,
    claimDaily,
    claimSceneEvent,
    visitShop,
    showNotice,
    toggleSleep,
    startGame,
    advanceTime,
    renamePet,
    buy,
    buyService,
    useVitaminItem,
    activate,
    reset,
    /** вернуть свежесть немедленно — экраны зовут, закрываясь (игра, меню) */
    syncNow: sync.refresh,
    syncStatus,
  }
}
