import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, DAY, HOUR, MINUTE, type GameConfig } from '../src/game/config'
import { isQuietHour, pendingNotifications, userLocalHour, type SentNotifications } from '../src/game/notifications'
import { hatchedPet, makePet } from './helpers'

const config = DEFAULT_CONFIG
const NOW = 100 * HOUR // произвольная точка «сейчас»
const DAY_HOUR = 14 // день: тихие часы не вмешиваются в старые сценарии

/** Отметка «взросление уже поздравляли» — воркер ставит её при включении пушей. */
const GROWN_SEEN: SentNotifications = { 'grown:baby': 1 }

describe('pendingNotifications — инструкция «что делать»', () => {
  /** Собрать по одному пушу каждого вида и проверить, что все несут инструкцию. */
  it('каждый пуш объясняет, что делать игроку', () => {
    const texts: string[] = []
    // беда по шкалам и болезнь
    texts.push(...pendingNotifications(hatchedPet(config, {}, { fullness: 20 }), NOW, config, NOW - HOUR, {}, DAY_HOUR).map((n) => n.text))
    texts.push(...pendingNotifications(hatchedPet(config, { sick: true }), NOW, config, NOW - 7 * HOUR, { critical: NOW - 7 * HOUR }, DAY_HOUR).map((n) => n.text))
    // взросление, выспался, пора спать, скучаем
    texts.push(...pendingNotifications(hatchedPet(config, { stage: 'teen' }), NOW, config, NOW - HOUR, {}, DAY_HOUR).map((n) => n.text))
    texts.push(...pendingNotifications(hatchedPet(config, { sleeping: true }, { energy: 100 }), NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR).map((n) => n.text))
    texts.push(...pendingNotifications(hatchedPet(config, {}, { energy: 30 }), NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR).map((n) => n.text))
    texts.push(...pendingNotifications(hatchedPet(config), NOW, config, NOW - 30 * HOUR, GROWN_SEEN, DAY_HOUR).map((n) => n.text))
    expect(texts.length).toBeGreaterThanOrEqual(6)
    for (const text of texts) {
      expect(text).toContain('Что делать:')
      // инструкция стоит во второй строке, после пустой строки
      expect(text.split('\n\n').length).toBeGreaterThanOrEqual(2)
    }
  })

  it('беде по шкалам соответствуют действия тех же кнопок', () => {
    const pet = hatchedPet(config, {}, { fullness: 20, happiness: 20, cleanliness: 20 })
    const text = pendingNotifications(pet, NOW, config, NOW - HOUR, {}, DAY_HOUR)[0]?.text ?? ''
    expect(text).toContain('покорми')
    expect(text).toContain('поиграй')
    expect(text).toContain('помой')
  })

  it('выспавшемуся подсказана кнопка «Разбудить», сонному — «Спать»', () => {
    const slept = pendingNotifications(hatchedPet(config, { sleeping: true }, { energy: 100 }), NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)[0]?.text ?? ''
    expect(slept).toContain('«Разбудить»')
    const sleepy = pendingNotifications(hatchedPet(config, {}, { energy: 30 }), NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)[0]?.text ?? ''
    expect(sleepy).toContain('«Спать»')
  })
})

