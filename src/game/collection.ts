import type { FindItemConfig, GameConfig } from './config'
import { earnStars } from './economy'
import type { PetState } from './types'

/**
 * Находки и коллекция: предмет разыгрывается по весам каталога, когда игрок
 * выкапывает событие-находку (events.ts), и ложится в альбом. Повторок —
 * предмет, который уже есть, — превращается в звёздочки. Собранный набор
 * (все его предметы) даёт награду, её забирают в альбоме.
 * Всё чистое: state → new state, без мутаций.
 */

/** Предмет каталога по id; null — неизвестный id. */
export function findItemById(config: GameConfig, id: string): FindItemConfig | null {
  return config.collection.items.find((it) => it.id === id) ?? null
}

/** Редкая находка — вне наборов: конфетти и особый тост. */
export function isRareFind(item: FindItemConfig): boolean {
  return item.set === undefined
}

/** Предметы набора в порядке каталога. */
export function setItems(config: GameConfig, setId: string): FindItemConfig[] {
  return config.collection.items.filter((it) => it.set === setId)
}

/** Набор собран: каждого его предмета хватает в альбоме. Пустого набора не бывает. */
export function setComplete(state: PetState, config: GameConfig, setId: string): boolean {
  const items = setItems(config, setId)
  return items.length > 0 && items.every((it) => state.collection.found.includes(it.id))
}

/**
 * Разыграть предмет по весам каталога: у редких вес ниже, они выпадают реже.
 * Каталог непустой — за этим следит спавн (events.ts).
 */
export function rollFind(config: GameConfig, rand: () => number = Math.random): FindItemConfig {
  const items = config.collection.items
  const total = items.reduce((sum, it) => sum + it.weight, 0)
  let roll = rand() * total
  for (const item of items) {
    roll -= item.weight
    if (roll < 0) return item
  }
  // rand ровно единице или огрех округления — последний предмет
  return items[items.length - 1]!
}

export interface FindOutcome {
  state: PetState
  item: FindItemConfig
  /** предмет уже был в альбоме — находка превращена в звёздочки */
  duplicate: boolean
  /** набор, который собран этой находкой; null — набор не собран или предмет вне наборов */
  setDone: string | null
}

/** Положить находку в альбом; повторок — превратить в звёздочки. */
export function collectFind(state: PetState, item: FindItemConfig, config: GameConfig): FindOutcome {
  const { duplicateStars } = config.collection
  if (state.collection.found.includes(item.id)) {
    return { state: earnStars(state, duplicateStars), item, duplicate: true, setDone: null }
  }
  const next: PetState = { ...state, collection: { ...state.collection, found: [...state.collection.found, item.id] } }
  return { state: next, item, duplicate: false, setDone: item.set !== undefined && setComplete(next, config, item.set) ? item.set : null }
}

export type ClaimSetReason = 'unknown-set' | 'not-complete' | 'already-claimed'

/** Дискриминированный union: у успеха награда известна, у отказа — причина. */
export type ClaimSetResult =
  | { state: PetState; ok: false; reason: ClaimSetReason }
  | { state: PetState; ok: true; stars: number }

/**
 * Забрать награду за собранный набор: набор существует, собран и награда
 * за него ещё не забрана.
 */
export function claimSetReward(state: PetState, setId: string, config: GameConfig): ClaimSetResult {
  if (!config.collection.sets.some((s) => s.id === setId)) return { state, ok: false, reason: 'unknown-set' }
  if (state.collection.claimed.includes(setId)) return { state, ok: false, reason: 'already-claimed' }
  if (!setComplete(state, config, setId)) return { state, ok: false, reason: 'not-complete' }
  const { setStars } = config.collection
  return {
    ok: true,
    stars: setStars,
    state: earnStars(
      { ...state, collection: { ...state.collection, claimed: [...state.collection.claimed, setId] } },
      setStars,
    ),
  }
}
