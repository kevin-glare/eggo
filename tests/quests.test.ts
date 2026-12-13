import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, type GameConfig } from '../src/game/config'
import { claimReward, dayKey, dayKeyAt, ensureDaily, ensureDailyAt, recordQuest, rollQuests, ALL_QUESTS, type QuestId } from '../src/game/quests'
import { deserialize, serialize } from '../src/game/storage'
import { hatchedPet, makePet, TEST_APPEARANCE } from './helpers'

const QUESTS_CONFIG = DEFAULT_CONFIG.quests

describe('dayKey', () => {
  it('формат YYYY-MM-DD по локальному времени', () => {
    // 2026-01-05 12:00 UTC
    expect(dayKey(Date.UTC(2026, 0, 5, 12, 0, 0))).toBe('2026-01-05')
  })

  it('граница суток: полночь начинает новый день', () => {
    const before = dayKey(Date.UTC(2026, 4, 10, 23, 59, 59))
    const after = dayKey(Date.UTC(2026, 4, 11, 0, 0, 1))
    expect(after).not.toBe(before)
    expect(after).toBe('2026-05-11')
  })
})

describe('день по смещению игрока — для воркера без локального времени', () => {
  const NOW = Date.UTC(2026, 0, 1, 22, 30)

  it('dayKeyAt: Москва (UTC+3) уже завтра, Нью-Йорк (UTC−5) ещё вчера', () => {
    expect(dayKeyAt(NOW, 180)).toBe('2026-01-02')
    // 01:30 UTC — ещё 31-е в Нью-Йорке (UTC−5)
    expect(dayKeyAt(Date.UTC(2026, 0, 1, 1, 30), -300)).toBe('2025-12-31')
    expect(dayKeyAt(NOW, 0)).toBe('2026-01-01')
  })

  it('ensureDailyAt: вчерашний по месту игрока набор переразыгран, прогресс и награда сброшены', () => {
    const today = ensureDailyAt(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW, 0)
    expect(today.daily?.day).toBe('2026-01-01')
    const stale = { ...today, daily: { day: '2026-01-01', quests: ['feed' as const, 'play' as const, 'wash' as const], progress: [3, 3, 3], claimed: true } }
    const moscow = ensureDailyAt(stale, DEFAULT_CONFIG, NOW, 180)
    expect(moscow.daily?.day).toBe('2026-01-02')
    expect(moscow.daily?.progress).toEqual([0, 0, 0])
    expect(moscow.daily?.claimed).toBe(false)
    // тот же день — состояние как есть
    expect(ensureDailyAt(today, DEFAULT_CONFIG, NOW, 0)).toBe(today)
  })
})

describe('rollQuests', () => {
  it('возвращает count уникальных заданий из полного пула', () => {
    const quests = rollQuests('2026-10-28', QUESTS_CONFIG.count)
    expect(quests).toHaveLength(QUESTS_CONFIG.count)
    expect(new Set(quests).size).toBe(quests.length)
    for (const q of quests) expect(ALL_QUESTS).toContain(q)
  })

  it('детерминирован: один и тот же день — один и тот же набор (на всех устройствах)', () => {
    for (const day of ['2026-10-28', '2027-02-14', '1999-12-31']) {
      expect(rollQuests(day, 3)).toEqual(rollQuests(day, 3))
    }
  })

  it('разные дни дают разные наборы хотя бы иногда', () => {
    const sets = new Set<string>()
    for (let i = 1; i <= 30; i++) {
      const day = `2026-10-${String(i).padStart(2, '0')}`
      sets.add(rollQuests(day, 3).join(','))
    }
    expect(sets.size).toBeGreaterThan(1)
  })

  it('за месяц каждый тип задания хоть раз выпадает', () => {
    const seen = new Set<QuestId>()
    for (let i = 1; i <= 120; i++) {
      const month = Math.floor(i / 28) + 1
      const day = `2026-0${month}-${String((i % 28) + 1).padStart(2, '0')}`
      for (const q of rollQuests(day, 3)) seen.add(q)
    }
    for (const q of ALL_QUESTS) expect(seen).toContain(q)
  })
})