describe('pendingNotifications — «награда дня»', () => {
  const EVENING = DEFAULT_CONFIG.notifications.dailyReminderHour ?? 19
  /** Задания дня (цели 3 / 2 / 2) с прогрессом; награда не забрана. */
  const withDaily = (progress: number[], claimed = false) =>
    hatchedPet(config, { daily: { day: '1970-01-05', quests: ['feed', 'play', 'wash'], progress, claimed } })
  const SEEN: SentNotifications = { 'grown:baby': 1 }
  const reminder = (pet: ReturnType<typeof hatchedPet>, hour: number, lastSeenAt = NOW - HOUR, sent: SentNotifications = SEEN) =>
    pendingNotifications(pet, NOW, config, lastSeenAt, sent, hour).find((n) => n.kind === 'dailyQuests') ?? null

  it('не выполнены — сколько осталось, что сгорит и что делать', () => {
    const push = reminder(withDaily([3, 1, 0]), EVENING)
    expect(push?.text).toContain('осталось 2 задания')
    expect(push?.text).toContain(`${config.shop.questStars}⭐`)
    expect(push?.text).toContain('Что делать:')
    expect(reminder(withDaily([3, 2, 0]), EVENING)?.text).toContain('осталось 1 задание')
  })

  it('выполнены, но не забраны — зовём забирать кнопкой панели', () => {
    const push = reminder(withDaily([3, 2, 2]), EVENING)
    expect(push?.text).toContain('Задания дня выполнены')
    expect(push?.text).toContain('«Забрать»')
  })

  it('забрана — молчим; дня ещё нет или питомец не назван — тоже', () => {
    expect(reminder(withDaily([3, 2, 2], true), EVENING)).toBeNull()
    expect(reminder(hatchedPet(config, { daily: null }), EVENING)).toBeNull()
    expect(reminder(hatchedPet(config, { name: null, daily: withDaily([0, 0, 0]).daily }), EVENING)).toBeNull()
  })

  it('окно: с вечернего часа и до тихих часов', () => {
    const pet = withDaily([0, 0, 0])
    expect(reminder(pet, EVENING - 1)).toBeNull()
    expect(reminder(pet, EVENING)).not.toBeNull()
    expect(reminder(pet, config.notifications.quietHours.from)).toBeNull()
  })

  it('игрок в приложении — молчим: он всё видит сам', () => {
    expect(reminder(withDaily([0, 0, 0]), EVENING, NOW - MINUTE)).toBeNull()
  })

  it('не чаще одного за вечер: пауза больше окна и меньше суток', () => {
    const pet = withDaily([0, 0, 0])
    const cooldown = config.notifications.dailyReminderCooldownMs
    // крон дрогнул раньше суток — напоминание всё равно уходит первым слотом вечера
    expect(cooldown).toBeLessThan(DAY)
    expect(cooldown).toBeGreaterThan((config.notifications.quietHours.from - EVENING) * HOUR)
    expect(reminder(pet, EVENING, NOW - HOUR, { ...SEEN, dailyQuests: NOW - cooldown + MINUTE })).toBeNull()
    expect(reminder(pet, EVENING, NOW - HOUR, { ...SEEN, dailyQuests: NOW - cooldown })).not.toBeNull()
  })

  it('выключено: null в конфиге', () => {
    const off: GameConfig = { ...config, notifications: { ...config.notifications, dailyReminderHour: null } }
    const list = pendingNotifications(withDaily([0, 0, 0]), NOW, off, NOW - HOUR, SEEN, EVENING)
    expect(list.some((n) => n.kind === 'dailyQuests')).toBe(false)
  })

  it('самое последнее по важности — после «скучаем»', () => {
    const list = pendingNotifications(withDaily([0, 0, 0]), NOW, config, NOW - 30 * HOUR, SEEN, EVENING)
    expect(list.some((n) => n.kind === 'missYou')).toBe(true)
    expect(list.at(-1)?.kind).toBe('dailyQuests')
  })
})

describe('pendingNotifications — «питомец в беде»', () => {
  it('критическая шкала → пуш с причиной', () => {
    const pet = hatchedPet(config, {}, { fullness: 20 })
    const list = pendingNotifications(pet, NOW, config, NOW - HOUR, {}, DAY_HOUR)
    expect(list[0]?.kind).toBe('critical')
    expect(list[0]?.text).toContain('голодает')
  })

  it('болезнь упомянута в тексте даже при низких шкалах', () => {
    const pet = hatchedPet(config, { sick: true }, { fullness: 20 })
    const list = pendingNotifications(pet, NOW, config, NOW - HOUR, {}, DAY_HOUR)
    expect(list[0]?.kind).toBe('critical')
    expect(list[0]?.text).toContain('заболел')
  })

  it('все шкалы в порядке → уведомлений нет', () => {
    const pet = hatchedPet(config)
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('кулдаун 6 часов: раньше молчим, позже повторяем', () => {
    const pet = hatchedPet(config, {}, { fullness: 20 })
    const recently: SentNotifications = { ...GROWN_SEEN, critical: NOW - 5 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, recently, DAY_HOUR)).toEqual([])
    const longAgo: SentNotifications = { ...GROWN_SEEN, critical: NOW - 7 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, longAgo, DAY_HOUR)[0]?.kind).toBe('critical')
  })
})

