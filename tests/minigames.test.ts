import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type GameConfig } from '../src/game/config'
import {
  createMemory,
  flipMemory,
  memoryLevelPairs,
  memoryScore,
  memoryTimerRate,
  stepMemory,
  type MemoryState,
} from '../src/game/minigames/memory'
import { AVAILABLE_MINIGAMES, MINIGAME_IDS, pickMinigame } from '../src/game/minigames'
import { applyMinigameBonus, applyMinigameOutcome, earnPartyStars, minigameBonus, recordMinigameScore } from '../src/game/minigames/reward'
import { dayKey } from '../src/game/quests'
import { createFlappy, stepFlappy } from '../src/game/minigames/flappy'
import { createRunner, stepRunner } from '../src/game/minigames/runner'
import { createSnake, stepSnake } from '../src/game/minigames/snake'
import type { MinigameId } from '../src/game/minigames/types'
import type { MinigameWorld } from '../src/game/minigames/world'
import { hatchedPet } from './helpers'

/** Детерминированный rng для тестов (та же формула, что в petArt/quests). */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MEM = DEFAULT_CONFIG.minigames.memory

describe('memory — ядро «Памяти»', () => {
  it('колода состоит из пар, все карточки закрыты', () => {
    const s = createMemory(MEM, mulberry32(1))
    expect(s.cards).toHaveLength(MEM.pairs * 2)
    expect(s.cards.every((c) => !c.flipped && !c.matched)).toBe(true)
    const kinds = s.cards.map((c) => c.kind).sort((a, b) => a - b)
    expect(kinds).toEqual([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5])
  })

  it('одинаковый rng — одинаковая раскладка; разный — разная', () => {
    expect(createMemory(MEM, mulberry32(7))).toEqual(createMemory(MEM, mulberry32(7)))
    expect(createMemory(MEM, mulberry32(7)).cards).not.toEqual(createMemory(MEM, mulberry32(8)).cards)
  })

  it('первый тап открывает карточку, второй решает пару', () => {
    const s = createMemory(MEM, mulberry32(3))
    const [a, b] = sameKindPair(s)
    expect(a).not.toBe(b)
    const opened = flipMemory(s, a, MEM, mulberry32(3))
    expect(opened.cards[a]!.flipped).toBe(true)
    const matched = flipMemory(opened, b, MEM, mulberry32(3))
    expect(matched.cards[a]!.matched).toBe(true)
    expect(matched.cards[b]!.matched).toBe(true)
    expect(matched.matchedPairs).toBe(1)
    expect(matched.open).toEqual([])
  })

  it('несовпавшая пара закрывается сама через миг', () => {
    const s = createMemory(MEM, mulberry32(5))
    const [a, b] = differentKindPair(s)
    let next = flipMemory(flipMemory(s, a, MEM, mulberry32(5)), b, MEM, mulberry32(5))
    expect(next.closeInMs).not.toBeNull()
    next = stepMemory(next, 700, MEM)
    expect(next.cards[a]!.flipped).toBe(false)
    expect(next.cards[b]!.flipped).toBe(false)
    expect(next.closeInMs).toBeNull()
  })

  it('пока несовпавшая пара не закрылась, новые тапы игнорируются', () => {
    const s = createMemory(MEM, mulberry32(5))
    const [a, b] = differentKindPair(s)
    const open = flipMemory(flipMemory(s, a, MEM, mulberry32(5)), b, MEM, mulberry32(5))
    const [c] = differentKindPair(open)
    expect(flipMemory(open, c!, MEM, mulberry32(5))).toBe(open)
  })

  it('время вышло — партия проиграна', () => {
    let s = createMemory(MEM, mulberry32(9))
    s = stepMemory(s, MEM.timeLimitMs + 1, MEM)
    expect(s.over).toBe(true)
    expect(memoryScore(s)).toBe(0)
  })

  it('в первом ряду таймер тикает в реальном времени, дальше — быстрее', () => {
    const s1 = stepMemory(createMemory(MEM, mulberry32(9)), 1000, MEM)
    expect(MEM.timeLimitMs - s1.timeLeftMs).toBe(1000)
    // ряд 2 (ставим напрямую): тик = ×(1 + timerRamp)
    const lvl2 = { ...createMemory(MEM, mulberry32(9)), level: 2 }
    const s2 = stepMemory(lvl2, 1000, MEM)
    expect(MEM.timeLimitMs - s2.timeLeftMs).toBeCloseTo(1000 * (1 + MEM.timerRamp))
  })

  it('скорость тика растёт на timerRamp за ряд и упирается в timerRateMax', () => {
    expect(memoryTimerRate(MEM, 1)).toBe(1)
    expect(memoryTimerRate(MEM, 2)).toBeCloseTo(1 + MEM.timerRamp)
    expect(memoryTimerRate(MEM, 99)).toBe(MEM.timerRateMax)
  })

  it('ряд собран — новый ряд больше, время продлено, счёт копится', () => {
    const rng = mulberry32(11)
    let s = createMemory(MEM, rng)
    const pairs0 = s.cards.length / 2
    const t0 = s.timeLeftMs
    for (let i = 0; i < pairs0; i++) {
      const [a, b] = sameKindPair(s)
      s = flipMemory(s, a, MEM, rng)
      s = flipMemory(s, b, MEM, rng)
    }
    expect(s.level).toBe(2)
    expect(s.cards).toHaveLength((pairs0 + MEM.pairsPerLevel) * 2)
    expect(s.timeLeftMs).toBe(t0 + MEM.levelBonusMs)
    expect(s.over).toBe(false)
    expect(memoryScore(s)).toBe(pairs0 * 10)
  })

  it('рост пар ограничен pairsMax', () => {
    expect(memoryLevelPairs(MEM, 1)).toBe(MEM.pairs)
    expect(memoryLevelPairs(MEM, 99)).toBe(MEM.pairsMax)
  })

  /** Индексы двух карточек одного вида (раскладка известна из seeded-состояния). */
  function sameKindPair(s: MemoryState): [number, number] {
    for (let i = 0; i < s.cards.length; i++)
      for (let j = i + 1; j < s.cards.length; j++)
        if (s.cards[i]!.kind === s.cards[j]!.kind && !s.cards[i]!.matched && !s.cards[j]!.matched) return [i, j]
    throw new Error('пара не найдена')
  }

  function differentKindPair(s: MemoryState): [number, number] {
    for (let i = 0; i < s.cards.length; i++)
      for (let j = i + 1; j < s.cards.length; j++)
        if (
          s.cards[i]!.kind !== s.cards[j]!.kind &&
          !s.cards[i]!.flipped &&
          !s.cards[j]!.flipped &&
          !s.cards[i]!.matched &&
          !s.cards[j]!.matched
        )
          return [i, j]
    throw new Error('разная пара не найдена')
  }
})

