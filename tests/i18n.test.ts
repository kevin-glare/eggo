import { describe, expect, it } from 'vitest'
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