describe('pendingNotifications — спящий питомец в беде', () => {
  it('спящий голодный: инструкция начинается с будильника', () => {
    const pet = hatchedPet(config, { sleeping: true }, { fullness: 20 })
    const list = pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)
    expect(list[0]?.kind).toBe('critical')
    expect(list[0]?.text).toContain('спит')
    expect(list[0]?.text).toContain('«Разбудить»')
    expect(list[0]?.text).toContain('покорми')
  })

  it('спящий грустный: будильник перед мини-игрой', () => {
    const pet = hatchedPet(config, { sleeping: true }, { happiness: 20 })
    const text = pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)[0]?.text ?? ''
    expect(text).toContain('«Разбудить»')
    expect(text).toContain('поиграй')
  })

  it('спящий вымотался — бедой не считаем: сон сам восстанавливает энергию', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 20 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('спящий больной: сначала будильник, потом уход', () => {
    const pet = hatchedPet(config, { sick: true, sleeping: true })
    const text = pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)[0]?.text ?? ''
    expect(text).toContain('«Разбудить»')
    expect(text).toContain('выздоровеет')
  })

  it('спящий голодный с полной энергией: беда с будильником важнее «выспался»', () => {
    const pet = hatchedPet(config, { sleeping: true }, { fullness: 20, energy: 100 })
    const list = pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)
    expect(list[0]?.kind).toBe('critical')
    expect(list[0]?.text).toContain('«Разбудить»')
    expect(list[0]?.text).not.toContain('выспался')
  })

  it('«скучаем» про спящего тоже начинается с будильника', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 50 })
    const list = pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, GROWN_SEEN, DAY_HOUR)
    expect(list[0]?.kind).toBe('missYou')
    expect(list[0]?.text).toContain('«Разбудить»')
  })
})

describe('pendingNotifications — «взросление»', () => {
  it('стадия без отметки → поздравление с названием стадии', () => {
    const pet = hatchedPet(config, { stage: 'teen' })
    const first = pendingNotifications(pet, NOW, config, NOW - HOUR, {}, DAY_HOUR)
    expect(first[0]?.kind).toBe('grown:teen')
    expect(first[0]?.text).toContain('подросток')
  })

  it('отметка о стадии стоит навсегда — повторов нет', () => {
    const pet = hatchedPet(config, { stage: 'teen' })
    const sent: SentNotifications = { 'grown:teen': NOW - 100 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, sent, DAY_HOUR)).toEqual([])
  })

  it('яйцо не поздравляем', () => {
    const egg = makePet(config)
    expect(pendingNotifications(egg, NOW, config, NOW - HOUR, {}, DAY_HOUR)).toEqual([])
  })
})

