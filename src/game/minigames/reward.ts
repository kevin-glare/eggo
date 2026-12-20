import type { GameConfig } from '../config'
import { applyTraitHappiness, countTrait, traitHappinessBonus } from '../character'
import { earnStars } from '../economy'
import { addXp } from '../friendship'
import { recordQuest } from '../quests'
import type { PetState } from '../types'
import type { MinigameOutcome, MinigameId } from './types'

/**
 * Награда мини-игр. База — обычный play() (радость, усталость, просьба ×2,
 * квест) — его применяет usePet после партии. Здесь только добавка:
 * бонус к счастью за победу, звёздочки за саму партию и за рекорд.
 */

/** Бонус к счастью за партию: за новый рекорд; в игре дня — двойной. */
export function minigameBonus(isRecord: boolean, isDayGame: boolean, config: GameConfig): number {
  if (!isRecord) return 0
  const base = config.minigames.reward.recordBonus
  return isDayGame ? base * config.minigames.reward.dailyMultiplier : base
}

/** Прибавить бонус к счастью с обрезкой 0..100. */
export function applyMinigameBonus(state: PetState, bonus: number): PetState {
  if (bonus <= 0) return state
  return {
    ...state,
    stats: { ...state.stats, happiness: Math.min(100, Math.max(0, state.stats.happiness + bonus)) },
  }
}

/**
 * Записать счёт партии. Рекорд — строго больше прежнего (и больше нуля):
 * счёт 0 не должен занимать место в сейве. Слияние между девайсами — по
 * максимуму (mergeStates), поэтому рекорд не теряется. Новый рекорд —
 * звёздочки в кошелёк (config.shop.recordStars).
 */
export function recordMinigameScore(
  state: PetState,
  id: MinigameId,
  score: number,
  config: GameConfig,
): { state: PetState; isRecord: boolean; stars: number } {
  const best = state.minigameBest[id]
  const isRecord = score > 0 && score > (best ?? 0)
  if (!isRecord) return { state, isRecord: false, stars: 0 }
  return {
    state: earnStars({ ...state, minigameBest: { ...state.minigameBest, [id]: score } }, config.shop.recordStars),
    isRecord: true,
    stars: config.shop.recordStars,
  }
}

/**
 * Считается ли партия сыгранной: она шла не меньше config.shop.playMinMs.
 * Мгновенное поражение не должно платить то же, что настоящая партия —
 * иначе звёздочки и опыт дружбы фармятся за секунды. Рекорд — всегда рекорд,
 * от длительности не зависит.
 */
export function partyCounts(durationMs: number, config: GameConfig): boolean {
  return durationMs >= config.shop.playMinMs
}

/**
 * За сыгранную партию — звёздочки в кошелёк (config.shop.playStars).
 * Выход посреди партии сюда не доходит: награду применяет usePet только
 * на финише; слишком короткая партия возвращает состояние как есть.
 */
export function earnPartyStars(state: PetState, durationMs: number, config: GameConfig): PetState {
  return partyCounts(durationMs, config) ? earnStars(state, config.shop.playStars) : state
}

/** Итог партии для экрана результата: всё уже применено к state. */
export interface MinigameResult {
  state: PetState
  isRecord: boolean
  /** прибавка к счастью за рекорд: в игре дня двойная */
  bonus: number
  /** всего звёздочек: за сыгранную партию и за рекорд */
  stars: number
  /** партия считается сыгранной (partyCounts): короткая платит только рекордом */
  counted: boolean
}

/**
 * Итог доигранной партии — одно событие игрока. Рекорд записывается всегда
 * и платит звёздочками с радостью. Задание «сыграть в игру дня» — тоже за
 * любую доигранную партию: в играх на реакцию партия до первой ошибки часто
 * короче порога, а задание одноразовое в день — фарма нет. Сыгранная партия
 * сверху даёт звёздочку, опыт дружбы и «Непоседу».
 */
export function applyMinigameOutcome(
  state: PetState,
  id: MinigameId,
  outcome: MinigameOutcome,
  config: GameConfig,
  isDailyGame: boolean,
  nowMs: number,
): MinigameResult {
  const rec = recordMinigameScore(state, id, outcome.score, config)
  const bonus = minigameBonus(rec.isRecord, isDailyGame, config)
  let next = applyMinigameBonus(rec.state, bonus)
  // партия в игру дня отмечается в задании «сыграть в игру дня» — без порога
  if (isDailyGame) next = recordQuest(next, 'gameOfDay', config, nowMs)
  const counted = partyCounts(outcome.durationMs, config)
  if (counted) {
    next = earnPartyStars(next, outcome.durationMs, config)
    // партия — тоже забота: опыт дружбы сверху действия play
    next = addXp(next, config.friendship.xpPerMinigame)
    // партия растит Непоседу; раскрывшаяся черта радует сильнее
    next = countTrait(next, 'playful')
    next = applyTraitHappiness(next, traitHappinessBonus(next, 'playful', config))
  }
  return { state: next, isRecord: rec.isRecord, bonus, stars: rec.stars + (counted ? config.shop.playStars : 0), counted }
}