describe('ensureDaily', () => {
  it('первый раз создаёт задания на сегодня', () => {
    const pet = hatchedPet(DEFAULT_CONFIG)
    const now = Date.UTC(2026, 9, 28, 10, 0, 0)
    const next = ensureDaily(pet, DEFAULT_CONFIG, now)
    expect(next.daily).not.toBeNull()
    expect(next.daily?.day).toBe(dayKey(now))
    expect(next.daily?.quests).toHaveLength(QUESTS_CONFIG.count)
    expect(next.daily?.progress).toEqual([0, 0, 0])
    expect(next.daily?.claimed).toBe(false)
  })

  it('тот же день — состояние не меняется', () => {
    const now = Date.UTC(2026, 9, 28, 10, 0, 0)
    const pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, now)
    expect(ensureDaily(pet, DEFAULT_CONFIG, now + 3_600_000)).toBe(pet)
  })

  it('новый день — задания переразыгрываются, прогресс и награда сбрасываются', () => {
    const now = Date.UTC(2026, 9, 28, 23, 0, 0)
    let pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, now)
    pet = recordQuest(pet, 'feed', DEFAULT_CONFIG, now)
    const nextDay = Date.UTC(2026, 9, 29, 1, 0, 0)
    const next = ensureDaily(pet, DEFAULT_CONFIG, nextDay)
    expect(next.daily?.day).toBe(dayKey(nextDay))
    expect(next.daily?.progress).toEqual([0, 0, 0])
    expect(next.daily?.claimed).toBe(false)
  })

  it('не мутирует исходное состояние', () => {
    const pet = hatchedPet(DEFAULT_CONFIG)
    ensureDaily(pet, DEFAULT_CONFIG, Date.UTC(2026, 9, 28))
    expect(pet.daily).toBeNull()
  })
})

describe('recordQuest', () => {
  const NOW = Date.UTC(2026, 9, 28, 10, 0, 0)

  it('растит прогресс только по своему заданию', () => {
    const pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
    const next = recordQuest(pet, 'feed', DEFAULT_CONFIG, NOW)
    const daily = next.daily!
    const i = daily.quests.indexOf('feed')
    if (i !== -1) expect(daily.progress[i]).toBe(1)
    // прочие не тронуты
    daily.progress.forEach((p, j) => {
      if (daily.quests[j] !== 'feed') expect(p).toBe(0)
    })
  })

  it('не растёт выше цели', () => {
    let pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
    const daily = pet.daily!
    const quest = daily.quests[0]!
    for (let i = 0; i < QUESTS_CONFIG.targets[quest] + 2; i++) pet = recordQuest(pet, quest, DEFAULT_CONFIG, NOW)
    expect(pet.daily!.progress[0]).toBe(QUESTS_CONFIG.targets[quest])
  })

  it('работает и для сейва без daily (создаёт по пути)', () => {
    const pet = hatchedPet(DEFAULT_CONFIG)
    const next = recordQuest(pet, 'pet', DEFAULT_CONFIG, NOW)
    expect(next.daily?.day).toBe(dayKey(NOW))
  })

  it('не мутирует исходное состояние', () => {
    const pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
    const before = structuredClone(pet)
    recordQuest(pet, 'feed', DEFAULT_CONFIG, NOW)
    expect(pet).toEqual(before)
  })
})