describe('pendingNotifications — «скучаем»', () => {
  it('игрока не видно больше суток → пуш', () => {
    const pet = hatchedPet(config)
    const list = pendingNotifications(pet, NOW, config, NOW - 25 * HOUR, GROWN_SEEN, DAY_HOUR)
    expect(list[0]?.kind).toBe('missYou')
    expect(list[0]?.text).toContain('скучает')
  })

  it('меньше суток → молчим', () => {
    const pet = hatchedPet(config)
    expect(pendingNotifications(pet, NOW, config, NOW - 23 * HOUR, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('повтор не чаще раза в сутки', () => {
    const pet = hatchedPet(config)
    expect(pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, { ...GROWN_SEEN, missYou: NOW - 23 * HOUR }, DAY_HOUR)).toEqual([])
    expect(pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, { ...GROWN_SEEN, missYou: NOW - 25 * HOUR }, DAY_HOUR)[0]?.kind).toBe('missYou')
  })
})

describe('pendingNotifications — «выспался»', () => {
  it('спит с полной энергией → зовём будить', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 100 })
    const list = pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)
    expect(list[0]?.kind).toBe('slept')
    expect(list[0]?.text).toContain('выспался')
  })

  it('энергия ещё не добралась до ста — молчим', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 90 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('бодрствующему «выспался» не нужен', () => {
    const pet = hatchedPet(config, {}, { energy: 100 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('кулдаун 12 часов: питомец спит с полной энергией, без него пуш ушёл бы каждый час', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 100 })
    const recent: SentNotifications = { ...GROWN_SEEN, slept: NOW - 11 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, recent, DAY_HOUR)).toEqual([])
    const old: SentNotifications = { ...GROWN_SEEN, slept: NOW - 13 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, old, DAY_HOUR)[0]?.kind).toBe('slept')
  })

  it('ночью придерживаем до утра — будить питомца в 3 ночи странно', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 100 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, 3)[0]?.delivery).toBe('hold')
  })
})