describe('pickMinigame', () => {
  it('возвращает элемент списка и детерминирован при заданном rng', () => {
    expect(pickMinigame(MINIGAME_IDS, () => 0)).toBe(MINIGAME_IDS[0])
    expect(pickMinigame(MINIGAME_IDS, () => 0.999)).toBe(MINIGAME_IDS[MINIGAME_IDS.length - 1])
  })

  it('на этом этапе в «Играть» доступны только сделанные игры', () => {
    for (const id of AVAILABLE_MINIGAMES) expect(MINIGAME_IDS).toContain(id)
  })
})

describe('награды мини-игр', () => {
  const config: GameConfig = DEFAULT_CONFIG

  it('бонус к счастью — за новый рекорд, в игре дня двойной', () => {
    expect(minigameBonus(false, false, config)).toBe(0)
    expect(minigameBonus(true, false, config)).toBe(config.minigames.reward.recordBonus)
    expect(minigameBonus(true, true, config)).toBe(
      config.minigames.reward.recordBonus * config.minigames.reward.dailyMultiplier,
    )
  })

  it('бонус прибавляется к счастью с обрезкой сотней', () => {
    const pet = hatchedPet(config, {}, { happiness: 98 })
    expect(applyMinigameBonus(pet, 6).stats.happiness).toBe(100)
    expect(applyMinigameBonus(pet, 0)).toBe(pet)
  })

  it('первый счёт — уже рекорд, ноль — нет', () => {
    const pet = hatchedPet(config)
    expect(pet.minigameBest).toEqual({})
    const first = recordMinigameScore(pet, 'memory', 42, config)
    expect(first.isRecord).toBe(true)
    expect(first.state.minigameBest.memory).toBe(42)
    expect(recordMinigameScore(pet, 'memory', 0, config).isRecord).toBe(false)
  })

  it('новый рекорд платит звёздочками; ноль — нет', () => {
    const pet = hatchedPet(config)
    const first = recordMinigameScore(pet, 'memory', 42, config)
    expect(first.stars).toBe(config.shop.recordStars)
    expect(first.state.stars).toBe(pet.stars + config.shop.recordStars)
    expect(recordMinigameScore(pet, 'memory', 0, config).stars).toBe(0)
    expect(recordMinigameScore(pet, 'memory', 0, config).state).toBe(pet)
  })

  it('рекорд обновляется только строгим превышением', () => {
    const pet = hatchedPet(config, { minigameBest: { memory: 50 } })
    expect(recordMinigameScore(pet, 'memory', 50, config).isRecord).toBe(false)
    const better = recordMinigameScore(pet, 'memory', 51, config)
    expect(better.isRecord).toBe(true)
    expect(better.state.minigameBest.memory).toBe(51)
    expect(better.stars).toBe(config.shop.recordStars)
  })

  it('рекорд одной игры не трогает другую', () => {
    const pet = hatchedPet(config, { minigameBest: { memory: 50 } })
    const next = recordMinigameScore(pet, 'runner' as MinigameId, 10, config).state
    expect(next.minigameBest.memory).toBe(50)
    expect(next.minigameBest.runner).toBe(10)
  })

  it('партия платит сама: earnPartyStars начисляет config.shop.playStars', () => {
    const pet = hatchedPet(config)
    const next = earnPartyStars(pet, config.shop.playMinMs, config)
    expect(next.stars).toBe(pet.stars + config.shop.playStars)
  })

  it('партия короче playMinMs не платит: состояние как есть', () => {
    const pet = hatchedPet(config)
    expect(earnPartyStars(pet, config.shop.playMinMs - 1, config)).toBe(pet)
    expect(earnPartyStars(pet, 0, config)).toBe(pet)
  })

  it('playMinMs: 0 — платит даже мгновенная партия', () => {
    const pet = hatchedPet(config)
    const noMinimum: GameConfig = { ...config, shop: { ...config.shop, playMinMs: 0 } }
    expect(earnPartyStars(pet, 0, noMinimum).stars).toBe(pet.stars + config.shop.playStars)
  })

  it('playStars: 0 — состояние возвращается как есть', () => {
    const pet = hatchedPet(config)
    const zero: GameConfig = { ...config, shop: { ...config.shop, playStars: 0 } }
    expect(earnPartyStars(pet, config.shop.playMinMs, zero)).toBe(pet)
  })
})

