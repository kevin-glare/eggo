import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG } from '../src/game/config'
import { claimSetReward, collectFind, findItemById, isRareFind, rollFind, setComplete, setItems } from '../src/game/collection'
import { hatchedPet } from './helpers'

const config = DEFAULT_CONFIG

function item(id: string) {
  const found = findItemById(config, id)
  if (!found) throw new Error(`в каталоге нет предмета ${id}`)
  return found
}

/** Питомец с альбомом: найденные предметы и наборы, награда за которые забрана. */
const withCollection = (found: string[], claimed: string[] = []) =>
  hatchedPet(config, { collection: { found, claimed } })

/** Детерминированный rng: линейный конгруэнтный, чтобы выборка не дрожала от запуска к запуску. */
function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

describe('каталог находок', () => {
  it('каждый набор непустой, предметы ссылаются на существующий набор, веса положительные', () => {
    const c = config.collection
    const setIds = new Set(c.sets.map((s) => s.id))
    for (const set of c.sets) expect(setItems(config, set.id).length, set.id).toBeGreaterThanOrEqual(2)
    for (const it of c.items) {
      if (!isRareFind(it)) expect(setIds.has(it.set!), it.id).toBe(true)
      expect(it.weight, it.id).toBeGreaterThan(0)
    }
  })

  it('редкие находки легче обычных — выпадают реже', () => {
    const commons = config.collection.items.filter((it) => !isRareFind(it)).map((it) => it.weight)
    const rares = config.collection.items.filter(isRareFind).map((it) => it.weight)
    expect(rares.length).toBeGreaterThan(0)
    expect(Math.max(...rares)).toBeLessThan(Math.min(...commons))
  })

  it('id уникальны: по ним живёт альбом в сейве', () => {
    const ids = config.collection.items.map((it) => it.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('rollFind', () => {
  it('разыгрывает по весам: ноль — первый предмет каталога, почти единица — последний', () => {
    const items = config.collection.items
    expect(rollFind(config, () => 0).id).toBe(items[0]!.id)
    expect(rollFind(config, () => 0.999999).id).toBe(items.at(-1)!.id)
  })

  it('доля редких в большой выборке соответствует их доле веса', () => {
    const c = config.collection
    const total = c.items.reduce((sum, it) => sum + it.weight, 0)
    const rareShare = c.items.filter(isRareFind).reduce((sum, it) => sum + it.weight, 0) / total
    const rand = seeded(2026)
    const n = 10_000
    let rare = 0
    for (let i = 0; i < n; i++) if (isRareFind(rollFind(config, rand))) rare++
    expect(rare / n).toBeGreaterThan(rareShare * 0.8)
    expect(rare / n).toBeLessThan(rareShare * 1.2)
  })
})

describe('collectFind', () => {
  it('новый предмет ложится в альбом', () => {
    const res = collectFind(hatchedPet(config), item('find-shell'), config)
    expect(res.duplicate).toBe(false)
    expect(res.setDone).toBeNull()
    expect(res.state.collection.found).toEqual(['find-shell'])
  })

  it('повторок превращается в звёздочки, альбом не меняется', () => {
    const pet = withCollection(['find-shell'])
    const res = collectFind(pet, item('find-shell'), config)
    expect(res.duplicate).toBe(true)
    expect(res.state.stars).toBe(pet.stars + config.collection.duplicateStars)
    expect(res.state.collection.found).toEqual(['find-shell'])
  })

  it('предмет, закрывающий последний пробел набора, отмечает набор собранным', () => {
    const set = config.collection.sets[0]!
    const [first, second, last] = setItems(config, set.id)
    const res = collectFind(withCollection([first!.id, second!.id]), last!, config)
    expect(res.setDone).toBe(set.id)
    expect(setComplete(res.state, config, set.id)).toBe(true)
    // пробел остался — набор не собран
    expect(collectFind(withCollection([first!.id]), second!, config).setDone).toBeNull()
  })

  it('редкая находка набора не собирает', () => {
    const rare = config.collection.items.find(isRareFind)!
    expect(collectFind(hatchedPet(config), rare, config).setDone).toBeNull()
  })

  it('не мутирует исходное состояние', () => {
    const pet = withCollection(['find-shell'])
    collectFind(pet, item('find-anchor'), config)
    collectFind(pet, item('find-shell'), config)
    expect(pet.collection.found).toEqual(['find-shell'])
    expect(pet.stars).toBe(0)
  })
})

describe('claimSetReward', () => {
  const setId = config.collection.sets[0]!.id
  const fullIds = setItems(config, setId).map((it) => it.id)

  it('собранный набор платит setStars и отмечается забранным', () => {
    const pet = withCollection(fullIds)
    const res = claimSetReward(pet, setId, config)
    expect(res.ok).toBe(true)
    expect(res.state.stars).toBe(pet.stars + config.collection.setStars)
    expect(res.state.collection.claimed).toEqual([setId])
    expect(res.state.collection.found).toEqual(fullIds)
  })

  it('не собран — отказ not-complete', () => {
    const pet = withCollection(fullIds.slice(1))
    const res = claimSetReward(pet, setId, config)
    expect(res).toMatchObject({ ok: false, reason: 'not-complete' })
    expect(res.state).toBe(pet)
  })

  it('уже забран — отказ already-claimed', () => {
    const pet = withCollection(fullIds, [setId])
    expect(claimSetReward(pet, setId, config)).toMatchObject({ ok: false, reason: 'already-claimed' })
  })

  it('неизвестный набор — отказ unknown-set', () => {
    expect(claimSetReward(hatchedPet(config), 'attic', config)).toMatchObject({ ok: false, reason: 'unknown-set' })
  })
})