describe('pendingNotifications — «пора спать»', () => {
  it('энергия ниже мягкого порога, но ещё не беда → намёк уложить', () => {
    const pet = hatchedPet(config, {}, { energy: 30 })
    const list = pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)
    expect(list[0]?.kind).toBe('sleepy')
    expect(list[0]?.text).toContain('спать')
  })

  it('энергия выше порога — молчим', () => {
    const pet = hatchedPet(config, {}, { energy: 45 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('питомец в беде — мягкий намёк не дублируем', () => {
    const pet = hatchedPet(config, {}, { energy: 30, fullness: 20 })
    const kinds = pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR).map((n) => n.kind)
    expect(kinds).toEqual(['critical'])
  })

  it('болезнь глушит намёк, даже когда critical на кулдауне', () => {
    const pet = hatchedPet(config, { sick: true }, { energy: 30 })
    const recentCritical: SentNotifications = { ...GROWN_SEEN, critical: NOW - HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, recentCritical, DAY_HOUR)).toEqual([])
  })

  it('спящему «пора спать» не нужно', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 30 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('кулдаун 12 часов', () => {
    const pet = hatchedPet(config, {}, { energy: 30 })
    const recent: SentNotifications = { ...GROWN_SEEN, sleepy: NOW - 11 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, recent, DAY_HOUR)).toEqual([])
  })

  it('ночью уходит молча: не будим игрока, но и не теряем', () => {
    const pet = hatchedPet(config, {}, { energy: 30 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, GROWN_SEEN, 3)[0]?.delivery).toBe('silent')
  })
})

describe('pendingNotifications — свежая активность игрока', () => {
  it('игрок был в приложении 5 минут назад: «выспался» не уходит — он сам это видит', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 100 })
    expect(pendingNotifications(pet, NOW, config, NOW - 5 * MINUTE, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('игрок был в приложении 5 минут назад: «пора спать» не уходит', () => {
    const pet = hatchedPet(config, {}, { energy: 30 })
    expect(pendingNotifications(pet, NOW, config, NOW - 5 * MINUTE, GROWN_SEEN, DAY_HOUR)).toEqual([])
  })

  it('беда кричит даже при свежей активности', () => {
    const pet = hatchedPet(config, {}, { fullness: 20 })
    expect(pendingNotifications(pet, NOW, config, NOW - 5 * MINUTE, GROWN_SEEN, DAY_HOUR)[0]?.kind).toBe('critical')
  })

  it('активность старше окна — несрочные пуши снова работают', () => {
    const pet = hatchedPet(config, { sleeping: true }, { energy: 100 })
    expect(pendingNotifications(pet, NOW, config, NOW - 15 * MINUTE, GROWN_SEEN, DAY_HOUR)[0]?.kind).toBe('slept')
  })
})

describe('pendingNotifications — приоритеты и имя', () => {
  it('беда важнее взросления, взросление важнее «скучаем»', () => {
    const pet = hatchedPet(config, { stage: 'adult' }, { fullness: 10 })
    const kinds = pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, {}, DAY_HOUR).map((n) => n.kind)
    expect(kinds).toEqual(['critical', 'grown:adult', 'missYou'])
  })

  it('про сон важнее «скучаем»: и «выспался», и «пора спать» идут перед ним', () => {
    const sleeping = hatchedPet(config, { sleeping: true }, { energy: 100 })
    expect(pendingNotifications(sleeping, NOW, config, NOW - 30 * HOUR, GROWN_SEEN, DAY_HOUR).map((n) => n.kind)).toEqual([
      'slept',
      'missYou',
    ])
    const awake = hatchedPet(config, {}, { energy: 30 })
    expect(pendingNotifications(awake, NOW, config, NOW - 30 * HOUR, GROWN_SEEN, DAY_HOUR).map((n) => n.kind)).toEqual([
      'sleepy',
      'missYou',
    ])
  })

  it('безымянному питомцу пишем «Питомец»', () => {
    const pet = hatchedPet(config, { name: null }, { fullness: 10 })
    expect(pendingNotifications(pet, NOW, config, NOW - HOUR, {}, DAY_HOUR)[0]?.text).toContain('Питомец')
  })
})

describe('тихие часы — не будим игрока (окно 22–9)', () => {
  it('окно переходит через полночь: 21 ещё день, 22–8 ночь, 9 уже утро', () => {
    expect(isQuietHour(21, config)).toBe(false)
    for (const hour of [22, 23, 0, 3, 8]) expect(isQuietHour(hour, config)).toBe(true)
    expect(isQuietHour(9, config)).toBe(false)
  })

  it('окно без перехода через полночь работает как обычный интервал', () => {
    const lateNight = { ...config, notifications: { ...config.notifications, quietHours: { from: 1, to: 6 } } }
    expect(isQuietHour(2, lateNight)).toBe(true)
    expect(isQuietHour(6, lateNight)).toBe(false)
    expect(isQuietHour(23, lateNight)).toBe(false)
  })

  it('ночью «в беде» уходит молча, взросление и «скучаем» придерживаются до утра', () => {
    const pet = hatchedPet(config, { stage: 'adult' }, { fullness: 10 })
    const list = pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, {}, 3)
    const byKind = Object.fromEntries(list.map((n) => [n.kind, n.delivery]))
    expect(byKind['critical']).toBe('silent')
    expect(byKind['grown:adult']).toBe('hold')
    expect(byKind['missYou']).toBe('hold')
  })

  it('днём всё уходит громко', () => {
    const pet = hatchedPet(config, { stage: 'adult' }, { fullness: 10 })
    const list = pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, {}, DAY_HOUR)
    expect(list.map((n) => n.delivery)).toEqual(['now', 'now', 'now'])
  })

  it('userLocalHour: смещение к востоку от UTC, через полночь заворачивает', () => {
    const tenUtc = 10 * HOUR // 10:00 UTC
    expect(userLocalHour(tenUtc, 0)).toBe(10)
    expect(userLocalHour(tenUtc, 180)).toBe(13) // Москва
    expect(userLocalHour(tenUtc, -300)).toBe(5) // Нью-Йорк (UTC−5)
    expect(userLocalHour(23 * HOUR, 180)).toBe(2) // 23:00 UTC + 3 часа
  })
})