describe('порог партии — config.shop.playMinMs', () => {
  const config = DEFAULT_CONFIG
  // мир крупного телефона: чем больше экран, тем дольше идёт партия без ввода
  const BIG: MinigameWorld = { w: 430, h: 932 }
  const FRAME = 16

  /** Сколько идёт партия без единого действия, мс. */
  function idleMs(step: (dtMs: number) => { over: boolean }): number {
    let t = 0
    while (!step(FRAME).over && t < 60_000) t += FRAME
    return t
  }

  it('игры на реакцию: партия без единого действия короче порога, иначе мгновенные поражения фармят звёздочки', () => {
    // «Пузыри» и «Память» порогом не накрыты: они кончаются таймером (38–72 с и 60 с),
    // и партия без ввода там всегда считается сыгранной
    const rng = mulberry32(7)
    const m = config.minigames
    let flappy = createFlappy(m.flappy, BIG)
    let runner = createRunner(m.runner, BIG)
    // сетка шире телефонной (клетка 40 px на широком окне): чем она больше, тем дольше идёт партия без ввода
    let snake = createSnake(m.snake, { cols: 32, rows: 60 }, rng)
    const idle = {
      flappy: idleMs((dt) => (flappy = stepFlappy(flappy, dt, m.flappy, rng))),
      runner: idleMs((dt) => (runner = stepRunner(runner, dt, m.runner, rng))),
      snake: idleMs((dt) => (snake = stepSnake(snake, dt, m.snake, rng))),
    }
    for (const [game, ms] of Object.entries(idle)) {
      expect(ms, game).toBeLessThan(config.shop.playMinMs)
    }
  })
})