describe('claimReward', () => {
  const NOW = Date.UTC(2026, 9, 28, 10, 0, 0)

  function completeQuests(pet: ReturnType<typeof hatchedPet>, config: GameConfig, at: number = NOW) {
    const daily = pet.daily!
    let next = pet
    for (const q of daily.quests) {
      for (let k = 0; k < config.quests.targets[q]; k++) next = recordQuest(next, q, config, at)
    }
    return next
  }

  it('незаполненные задания — отказ not-ready', () => {
    const pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
    const result = claimReward(pet, DEFAULT_CONFIG)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-ready')
    expect(result.state.stats.happiness).toBe(pet.stats.happiness)
  })

  it('все задания полные — награда звёздочками и claimed, статы не тронуты', () => {
    // счастье выше остальных: раньше награда ушла бы сытости — теперь она в кошелёк
    let pet = ensureDaily(hatchedPet(DEFAULT_CONFIG, {}, { happiness: 90 }), DEFAULT_CONFIG, NOW)
    pet = completeQuests(pet, DEFAULT_CONFIG)
    const result = claimReward(pet, DEFAULT_CONFIG)
    expect(result.ok).toBe(true)
    expect(result.state.stars).toBe(pet.stars + DEFAULT_CONFIG.shop.questStars)
    expect(result.state.stats).toEqual(pet.stats)
    expect(result.state.daily?.claimed).toBe(true)
  })

  it('награда не сгорает: при полных статах звёздочки всё равно начисляются', () => {
    let pet = ensureDaily(
      hatchedPet(DEFAULT_CONFIG, {}, { fullness: 100, happiness: 100, energy: 100, cleanliness: 100 }),
      DEFAULT_CONFIG,
      NOW,
    )
    pet = completeQuests(pet, DEFAULT_CONFIG)
    const result = claimReward(pet, DEFAULT_CONFIG)
    expect(result.ok).toBe(true)
    expect(result.state.stars).toBe(pet.stars + DEFAULT_CONFIG.shop.questStars)
  })

  it('повторная награда в тот же день — отказ already-claimed', () => {
    let pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
    pet = completeQuests(pet, DEFAULT_CONFIG)
    const claimed = claimReward(pet, DEFAULT_CONFIG)
    const again = claimReward(claimed.state, DEFAULT_CONFIG)
    expect(again.ok).toBe(false)
    expect(again.reason).toBe('already-claimed')
  })

  it('в сейве без daily — отказ not-ready', () => {
    const result = claimReward(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG)
    expect(result.ok).toBe(false)
    expect(result.reason).toBe('not-ready')
  })

  it('новый день после награды — снова можно выполнить и забрать', () => {
    let pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
    pet = claimReward(completeQuests(pet, DEFAULT_CONFIG), DEFAULT_CONFIG).state
    const nextDay = Date.UTC(2026, 9, 29, 12, 0, 0)
    pet = ensureDaily(pet, DEFAULT_CONFIG, nextDay)
    // записи нового дня идут с меткой нового дня — иначе ensureDaily откатит день
    pet = completeQuests(pet, DEFAULT_CONFIG, nextDay)
    expect(claimReward(pet, DEFAULT_CONFIG).ok).toBe(true)
  })
})

describe('интеграция с makePet', () => {
  it('свежий питомец без daily', () => {
    expect(makePet(DEFAULT_CONFIG).daily).toBeNull()
  })

  it('прогресс новых типов считается по целям', () => {
    const NOW = Date.UTC(2026, 9, 28, 10, 0, 0)
    // проверяем каждый новый тип на подставленном дне: запись и цель — общая механика
    for (const q of ['gameOfDay', 'catchStar', 'shopVisit', 'sleep'] as QuestId[]) {
      let probe = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
      probe = { ...probe, daily: { ...probe.daily!, quests: [q, 'feed', 'wash'] } }
      for (let k = 0; k < QUESTS_CONFIG.targets[q] + 1; k++) probe = recordQuest(probe, q, DEFAULT_CONFIG, NOW)
      expect(probe.daily!.progress[0]).toBe(QUESTS_CONFIG.targets[q])
    }
  })

  it('сейв с новым пулом заданий переживает сериализацию', () => {
    const NOW = Date.UTC(2026, 9, 28, 10, 0, 0)
    let pet = ensureDaily(hatchedPet(DEFAULT_CONFIG), DEFAULT_CONFIG, NOW)
    pet = { ...pet, daily: { ...pet.daily!, quests: ['gameOfDay', 'catchStar', 'shopVisit'] } }
    const back = deserialize(serialize(pet), TEST_APPEARANCE)
    expect(back?.daily?.quests).toEqual(['gameOfDay', 'catchStar', 'shopVisit'])
  })
})
