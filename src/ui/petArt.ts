import type {
  ArmKind,
  BodyShape,
  EarKind,
  EyeKind,
  LegKind,
  NoseKind,
  PaletteKind,
  PetAppearance,
} from '../game/appearance'
import type { Mood, Stage } from '../game/types'
import type { DirtLevel } from './dirt'

/**
 * Отрисовка питомца: мягкие градиентные тела, светящийся характер.
 * Питомец — источник света сцены: его свечение зависит от настроения
 * (настроением управляет PetCanvas через gsap-твины PetVisualState).
 * Внешность («гены») приходит из game/appearance — здесь только рисование.
 */

export const SCENE_W = 390
export const SCENE_H = 420
export const GROUND_Y = 348

export interface PetPalette {
  bodyLight: string
  bodyMid: string
  bodyShade: string
  outline: string
  blush: string
}

/** Палитры тел: каждая — семья светлый/средний/тёмный + контур и румянец. */
export const PET_PALETTES: Record<PaletteKind, PetPalette> = {
  sunny: { bodyLight: '#ffe9a8', bodyMid: '#ffd76a', bodyShade: '#e8a63d', outline: '#8a5a1f', blush: '#ff9d8a' },
  mint: { bodyLight: '#d9f7e3', bodyMid: '#8fe0b0', bodyShade: '#4ba97a', outline: '#2f6b4c', blush: '#ff9d8a' },
  pink: { bodyLight: '#ffe3ee', bodyMid: '#ffb0ce', bodyShade: '#e87fa6', outline: '#a04d6e', blush: '#ff7d9c' },
  sky: { bodyLight: '#dff1ff', bodyMid: '#a3d7fa', bodyShade: '#5fa8e0', outline: '#35688f', blush: '#ff9d8a' },
  lavender: { bodyLight: '#eee6ff', bodyMid: '#c9b3f2', bodyShade: '#9a7fd4', outline: '#62509a', blush: '#ff9d8a' },
  peach: { bodyLight: '#ffead6', bodyMid: '#ffcda3', bodyShade: '#f0a46a', outline: '#9c5f2e', blush: '#ff8fae' },
  choco: { bodyLight: '#f5dcc3', bodyMid: '#d8a26e', bodyShade: '#a5703f', outline: '#6b4226', blush: '#ff8f7a' },
  night: { bodyLight: '#c7cede', bodyMid: '#97a1c4', bodyShade: '#646e96', outline: '#3a4166', blush: '#ff9d8a' },
  berry: { bodyLight: '#ffd9ec', bodyMid: '#f79cd0', bodyShade: '#c962a4', outline: '#8a3d6e', blush: '#ff6f9c' },
  kiwi: { bodyLight: '#eef9d0', bodyMid: '#cdee83', bodyShade: '#93c246', outline: '#5c7f2a', blush: '#ff9d8a' },
}

/**
 * Скорлупа одна на всех: яйцо не выдаёт палитру будущего питомца,
 * иначе цвет можно перебрасывать, удаляя сейв до вылупления.
 */
const EGG_PALETTE: PetPalette = {
  bodyLight: '#fffef7',
  bodyMid: '#f6efdc',
  bodyShade: '#e3d5b4',
  outline: '#96835f',
  blush: '#f3b8a0',
}

/** Цвета, общие для всех палитр: лицо, слюни, капли, росток. */
const INK = {
  iris: '#4a3728',
  pupil: '#2c2118',
  white: '#fffdf6',
  mouth: '#a34d33',
  tongue: '#ff8f7a',
  drop: '#8fd3ff',
  sprout: '#9ec97f',
} as const

/** Цвета аксессуаров: общие для всех палитр тел, контур у каждого свой. */
const GEAR = {
  capLight: '#6aa3f0',
  cap: '#3f7bd9',
  capDark: '#2a5cae',
  scarf: '#e2493f',
  scarfLight: '#f47b6e',
  scarfDark: '#b9342e',
  scarfStripe: 'rgba(255, 224, 205, 0.5)',
  goldLight: '#ffe59a',
  gold: '#f2c14e',
  goldDark: '#c98a24',
  gem: '#e0483e',
  gemBlue: '#5aa2f0',
  glass: '#2b2135',
} as const

/** Анимируемые параметры существа — их твинит GSAP, читает рендер-цикл. */
export interface PetVisualState {
  squash: number
  bob: number
  jumpY: number
  blink: number
  glowMul: number
  glowAlpha: number
  glowRGB: { r: number; g: number; b: number }
  tilt: number
  hatchPop: number
  /** наклон к еде во время укуса (действие «покормить») */
  lean: number
  /** вихляние во время купания */
  wiggle: number
  /** 0..1 — насколько заметно рисовать грязь; твинится при изменении чистоты */
  dirtAlpha: number
  /** смещение по лугу от центра (px); твинит машина блуждания в PetCanvas */
  wanderX: number
  /** 0..1 — открытый рот (ловит еду в кормлении-ловле) */
  mouthOpen: number
  /** 0..1 — уши прижаты (грусть, вялость после объедения) */
  earDroop: number
  /** румянец: 1 — обычный, выше — восторг */
  blushAlpha: number
  /** 0..1 — головокружение: звёзды над головой (ловил несъедобное) */
  dizzy: number
}

export function createVisualState(): PetVisualState {
  return {
    squash: 1,
    bob: 0,
    jumpY: 0,
    blink: 0,
    glowMul: 1,
    glowAlpha: 0.36,
    glowRGB: { r: 255, g: 214, b: 120 },
    tilt: 0,
    hatchPop: 1,
    lean: 0,
    wiggle: 0,
    dirtAlpha: 0,
    wanderX: 0,
    mouthOpen: 0,
    earDroop: 0,
    blushAlpha: 1,
    dizzy: 0,
  }
}

interface Dims {
  rx: number
  ry: number
  eyeR: number
  eyeDX: number
  eyeDY: number
  mouthY: number
  blushDX: number
  blushY: number
  earLen: number
  earW: number
  feetDX: number
}

const BABY: Dims = {
  rx: 50, ry: 46, eyeR: 10.5, eyeDX: 19, eyeDY: -14, mouthY: 16,
  blushDX: 29, blushY: 8, earLen: 12, earW: 7, feetDX: 17,
}

const ADULT: Dims = {
  rx: 61, ry: 55, eyeR: 11.5, eyeDX: 24, eyeDY: -16, mouthY: 20,
  blushDX: 35, blushY: 11, earLen: 26, earW: 10, feetDX: 22,
}