describe('pendingNotifications — уход после недели без визита', () => {
  it('ушедшему — только прощание: ни беды, ни сна, ни «скучаем»', () => {
    const pet = hatchedPet(config, { ranAwayAt: NOW - HOUR }, { fullness: 10, energy: 10 })
    const kinds = pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, {}, DAY_HOUR).map((n) => n.kind)
    expect(kinds).toEqual([`ranAway:${pet.createdAt}`])
  })

  it('прощание отправлено — не повторяется никогда: оно одно на питомца', () => {
    const pet = hatchedPet(config, { ranAwayAt: NOW - HOUR })
    const sent: SentNotifications = { ...GROWN_SEEN, [`ranAway:${pet.createdAt}`]: NOW - 2 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, sent, DAY_HOUR)).toEqual([])
  })

  it('прощание нового питомца (другой createdAt) не глушится старой отметкой', () => {
    const pet = hatchedPet(config, { ranAwayAt: NOW - HOUR, createdAt: 5 * DAY })
    const sent: SentNotifications = { ...GROWN_SEEN, 'ranAway:0': NOW - 2 * HOUR }
    expect(pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, sent, DAY_HOUR)[0]?.kind).toBe(`ranAway:${pet.createdAt}`)
  })

  it('прощание подсказывает начать заново', () => {
    const pet = hatchedPet(config, { ranAwayAt: NOW - HOUR })
    const text = pendingNotifications(pet, NOW, config, NOW - 30 * HOUR, {}, DAY_HOUR)[0]?.text ?? ''
    expect(text).toContain('ушёл')
    expect(text).toContain('яйцо')
  })

  it('5-й день без визита → первое предупреждение', () => {
    const pet = hatchedPet(config)
    const lastSeen = NOW - (config.runaway.warnAfterMs + HOUR)
    const list = pendingNotifications(pet, NOW, config, lastSeen, GROWN_SEEN, DAY_HOUR)
    expect(list[0]?.kind).toBe(`leaveWarn:${lastSeen}`)
    expect(list[0]?.text).toContain('уйдёт')
  })

  it('6-й день → оба предупреждения и «скучаем» за ними', () => {
    const pet = hatchedPet(config)
    const lastSeen = NOW - (config.runaway.finalWarnAfterMs + HOUR)
    const kinds = pendingNotifications(pet, NOW, config, lastSeen, GROWN_SEEN, DAY_HOUR).map((n) => n.kind)
    expect(kinds).toEqual([`leaveWarn:${lastSeen}`, `leaveWarnFinal:${lastSeen}`, 'missYou'])
  })

  it('раньше порога предупреждений нет', () => {
    const pet = hatchedPet(config)
    const kinds = pendingNotifications(pet, NOW, config, NOW - (config.runaway.warnAfterMs - HOUR), GROWN_SEEN, DAY_HOUR).map((n) => n.kind)
    expect(kinds.some((k) => k.startsWith('leave'))).toBe(false)
  })

  it('отметка предупреждения живёт в ключе разлуки: новый визит перезаводит ключ', () => {
    const pet = hatchedPet(config)
    const oldAbsence = NOW - (config.runaway.warnAfterMs + 2 * HOUR)
    const newAbsence = NOW - (config.runaway.warnAfterMs + HOUR)
    const sent: SentNotifications = { ...GROWN_SEEN, [`leaveWarn:${oldAbsence}`]: oldAbsence }
    // та же разлука — предупреждение уже отправляли
    expect(pendingNotifications(pet, NOW, config, oldAbsence, sent, DAY_HOUR)[0]?.kind).toBe('missYou')
    // после визита началась новая разлука — предупреждение приходит снова
    expect(pendingNotifications(pet, NOW, config, newAbsence, sent, DAY_HOUR)[0]?.kind).toBe(`leaveWarn:${newAbsence}`)
  })

  it('свежая активность игрока глушит предупреждения', () => {
    const pet = hatchedPet(config)
    const kinds = pendingNotifications(pet, NOW, config, NOW - 5 * MINUTE, GROWN_SEEN, DAY_HOUR).map((n) => n.kind)
    expect(kinds.some((k) => k.startsWith('leave'))).toBe(false)
  })

  it('ночью предупреждение и прощание придерживаются до утра', () => {
    const lastSeen = NOW - (config.runaway.warnAfterMs + HOUR)
    const warn = pendingNotifications(hatchedPet(config), NOW, config, lastSeen, GROWN_SEEN, 3)[0]
    expect(warn?.delivery).toBe('hold')
    const farewell = pendingNotifications(hatchedPet(config, { ranAwayAt: NOW - HOUR }), NOW, config, NOW - 30 * HOUR, {}, 3)[0]
    expect(farewell?.delivery).toBe('hold')
  })
})
