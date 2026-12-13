import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/game/config'
import { detectLang } from '../src/ui/i18n'
import { en } from '../src/ui/strings/en'
import { ru } from '../src/ui/strings/ru'

describe('syncStatus — строка состояния синка в меню', () => {
  it('ещё не соединились, всё хорошо, нет связи — состояния различимы', () => {
    expect(ru.syncStatus(null, null, null)).toBe('☁️ Синк: соединяемся…')
    expect(ru.syncStatus(1_000, null, null)).toBe('☁️ Синк: только что')
    expect(ru.syncStatus(30_000, null, null)).toBe('☁️ Синк: 30 с назад')
    expect(ru.syncStatus(120_000, 90_000, 5_000)).toBe('☁️ Синк: нет связи 1 мин · идёт через облако')
    expect(ru.syncStatus(3_600_000, 7_200_000, null)).toBe('☁️ Синк: нет связи 2 ч')
  })

  it('английский повторяет форму', () => {
    expect(en.syncStatus(30_000, null, null)).toBe('☁️ Sync: 30s ago')
    expect(en.syncStatus(120_000, 90_000, 5_000)).toBe('☁️ Sync: offline 1 min · via cloud')
  })
})

describe('detectLang — язык по локали устройства', () => {
  it('языки СНГ и пост-советского пространства — русский', () => {
    const cis = ['ru', 'uk', 'be', 'kk', 'uz', 'ky', 'tg', 'tk', 'az', 'hy', 'ka', 'mo']
    for (const code of cis) {
      expect(detectLang(code), code).toBe('ru')
    }
  })

  it('региональные коды разбираются до базового языка', () => {
    expect(detectLang('ru-RU')).toBe('ru')
    expect(detectLang('ru_RU')).toBe('ru')
    expect(detectLang('uk-UA')).toBe('ru')
    expect(detectLang('en-US')).toBe('en')
  })

  it('остальные языки — английский', () => {
    expect(detectLang('en')).toBe('en')
    expect(detectLang('de-DE')).toBe('en')
    expect(detectLang('fr')).toBe('en')
    expect(detectLang('es-419')).toBe('en')
    expect(detectLang('pl')).toBe('en')
  })

  it('нет или пустая локаль — английский по умолчанию', () => {
    expect(detectLang(null)).toBe('en')
    expect(detectLang(undefined)).toBe('en')
    expect(detectLang('')).toBe('en')
  })
})

describe('магазин — у каждой карточки есть текст в обоих словарях', () => {
  // tsc не ловит пропуски: shopItem объявлен как Record<string, …>
  const dictionaries: [string, typeof ru][] = [
    ['ru', ru],
    ['en', en],
  ]

  it('id товаров уникальны: по ним ключуются сейвы, слоты и словари', () => {
    const ids = DEFAULT_CONFIG.shop.items.map((it) => it.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('у аксессуара и декора есть название и описание', () => {
    for (const [lang, str] of dictionaries) {
      for (const item of DEFAULT_CONFIG.shop.items) {
        if (item.kind === 'dish') continue
        const where = `${lang} ${item.id}`
        expect(str.shopItem[item.id]?.title, where).toBeTruthy()
        expect(str.shopItem[item.id]?.desc, where).toBeTruthy()
      }
    }
  })

  it('у блюда есть название и описание пользы в обоих словарях, бонус — в конфиге', () => {
    for (const [lang, str] of dictionaries) {
      for (const item of DEFAULT_CONFIG.shop.items) {
        if (item.kind !== 'dish') continue
        const where = `${lang} ${item.id}`
        expect(item.bonusPerFood, where).toBeGreaterThan(0)
        expect(str.shopItem[item.id]?.title, where).toBeTruthy()
        expect(str.dishBonusDesc(item.bonusPerFood ?? 0), where).toContain(`+${item.bonusPerFood}`)
      }
    }
  })

  it('у каждого помощника есть название и описание', () => {
    for (const [lang, str] of dictionaries) {
      for (const [id, svc] of Object.entries(str.svc)) {
        expect(svc.title, `${lang} ${id}`).toBeTruthy()
        expect(svc.desc, `${lang} ${id}`).toBeTruthy()
      }
    }
  })
})