/** Форма тела — множители пропорций: шире/ниже, уже/выше, размер животика. */
const BODY_SHAPE_SCALE: Record<BodyShape, { rx: number; ry: number; belly: number }> = {
  round: { rx: 1, ry: 1, belly: 1 },
  pear: { rx: 1.12, ry: 0.94, belly: 1.3 },
  tall: { rx: 0.88, ry: 1.12, belly: 0.85 },
}

/** Высота рисунка питомца от точки опоры до макушки в единицах сцены — чтобы бейдж (PetBadge) мог отцентровать его по вертикали. */
export function petBodyHeight(stage: Stage, body: BodyShape): number {
  if (stage === 'egg') return 104
  const d = stage === 'adult' ? ADULT : BABY
  return d.ry * 2 * BODY_SHAPE_SCALE[body].ry
}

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

/** Зерно из «генов»: у одинаковых питомцев одинаковые пятнышки, кадр в кадр — без мерцания. */
function appearanceSeed(look: PetAppearance): number {
  const genes = look.body + look.ears + look.eyes + look.nose + look.arms + look.legs + look.palette
  let h = 2166136261
  for (let i = 0; i < genes.length; i++) {
    h ^= genes.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// крапинки яйца: детерминированные, чтобы не мерцали между кадрами
const EGG_SPECKLES: { dx: number; dy: number; r: number }[] = (() => {
  const rand = mulberry32(42)
  return Array.from({ length: 14 }, () => {
    const ang = rand() * Math.PI * 2
    const rad = Math.sqrt(rand()) * 0.8
    return { dx: Math.cos(ang) * rad * 34, dy: Math.sin(ang) * rad * 44, r: 1.6 + rand() * 1.8 }
  })
})()

export function drawPet(
  ctx: CanvasRenderingContext2D,
  stage: Stage,
  mood: Mood,
  look: PetAppearance,
  v: PetVisualState,
  tMs: number,
  eggProgress: number,
  dirtLevel: DirtLevel = 0,
  accessories: string[] = [],
): void {
  const cx = SCENE_W / 2 + v.wanderX
  const bob = v.bob + v.jumpY
  const palette = PET_PALETTES[look.palette]

  // мягкая тень контакта: плотный центр, растушёванный край; в прыжке уменьшается
  const shadowScale = Math.max(0.45, 1 + v.jumpY / 120)
  const sw = 52 * shadowScale * v.hatchPop
  const shh = 10 * shadowScale
  ctx.save()
  ctx.translate(cx, GROUND_Y + 6)
  ctx.scale(1, shh / sw)
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, sw)
  shadow.addColorStop(0, 'rgba(12, 6, 24, 0.42)')
  shadow.addColorStop(0.65, 'rgba(12, 6, 24, 0.3)')
  shadow.addColorStop(1, 'rgba(12, 6, 24, 0)')
  ctx.fillStyle = shadow
  ctx.beginPath()
  ctx.arc(0, 0, sw, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // свечение вокруг питомца — цвет и сила анимируются под настроение
  const { r: cr, g: cg, b: cb } = v.glowRGB
  const glowR = 140 * v.glowMul
  const gy = GROUND_Y + bob - (stage === 'egg' ? 52 : 62)
  ctx.save()
  const glow = ctx.createRadialGradient(cx, gy, 0, cx, gy, glowR)
  glow.addColorStop(0, `rgba(${cr | 0}, ${cg | 0}, ${cb | 0}, ${v.glowAlpha})`)
  glow.addColorStop(1, `rgba(${cr | 0}, ${cg | 0}, ${cb | 0}, 0)`)
  ctx.fillStyle = glow
  ctx.fillRect(cx - glowR, gy - glowR, glowR * 2, glowR * 2)
  ctx.restore()

  ctx.save()
  ctx.translate(cx, GROUND_Y + bob)
  ctx.rotate(v.tilt + v.lean + v.wiggle)
  ctx.scale(v.hatchPop, v.hatchPop * v.squash)
  if (stage === 'egg') {
    drawEgg(ctx, eggProgress, EGG_PALETTE)
  } else {
    drawCreature(ctx, stage === 'adult' ? ADULT : BABY, look, palette, mood, v, tMs, dirtLevel, accessories)
  }
  ctx.restore()
}

function drawCreature(
  ctx: CanvasRenderingContext2D,
  d: Dims,
  look: PetAppearance,
  p: PetPalette,
  mood: Mood,
  v: PetVisualState,
  tMs: number,
  dirtLevel: DirtLevel,
  accessories: string[],
): void {
  const blink = v.blink
  const dirtAlpha = v.dirtAlpha
  const shape = BODY_SHAPE_SCALE[look.body]
  const rx = d.rx * shape.rx
  const ry = d.ry * shape.ry
  const cy = -ry
  // черты лица и лапы расползаются вместе с шириной тела
  const faceScale = rx / d.rx

  drawEars(ctx, d, rx, ry, cy, look.ears, p, v.earDroop)
  drawArms(ctx, d, rx, ry, cy, look.arms, p)
  // «носочки» — тёмные стопы — красятся при отрисовке ног
  drawLegs(ctx, d, faceScale, look.legs, p, look.spots === 'socks')

  // тело: радиальный свет из верхне-левого источника — объём «виниловой игрушки»
  const body = ctx.createRadialGradient(
    -rx * 0.35, cy - ry * 0.45, Math.max(rx, ry) * 0.12,
    0, cy + ry * 0.12, Math.max(rx, ry) * 1.3,
  )
  body.addColorStop(0, p.bodyLight)
  body.addColorStop(0.55, p.bodyMid)
  body.addColorStop(1, p.bodyShade)
  ctx.beginPath()
  ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.fillStyle = body
  ctx.fill()
  ctx.strokeStyle = p.outline
  ctx.lineWidth = 3
  ctx.stroke()

  // rim light: свет сцены оборачивается по нижне-правому краю тела
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.clip()
  ctx.globalAlpha = 0.38
  ctx.strokeStyle = p.bodyLight
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.ellipse(rx * 0.1, cy + ry * 0.12, rx, ry, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // животик и блики: широкое пятно + маленький «глазок» яркого отражения
  ctx.fillStyle = 'rgba(255, 248, 235, 0.55)'
  ctx.beginPath()
  ctx.ellipse(0, cy + ry * 0.28, rx * 0.52 * shape.belly, ry * 0.38 * shape.belly, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)'
  ctx.beginPath()
  ctx.ellipse(-rx * 0.34, cy - ry * 0.55, rx * 0.3, ry * 0.16, -0.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.beginPath()
  ctx.ellipse(-rx * 0.46, cy - ry * 0.66, rx * 0.09, ry * 0.055, -0.5, 0, Math.PI * 2)
  ctx.fill()

  drawSpots(ctx, look, rx, ry, cy, p)
  drawFriendStar(ctx, look.refMark, rx, ry, cy)
  drawDirt(ctx, look, rx, ry, cy, dirtLevel, dirtAlpha)

  // лицо
  const eyeDX = d.eyeDX * faceScale
  drawEye(ctx, -eyeDX, cy + d.eyeDY, d.eyeR, mood, blink, look.eyes, p)
  drawEye(ctx, eyeDX, cy + d.eyeDY, d.eyeR, mood, blink, look.eyes, p)
  ctx.fillStyle = p.blush
  ctx.globalAlpha = Math.min(1, 0.5 * v.blushAlpha)
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.ellipse(side * d.blushDX * faceScale, cy + d.blushY, 8, 5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  if (mood === 'sad') {
    // грустные брови домиком
    ctx.strokeStyle = p.outline
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.moveTo(side * (eyeDX - d.eyeR), cy + d.eyeDY - d.eyeR - 6)
      ctx.lineTo(side * (eyeDX + d.eyeR * 0.4), cy + d.eyeDY - d.eyeR - 2)
      ctx.stroke()
    }
  }
  drawNose(ctx, cy + d.eyeDY + d.eyeR * 0.9, look.nose)
  drawMouth(ctx, cy + d.mouthY, mood, p, v.mouthOpen)

  if (mood === 'sick') drawSweat(ctx, rx * 0.6, cy - ry * 0.85, tMs)
  if (v.dizzy > 0.02) drawDizzyStars(ctx, cy, ry, tMs, v.dizzy)
  drawFlies(ctx, cy, ry, dirtLevel, dirtAlpha, tMs)
  // кончики ушей: нимб держится над ушами, а не сквозь них
  const earTop = look.ears === 'long' ? cy - ry + 8 - d.earLen * 1.4 : cy - ry
  for (const acc of accessories) drawAccessory(ctx, d, rx, ry, cy, earTop, faceScale, p, acc, tMs)
}

/**
 * Аксессуар поверх существа: id из config.shop.items ('acc-cap' → 'cap').
 * Координаты локальные — начало в точке контакта с землёй, рисуется
 * последним, поверх лица: очки обрамляют глаза, кепка сидит на макушке.
 * tMs — для живых мелочей (кисточки шарфа, блик на короне).
 */
function drawAccessory(
  ctx: CanvasRenderingContext2D,
  d: Dims,
  rx: number,
  ry: number,
  cy: number,
  earTop: number,
  faceScale: number,
  p: PetPalette,
  accessory: string,
  tMs: number,
): void {
  const kind = accessory.replace(/^acc-/, '')
  const topY = cy - ry
  // стили аксессуара (lineWidth, strokeStyle, lineCap) не должны доживать
  // до следующих слоёв кадра: сцена и темы рисуются после питомца
  ctx.save()
  ctx.lineWidth = 3
  ctx.strokeStyle = p.outline
  switch (kind) {
    case 'cap': {
      // кепка: купол по дуге макушки, козырёк вперёд, швы и пуговка
      const hw = rx * 0.62
      const baseY = cy - ry * Math.sqrt(1 - 0.62 ** 2)
      const domeH = ry * 0.46
      const sag = ry * 0.055
      const bw = rx * 0.7
      ctx.fillStyle = GEAR.capDark
      ctx.beginPath()
      ctx.moveTo(-bw, baseY)
      ctx.quadraticCurveTo(0, baseY + sag * 2, bw, baseY)
      ctx.quadraticCurveTo(bw * 0.85, baseY + sag + ry * 0.1, 0, baseY + sag + ry * 0.14)
      ctx.quadraticCurveTo(-bw * 0.85, baseY + sag + ry * 0.1, -bw, baseY)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      const dome = ctx.createLinearGradient(-hw * 0.6, baseY - domeH, hw * 0.7, baseY + sag)
      dome.addColorStop(0, GEAR.capLight)
      dome.addColorStop(0.6, GEAR.cap)
      dome.addColorStop(1, GEAR.capDark)
      ctx.fillStyle = dome
      ctx.beginPath()
      ctx.moveTo(-hw, baseY)
      ctx.ellipse(0, baseY, hw, domeH, 0, Math.PI, Math.PI * 2)
      ctx.quadraticCurveTo(0, baseY + sag * 2, -hw, baseY)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.strokeStyle = GEAR.capDark
      ctx.lineWidth = 1.6
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.moveTo(0, baseY - domeH)
        ctx.quadraticCurveTo(side * hw * 0.16, baseY - domeH * 0.45, side * hw * 0.42, baseY + sag * 0.9)
        ctx.stroke()
      }
      ctx.strokeStyle = p.outline
      ctx.lineWidth = 2.5
      ctx.fillStyle = GEAR.capDark
      ctx.beginPath()
      ctx.arc(0, baseY - domeH, ry * 0.055, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      break
    }
    case 'crown': {
      // корона: зубцы над макушкой, основание повторяет дугу головы, камни и блик
      const w = rx * 0.66
      const arcY = (x: number) => cy - ry * Math.sqrt(1 - (x / rx) ** 2)
      const gold = ctx.createLinearGradient(0, topY - ry * 0.34, 0, topY + ry * 0.05)
      gold.addColorStop(0, GEAR.goldLight)
      gold.addColorStop(0.55, GEAR.gold)
      gold.addColorStop(1, GEAR.goldDark)
      ctx.fillStyle = gold
      ctx.beginPath()
      ctx.moveTo(-w, arcY(-w))
      ctx.lineTo(-w, topY - ry * 0.1)
      ctx.lineTo(-w * 0.76, topY + ry * 0.02)
      ctx.lineTo(-w * 0.5, topY - ry * 0.2)
      ctx.lineTo(-w * 0.25, topY - ry * 0.045)
      ctx.lineTo(0, topY - ry * 0.34)
      ctx.lineTo(w * 0.25, topY - ry * 0.045)
      ctx.lineTo(w * 0.5, topY - ry * 0.2)
      ctx.lineTo(w * 0.76, topY + ry * 0.02)
      ctx.lineTo(w, topY - ry * 0.1)
      ctx.lineTo(w, arcY(w))
      const phi = Math.asin(w / rx)
      ctx.ellipse(0, cy, rx, ry, 0, -Math.PI / 2 + phi, -Math.PI / 2 - phi, true)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // ободок над дугой головы
      ctx.strokeStyle = GEAR.goldDark
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(-w * 0.94, arcY(w * 0.94) - ry * 0.07)
      ctx.quadraticCurveTo(0, topY - ry * 0.36, w * 0.94, arcY(w * 0.94) - ry * 0.07)
      ctx.stroke()
      // камни: красный по центру, синие на боковых зубцах, шарики на крайних
      const gem = (x: number, y: number, r: number, color: string) => {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(x, y, r, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = GEAR.goldDark
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
      gem(0, topY - ry * 0.125, ry * 0.07, GEAR.gem)
      for (const side of [-1, 1]) {
        gem(side * w * 0.5, topY - ry * 0.13, ry * 0.052, GEAR.gemBlue)
        gem(side * w, topY - ry * 0.1, ry * 0.04, GEAR.goldLight)
      }
      // блик перекатывается по зубцам: полпериода слева, полпериода справа
      const phase = ((tMs / 2600) % 1 + 1) % 1
      const local = (phase % 0.5) / 0.5
      drawSparkle(ctx, (phase < 0.5 ? -1 : 1) * w * 0.5, topY - ry * 0.3, ry * 0.13 * Math.sin(local * Math.PI), 1)
      break
    }
    case 'glasses': {
      // очки: два кольца вокруг глаз с бликом стекла, переносица и дужки
      const ey = cy + d.eyeDY
      const ex = d.eyeDX * faceScale
      const lensR = d.eyeR + 4.5
      ctx.fillStyle = 'rgba(200, 232, 255, 0.2)'
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(side * ex, ey, lensR, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.strokeStyle = GEAR.glass
      ctx.lineWidth = 3.5
      ctx.beginPath()
      ctx.moveTo(-ex + lensR, ey)
      ctx.lineTo(ex - lensR, ey)
      ctx.moveTo(ex + lensR, ey)
      ctx.lineTo(rx * 0.95, ey - 2)
      ctx.moveTo(-ex - lensR, ey)
      ctx.lineTo(-rx * 0.95, ey - 2)
      ctx.stroke()
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(side * ex, ey, lensR, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.arc(side * ex, ey, lensR - 2.5, Math.PI * 1.12, Math.PI * 1.42)
        ctx.stroke()
      }
      break
    }
    case 'bandana': {
      // шарф: длинный конец свисает из-под витка, широкий виток огибает шею
      const top = cy + ry * 0.56
      const h = ry * 0.24
      const dip = ry * 0.09
      const tx = rx * 0.66
      const tw = rx * 0.2
      const tailBottom = -ry * 0.04
      const sway = Math.sin(tMs / 650) * rx * 0.035
      ctx.fillStyle = GEAR.scarfDark
      ctx.beginPath()
      ctx.moveTo(tx - tw / 2, top)
      ctx.lineTo(tx + tw / 2, top)
      ctx.lineTo(tx + tw / 2 + rx * 0.06 + sway, tailBottom)
      ctx.lineTo(tx - tw / 2 + rx * 0.06 + sway, tailBottom)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      // кисточки на конце
      ctx.lineWidth = 2.5
      for (let i = 0; i < 3; i++) {
        const fx = tx - tw / 2 + rx * 0.06 + sway + (tw / 3) * (i + 0.5)
        ctx.beginPath()
        ctx.moveTo(fx, tailBottom)
        ctx.lineTo(fx + sway * 0.6, tailBottom + ry * 0.07)
        ctx.stroke()
      }
      ctx.save()
      ctx.beginPath()
      ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
      ctx.clip()
      const knit = ctx.createLinearGradient(0, top - dip, 0, top + h + dip)
      knit.addColorStop(0, GEAR.scarfLight)
      knit.addColorStop(0.45, GEAR.scarf)
      knit.addColorStop(1, GEAR.scarfDark)
      ctx.fillStyle = knit
      ctx.beginPath()
      ctx.moveTo(-rx, top)
      ctx.quadraticCurveTo(0, top + dip * 2, rx, top)
      ctx.lineTo(rx, top + h)
      ctx.quadraticCurveTo(0, top + h + dip * 2, -rx, top + h)
      ctx.closePath()
      ctx.fill()
      ctx.lineWidth = 3
      ctx.stroke()
      // полоски вязки
      ctx.strokeStyle = GEAR.scarfStripe
      ctx.lineWidth = 2
      for (const k of [0.38, 0.72]) {
        ctx.beginPath()
        ctx.moveTo(-rx, top + h * k)
        ctx.quadraticCurveTo(0, top + h * k + dip * 2, rx, top + h * k)
        ctx.stroke()
      }
      ctx.restore()
      break
    }
    case 'party': {
      // праздничный колпак: конус с косыми полосами, помпон покачивается
      const hw = rx * 0.36
      const h = ry * 0.6
      const base = cy - ry * Math.sqrt(1 - 0.36 ** 2)
      const cone = () => {
        ctx.beginPath()
        ctx.moveTo(-hw, base)
        ctx.lineTo(0, base - h)
        ctx.lineTo(hw, base)
        const phi = Math.asin(0.36)
        ctx.ellipse(0, cy, rx, ry, 0, -Math.PI / 2 + phi, -Math.PI / 2 - phi, true)
        ctx.closePath()
      }
      ctx.fillStyle = '#ff7a59'
      cone()
      ctx.fill()
      ctx.save()
      ctx.clip()
      ctx.strokeStyle = '#ffd76a'
      ctx.lineWidth = 3
      for (const k of [0.36, 0.68]) {
        const half = hw * k
        ctx.beginPath()
        ctx.moveTo(-half - 2, base - h * k + half * 0.5)
        ctx.lineTo(half + 2, base - h * k - half * 0.5)
        ctx.stroke()
      }
      ctx.restore()
      // контур конуса: путь пересобран — после clip-restore путь полос умер
      ctx.strokeStyle = p.outline
      ctx.lineWidth = 3
      cone()
      ctx.stroke()
      ctx.fillStyle = '#ff8fc0'
      ctx.beginPath()
      ctx.arc(0, base - h + Math.sin(tMs / 520) * ry * 0.02, ry * 0.075, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      break
    }
    case 'tophat': {
      // цилиндр: поля, тулья с изгибом верха, красная лента
      const brimY = topY + ry * 0.05
      const hw = rx * 0.42
      const crownH = ry * 0.56
      const top = brimY - crownH
      ctx.fillStyle = '#2d2438'
      ctx.beginPath()
      ctx.ellipse(0, brimY, rx * 0.66, ry * 0.075, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      const felt = ctx.createLinearGradient(-hw, 0, hw, 0)
      felt.addColorStop(0, '#4a3d5c')
      felt.addColorStop(0.5, '#2d2438')
      felt.addColorStop(1, '#1f1829')
      ctx.fillStyle = felt
      ctx.beginPath()
      ctx.moveTo(-hw, brimY - ry * 0.02)
      ctx.lineTo(-hw, top)
      ctx.quadraticCurveTo(0, top - ry * 0.09, hw, top)
      ctx.lineTo(hw, brimY - ry * 0.02)
      ctx.quadraticCurveTo(0, brimY + ry * 0.1, -hw, brimY - ry * 0.02)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = '#e0483e'
      ctx.fillRect(-hw, brimY - ry * 0.2, hw * 2, ry * 0.09)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(-hw * 0.55, top + ry * 0.06)
      ctx.lineTo(-hw * 0.55, brimY - ry * 0.24)
      ctx.stroke()
      break
    }
    case 'halo': {
      // нимб: золотое кольцо парит над головой (над длинными ушами — выше)
      const hy = Math.min(topY, earTop) - ry * 0.2 + Math.sin(tMs / 900) * ry * 0.035
      const glow = ctx.createRadialGradient(0, hy, 0, 0, hy, rx * 0.6)
      glow.addColorStop(0, 'rgba(255, 229, 138, 0.45)')
      glow.addColorStop(1, 'rgba(255, 229, 138, 0)')
      ctx.fillStyle = glow
      ctx.fillRect(-rx * 0.6, hy - rx * 0.6, rx * 1.2, rx * 1.2)
      ctx.strokeStyle = GEAR.gold
      ctx.lineWidth = ry * 0.07
      ctx.beginPath()
      ctx.ellipse(0, hy, rx * 0.36, ry * 0.07, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.strokeStyle = GEAR.goldLight
      ctx.lineWidth = ry * 0.025
      ctx.beginPath()
      ctx.ellipse(0, hy - ry * 0.012, rx * 0.34, ry * 0.05, 0, Math.PI * 1.1, Math.PI * 1.9)
      ctx.stroke()
      break
    }
    case 'shades': {
      // солнцезащитные очки: два тёмных стекла, переносица, дужки, блики
      const ey = cy + d.eyeDY
      const ex = d.eyeDX * faceScale
      const lw = d.eyeR * 1.18
      const lh = d.eyeR * 0.88
      ctx.fillStyle = GEAR.glass
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.ellipse(side * ex, ey, lw, lh, 0, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillRect(-ex + lw * 0.6, ey - 2, (ex - lw * 0.6) * 2, 4)
      ctx.strokeStyle = GEAR.glass
      ctx.lineWidth = 3.5
      ctx.beginPath()
      ctx.moveTo(ex + lw - 1, ey - 1)
      ctx.lineTo(rx * 0.95, ey - 3)
      ctx.moveTo(-ex - lw + 1, ey - 1)
      ctx.lineTo(-rx * 0.95, ey - 3)
      ctx.stroke()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)'
      ctx.lineWidth = 2
      ctx.lineCap = 'round'
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.moveTo(side * ex - lw * 0.35, ey + lh * 0.1)
        ctx.lineTo(side * ex - lw * 0.05, ey - lh * 0.45)
        ctx.stroke()
      }
      break
    }
    case 'bell': {
      // ошейник: узкий виток вокруг шеи, колокольчик покачивается
      const top = cy + ry * 0.6
      const h = ry * 0.13
      const dip = ry * 0.05
      ctx.save()
      ctx.beginPath()
      ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
      ctx.clip()
      ctx.fillStyle = '#e0483e'
      ctx.beginPath()
      ctx.moveTo(-rx, top)
      ctx.quadraticCurveTo(0, top + dip * 2, rx, top)
      ctx.lineTo(rx, top + h)
      ctx.quadraticCurveTo(0, top + h + dip * 2, -rx, top + h)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.restore()
      ctx.save()
      ctx.translate(0, top + h + dip + ry * 0.05)
      ctx.rotate(Math.sin(tMs / 600) * 0.1)
      ctx.fillStyle = GEAR.gold
      ctx.beginPath()
      ctx.moveTo(-ry * 0.1, 0)
      ctx.quadraticCurveTo(-ry * 0.095, -ry * 0.135, 0, -ry * 0.135)
      ctx.quadraticCurveTo(ry * 0.095, -ry * 0.135, ry * 0.1, 0)
      ctx.quadraticCurveTo(0, ry * 0.045, -ry * 0.1, 0)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = GEAR.goldDark
      ctx.beginPath()
      ctx.arc(0, ry * 0.01, ry * 0.03, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
      break
    }
    case 'bowtie': {
      // бабочка: два крыла и узел под подбородком
      const by = cy + ry * 0.64
      const w = rx * 0.26
      const h = ry * 0.16
      ctx.fillStyle = '#ff6f91'
      for (const side of [-1, 1]) {
        ctx.beginPath()
        ctx.moveTo(side * rx * 0.04, by)
        ctx.lineTo(side * w, by - h)
        ctx.quadraticCurveTo(side * (w + rx * 0.05), by, side * w, by + h)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }
      ctx.fillStyle = '#e0483e'
      ctx.beginPath()
      ctx.ellipse(0, by, rx * 0.06, ry * 0.07, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      break
    }
    default:
      break
  }
  ctx.restore()
}

/** Четырёхлучевой блик — звёздочка с вогнутыми сторонами. */
function drawSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, alpha: number): void {
  if (r <= 0.05) return
  ctx.save()
  ctx.globalAlpha *= Math.max(0, Math.min(1, alpha))
  ctx.fillStyle = '#fffbe6'
  ctx.beginPath()
  ctx.moveTo(x, y - r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.quadraticCurveTo(x, y, x, y + r)
  ctx.quadraticCurveTo(x, y, x - r, y)
  ctx.quadraticCurveTo(x, y, x, y - r)
  ctx.fill()
  ctx.restore()
}

/** Цвета грязи: бурые и зеленоватые пятна + тёмные мухи. */
const DIRT_INK = {
  smudge: '138, 107, 74',
  slime: '122, 138, 74',
  fly: '40, 34, 30',
} as const

/**
 * Пятна грязи на шкурке — чем ниже чистота, тем их больше (уровни 1..3).
 * Раскладка детерминирована «генами», пятна сидят на боках и низе тела,
 * не залезая на мордочку; плавно проявляются и смываются через dirtAlpha.
 */
function drawDirt(
  ctx: CanvasRenderingContext2D,
  look: PetAppearance,
  rx: number,
  ry: number,
  cy: number,
  level: DirtLevel,
  alpha: number,
): void {
  if (level === 0 || alpha <= 0.01) return
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.clip()
  const rand = mulberry32(appearanceSeed(look) ^ 0xd177)
  const count = level * 2
  for (let i = 0; i < count; i++) {
    const side = i % 2 === 0 ? -1 : 1
    const dx = side * (0.2 + rand() * 0.65) * rx
    const dy = cy + ry * (0.08 + rand() * 0.62)
    const r = (0.09 + rand() * 0.09) * rx
    ctx.fillStyle = `rgba(${i % 3 === 0 ? DIRT_INK.slime : DIRT_INK.smudge}, ${0.4 * alpha})`
    ctx.beginPath()
    ctx.ellipse(dx, dy, r, r * (0.65 + rand() * 0.4), rand() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** Мухи вьются над головой у грязнули (уровень 2 — одна, 3 — две). */
function drawFlies(
  ctx: CanvasRenderingContext2D,
  cy: number,
  ry: number,
  level: DirtLevel,
  alpha: number,
  tMs: number,
): void {
  if (level < 2 || alpha <= 0.01) return
  const count = level - 1
  for (let i = 0; i < count; i++) {
    const ph = i * 2.4
    const x = Math.sin(tMs / 900 + ph) * 22
    const y = cy - ry - 12 + Math.cos(tMs / 700 + ph * 1.6) * 8
    ctx.save()
    ctx.globalAlpha = alpha * 0.85
    ctx.fillStyle = DIRT_INK.fly
    ctx.beginPath()
    ctx.ellipse(x, y, 2.2, 1.6, 0.3, 0, Math.PI * 2)
    ctx.fill()
    // трепет крылышек — две светлые чёрточки
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.lineWidth = 1
    const flap = Math.sin(tMs / 40 + ph) * 2
    ctx.beginPath()
    ctx.moveTo(x - 1, y - 1)
    ctx.lineTo(x - 4, y - 3 - flap)
    ctx.moveTo(x + 1, y - 1)
    ctx.lineTo(x + 4, y - 3 + flap)
    ctx.stroke()
    ctx.restore()
  }
}

function drawEars(
  ctx: CanvasRenderingContext2D,
  d: Dims,
  rx: number,
  ry: number,
  cy: number,
  kind: EarKind,
  p: PetPalette,
  droop: number,
): void {
  ctx.lineJoin = 'round'
  if (kind === 'tuft') {
    drawSprout(ctx, cy, ry, p)
    return
  }
  ctx.fillStyle = p.bodyMid
  ctx.strokeStyle = p.outline
  ctx.lineWidth = 2.5
  for (const side of [-1, 1]) {
    if (kind === 'round') {
      // прижатые уши съезжают вниз и в стороны
      ctx.beginPath()
      ctx.arc(side * (rx * 0.5 + droop * 6), cy - ry + 10 + droop * 9, d.earW * 1.6, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    } else if (kind === 'long') {
      ctx.save()
      ctx.translate(side * rx * 0.45, cy - ry + 8 + droop * 8)
      ctx.rotate(side * (0.35 + droop * 0.85))
      roundedRectPath(ctx, -d.earW / 2, -d.earLen * 1.4, d.earW, d.earLen * 1.4, d.earW / 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    } else {
      // droopy: висячие уши по бокам макушки
      ctx.save()
      ctx.translate(side * rx * 0.72, cy - ry * 0.55 + droop * 7)
      ctx.rotate(side * (0.55 + droop * 0.7))
      ctx.beginPath()
      ctx.ellipse(0, d.earLen * 0.45, d.earW * 0.8, d.earLen * 0.75, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }
}

/** Росток на макушке — «уши» варианта tuft. */
function drawSprout(ctx: CanvasRenderingContext2D, cy: number, ry: number, p: PetPalette): void {
  ctx.save()
  ctx.translate(0, cy - ry - 2)
  ctx.strokeStyle = p.outline
  ctx.lineWidth = 2.5
  ctx.beginPath()
  ctx.moveTo(0, 6)
  ctx.quadraticCurveTo(1, 0, 0, -6)
  ctx.stroke()
  ctx.fillStyle = INK.sprout
  for (const side of [-1, 1]) {
    ctx.beginPath()
    ctx.ellipse(side * 7, -8, 7, 4, side * 0.5, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** Руки — за телом: видны кончики, выдающиеся по бокам. */
function drawArms(
  ctx: CanvasRenderingContext2D,
  d: Dims,
  rx: number,
  ry: number,
  cy: number,
  kind: ArmKind,
  p: PetPalette,
): void {
  if (kind === 'none') return
  if (kind === 'stub') {
    ctx.fillStyle = p.bodyShade
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.ellipse(side * rx * 0.98, cy + ry * 0.15, 9, 6, side * 0.5, 0, Math.PI * 2)
      ctx.fill()
    }
  } else {
    ctx.fillStyle = p.bodyMid
    ctx.strokeStyle = p.outline
    ctx.lineWidth = 2.5
    ctx.lineJoin = 'round'
    for (const side of [-1, 1]) {
      ctx.save()
      ctx.translate(side * rx * 0.88, cy + ry * 0.05)
      ctx.rotate(side * 0.5)
      const w = d.earW * 0.8
      const h = d.earLen * 1.1
      roundedRectPath(ctx, -w / 2, -h / 2, w, h, w / 2)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }
}

function drawLegs(
  ctx: CanvasRenderingContext2D,
  d: Dims,
  faceScale: number,
  kind: LegKind,
  p: PetPalette,
  dark: boolean,
): void {
  ctx.fillStyle = dark ? p.outline : p.bodyShade
  for (const side of [-1, 1]) {
    if (kind === 'round') {
      ctx.beginPath()
      ctx.ellipse(side * d.feetDX * faceScale, -6, 11, 7, 0, 0, Math.PI * 2)
      ctx.fill()
    } else if (kind === 'wide') {
      ctx.beginPath()
      ctx.ellipse(side * d.feetDX * 1.15 * faceScale, -5, 15, 6, 0, 0, Math.PI * 2)
      ctx.fill()
    } else {
      // tiny: маленькие круглые стопы
      ctx.beginPath()
      ctx.arc(side * d.feetDX * 0.95 * faceScale, -7, 7, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

/**
 * Пятнышки на шкурке. Обрезаются по телу; раскладка крапинок
 * детерминирована «генами» питомца — не мерцает между кадрами.
 */
function drawSpots(
  ctx: CanvasRenderingContext2D,
  look: PetAppearance,
  rx: number,
  ry: number,
  cy: number,
  p: PetPalette,
): void {
  if (look.spots === 'none' || look.spots === 'socks') return
  ctx.save()
  // не вылезаем за контур тела
  ctx.beginPath()
  ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.clip()
  ctx.fillStyle = p.bodyShade
  if (look.spots === 'patch') {
    // крупное пятно на спине + поменьше на боку
    ctx.globalAlpha = 0.5
    ctx.beginPath()
    ctx.ellipse(rx * 0.3, cy - ry * 0.5, rx * 0.55, ry * 0.42, 0.35, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(-rx * 0.5, cy + ry * 0.1, rx * 0.3, ry * 0.25, -0.3, 0, Math.PI * 2)
    ctx.fill()
  } else {
    // dots: крапинки по бокам и макушке, не задевая лицо
    ctx.globalAlpha = 0.65
    const rand = mulberry32(appearanceSeed(look))
    const count = 4 + Math.floor(rand() * 3)
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1
      const dx = side * (0.5 + rand() * 0.35) * rx
      const dy = cy - ry * (0.5 + rand() * 0.35)
      const r = 3 + rand() * 3.5
      ctx.beginPath()
      ctx.arc(dx, dy, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  ctx.restore()
}

/**
 * Звёзды дружбы — заработанные приглашениями (ген refMark = оплаченные друзья),
 * не часть палитры: золотая звезда на боку питомца, крупнее с каждым другом
 * (размер растёт до четверых, дальше звезда не разбухает).
 */
function drawFriendStar(ctx: CanvasRenderingContext2D, tier: number, rx: number, ry: number, cy: number): void {
  if (tier <= 0) return
  const r = 3.5 + Math.min(tier, 4) * 1.5
  const x = rx * 0.52
  const y = cy - ry * 0.42
  ctx.save()
  ctx.shadowColor = 'rgba(255, 215, 106, 0.9)'
  ctx.shadowBlur = 6
  ctx.fillStyle = '#ffd76a'
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45
    const angle = -Math.PI / 2 + (i * Math.PI) / 5
    const px = x + Math.cos(angle) * rad
    const py = y + Math.sin(angle) * rad
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

function drawNose(ctx: CanvasRenderingContext2D, y: number, kind: NoseKind): void {
  if (kind === 'none') return
  ctx.fillStyle = INK.pupil
  if (kind === 'oval') {
    ctx.beginPath()
    ctx.ellipse(0, y, 4.5, 6, 0, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'triangle') {
    ctx.beginPath()
    ctx.moveTo(0, y + 5)
    ctx.lineTo(-5.5, y - 3)
    ctx.lineTo(5.5, y - 3)
    ctx.closePath()
    ctx.fill()
  } else {
    // dot
    ctx.beginPath()
    ctx.arc(0, y, 3, 0, Math.PI * 2)
    ctx.fill()
  }
}

function drawEye(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  mood: Mood,
  blink: number,
  kind: EyeKind,
  p: PetPalette,
): void {
  ctx.save()
  ctx.strokeStyle = p.outline
  ctx.lineCap = 'round'

  if (mood === 'sleeping') {
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(x, y - 2, r * 0.8, 0.15 * Math.PI, 0.85 * Math.PI)
    ctx.stroke()
    ctx.restore()
    return
  }
  if (mood === 'happy') {
    ctx.lineWidth = 3.5
    ctx.beginPath()
    ctx.arc(x, y + r * 0.7, r * 0.85, 1.15 * Math.PI, 1.85 * Math.PI)
    ctx.stroke()
    ctx.restore()
    return
  }

  const open = Math.max(0, 1 - blink)
  if (kind === 'beady') {
    // бусинки: без белка, просто тёмные точки
    if (open < 0.12) {
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(x - r * 0.5, y)
      ctx.lineTo(x + r * 0.5, y)
      ctx.stroke()
    } else {
      ctx.fillStyle = INK.pupil
      ctx.beginPath()
      ctx.ellipse(x, y, r * 0.48, r * 0.48 * open, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = INK.white
      ctx.beginPath()
      ctx.arc(x - r * 0.15, y - r * 0.15 * open, r * 0.12, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
    return
  }

  // big / wide: белок с радужкой; wide — больше белка и меньше зрачок
  const wide = kind === 'wide'
  const er = wide ? r * 1.22 : r
  const irisR = wide ? er * 0.55 : er * 0.72
  const pupilR = wide ? er * 0.26 : er * 0.34
  if (open < 0.12) {
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(x - er * 0.8, y)
    ctx.lineTo(x + er * 0.8, y)
    ctx.stroke()
  } else {
    ctx.beginPath()
    ctx.ellipse(x, y, er, er * open, 0, 0, Math.PI * 2)
    ctx.fillStyle = INK.white
    ctx.fill()
    ctx.save()
    ctx.clip()
    ctx.fillStyle = INK.iris
    ctx.beginPath()
    ctx.ellipse(x, y + er * 0.12, irisR, irisR * open, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = INK.pupil
    ctx.beginPath()
    ctx.ellipse(x, y + er * 0.15, pupilR, pupilR * open, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = INK.white
    ctx.beginPath()
    ctx.ellipse(x - er * 0.26, y - er * 0.28 * open, er * 0.2, er * 0.2 * open, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    if (mood === 'sick') {
      // полуприкрытое больное веко
      const lidBottom = y - er * 0.2
      ctx.fillStyle = p.bodyMid
      ctx.fillRect(x - er - 2, y - er - 2, (er + 2) * 2, lidBottom - (y - er - 2))
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.moveTo(x - er, lidBottom)
      ctx.lineTo(x + er, lidBottom)
      ctx.stroke()
    }
  }
  ctx.restore()
}

function drawMouth(ctx: CanvasRenderingContext2D, my: number, mood: Mood, p: PetPalette, mouthOpen: number): void {
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // открытый рот — ловит еду: важнее настроения
  if (mouthOpen > 0.05) {
    ctx.beginPath()
    ctx.ellipse(0, my + 2, 10 + mouthOpen * 4, 4 + mouthOpen * 9, 0, 0, Math.PI * 2)
    ctx.fillStyle = INK.mouth
    ctx.fill()
    if (mouthOpen > 0.4) {
      // язычок в открытом рту
      ctx.beginPath()
      ctx.ellipse(0, my + 4 + mouthOpen * 4, 5, 3 * mouthOpen, 0, 0, Math.PI * 2)
      ctx.fillStyle = INK.tongue
      ctx.fill()
    }
    ctx.restore()
    return
  }
  if (mood === 'happy') {
    ctx.beginPath()
    ctx.arc(0, my - 6, 13, 0.15 * Math.PI, 0.85 * Math.PI)
    ctx.closePath()
    ctx.fillStyle = INK.mouth
    ctx.fill()
    ctx.beginPath()
    ctx.arc(0, my - 2, 7, Math.PI, 0)
    ctx.closePath()
    ctx.fillStyle = INK.tongue
    ctx.fill()
  } else if (mood === 'content') {
    ctx.strokeStyle = p.outline
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, my - 5, 11, 0.2 * Math.PI, 0.8 * Math.PI)
    ctx.stroke()
  } else if (mood === 'sad') {
    ctx.strokeStyle = p.outline
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(0, my + 8, 11, 1.2 * Math.PI, 1.8 * Math.PI)
    ctx.stroke()
  } else if (mood === 'sick') {
    ctx.strokeStyle = p.outline
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(-11, my)
    ctx.quadraticCurveTo(-5, my - 6, 0, my - 1)
    ctx.quadraticCurveTo(5, my + 4, 11, my - 2)
    ctx.stroke()
  } else {
    // спит: маленькое «о»
    ctx.fillStyle = INK.mouth
    ctx.beginPath()
    ctx.ellipse(0, my + 3, 4, 5, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawSweat(ctx: CanvasRenderingContext2D, x: number, y: number, tMs: number): void {
  const phase = (tMs / 1400) % 1
  const dy = phase * 26
  const alpha = 0.9 * (1 - phase)
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.fillStyle = INK.drop
  ctx.beginPath()
  ctx.moveTo(x, y + dy - 9)
  ctx.quadraticCurveTo(x + 6, y + dy + 1, x, y + dy + 6)
  ctx.quadraticCurveTo(x - 6, y + dy + 1, x, y + dy - 9)
  ctx.fill()
  ctx.restore()
}

/** Звёзды-головокружение: кружат над головой, пока питомец оглушён. */
function drawDizzyStars(ctx: CanvasRenderingContext2D, cy: number, ry: number, tMs: number, dizzy: number): void {
  ctx.save()
  ctx.globalAlpha = Math.min(1, dizzy)
  ctx.fillStyle = '#ffd76a'
  ctx.strokeStyle = '#c9931f'
  ctx.lineWidth = 1
  for (let i = 0; i < 3; i++) {
    const angle = tMs / 300 + (i * Math.PI * 2) / 3
    const x = Math.cos(angle) * 26
    const y = cy - ry - 16 + Math.sin(angle) * 7
    drawStar(ctx, x, y, 5)
  }
  ctx.restore()
}

function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const px = x + Math.cos(a) * rad
    const py = y + Math.sin(a) * rad
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
}

/** Яйцо окрашено палитрой будущего питомца — цвет виден ещё до вылупления. */
function drawEgg(ctx: CanvasRenderingContext2D, progress: number, p: PetPalette): void {
  const rx = 40
  const ry = 52
  const cy = -ry
  // радиальный свет из верхне-левого источника — глянец виниловой игрушки
  const grad = ctx.createRadialGradient(
    -rx * 0.35, cy - ry * 0.45, rx * 0.12,
    0, cy + ry * 0.12, Math.max(rx, ry) * 1.3,
  )
  grad.addColorStop(0, p.bodyLight)
  grad.addColorStop(0.55, p.bodyMid)
  grad.addColorStop(1, p.bodyShade)
  ctx.beginPath()
  ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.fillStyle = grad
  ctx.fill()
  ctx.strokeStyle = p.outline
  ctx.lineWidth = 3
  ctx.stroke()

  // rim light по нижне-правому краю скорлупы
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(0, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.clip()
  ctx.globalAlpha = 0.4
  ctx.strokeStyle = p.bodyLight
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.ellipse(rx * 0.1, cy + ry * 0.12, rx, ry, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()

  // вертикальная полоса спекуляра — отражение неба на глянцевой скорлупе
  ctx.save()
  ctx.translate(-rx * 0.3, cy - ry * 0.12)
  ctx.rotate(-0.28)
  const spec = ctx.createLinearGradient(0, -ry * 0.45, 0, ry * 0.25)
  spec.addColorStop(0, 'rgba(255, 255, 255, 0)')
  spec.addColorStop(0.45, 'rgba(255, 255, 255, 0.55)')
  spec.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = spec
  ctx.beginPath()
  ctx.ellipse(0, 0, rx * 0.2, ry * 0.42, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = p.bodyShade
  ctx.globalAlpha = 0.55
  for (const s of EGG_SPECKLES) {
    ctx.beginPath()
    ctx.arc(s.dx, cy + s.dy, s.r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1

  // трещины проявляются по мере приближения вылупления
  const a1 = Math.min(1, Math.max(0, (progress - 0.35) / 0.4))
  const a2 = Math.min(1, Math.max(0, (progress - 0.7) / 0.3))
  ctx.strokeStyle = p.outline
  ctx.lineWidth = 2.5
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  if (a1 > 0) {
    ctx.globalAlpha = a1
    ctx.beginPath()
    ctx.moveTo(12, cy - 16)
    ctx.lineTo(4, cy - 6)
    ctx.lineTo(12, cy + 4)
    ctx.lineTo(6, cy + 12)
    ctx.stroke()
  }
  if (a2 > 0) {
    ctx.globalAlpha = a2
    ctx.beginPath()
    ctx.moveTo(-16, cy - 26)
    ctx.lineTo(-6, cy - 16)
    ctx.lineTo(-18, cy - 4)
    ctx.lineTo(-8, cy + 6)
    ctx.lineTo(-14, cy + 18)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}