describe('итог партии — applyMinigameOutcome', () => {
  const config = DEFAULT_CONFIG
  const LONG = config.shop.playMinMs
  const NOW = Date.UTC(2026, 0, 5, 12)
  /** Задания сегодняшнего дня; в наборе — «сыграть в игру дня». */
  const petToday = () =>
    hatchedPet(config, { daily: { day: dayKey(NOW), quests: ['gameOfDay', 'feed'], progress: [0, 0], claimed: false } })

  it('сыгранная партия: звёздочка, опыт дружбы, «Непоседа», а в игре дня — ещё и задание', () => {
    const pet = petToday()
    const res = applyMinigameOutcome(pet, 'memory', { score: 0, durationMs: LONG }, config, true, NOW)
    expect(res.counted).toBe(true)
    expect(res.stars).toBe(config.shop.playStars)
    expect(res.state.stars).toBe(pet.stars + config.shop.playStars)
    expect(res.state.xp).toBe(pet.xp + config.friendship.xpPerMinigame)
    expect(res.state.character.gamesPlayed).toBe(pet.character.gamesPlayed + 1)
    expect(res.state.daily?.progress).toEqual([1, 0])
  })

  it('не игра дня — задание игры дня не отмечается', () => {
    const res = applyMinigameOutcome(petToday(), 'memory', { score: 0, durationMs: LONG }, config, false, NOW)
    expect(res.state.daily?.progress).toEqual([0, 0])
  })

  it('короткая партия в игру дня всё равно засчитывает задание: оно одноразовое в день', () => {
    const pet = petToday()
    const short = applyMinigameOutcome(pet, 'memory', { score: 0, durationMs: LONG - 1 }, config, true, NOW)
    expect(short.counted).toBe(false)
    expect(short.state.daily?.progress).toEqual([1, 0])
    // цель не перепрыгивается: вторая партия не даёт прогресса
    const again = applyMinigameOutcome(short.state, 'memory', { score: 0, durationMs: LONG }, config, true, NOW)
    expect(again.state.daily?.progress).toEqual([1, 0])
  })

  it('короткая партия платит только рекордом: без звёздочки, опыта и черты', () => {
    const pet = petToday()
    const short = applyMinigameOutcome(pet, 'memory', { score: 0, durationMs: LONG - 1 }, config, true, NOW)
    expect(short).toMatchObject({ counted: false, isRecord: false, stars: 0, bonus: 0 })
    expect(short.state.stars).toBe(pet.stars)
    expect(short.state.xp).toBe(pet.xp)
    expect(short.state.character.gamesPlayed).toBe(pet.character.gamesPlayed)
    // рекорд в короткой партии — всё равно рекорд
    const record = applyMinigameOutcome(pet, 'memory', { score: 50, durationMs: 0 }, config, true, NOW)
    expect(record.isRecord).toBe(true)
    expect(record.stars).toBe(config.shop.recordStars)
    expect(record.state.minigameBest.memory).toBe(50)
    expect(record.state.xp).toBe(pet.xp)
    expect(record.state.character.gamesPlayed).toBe(pet.character.gamesPlayed)
    // но задание игры дня короткая партия теперь тоже засчитывает
    expect(record.state.daily?.progress).toEqual([1, 0])
  })
})
