import type { SceneEventKind } from '../game/types'
import { type DayPalette, type RGB, sampleDayCycle } from './dayCycle'
import { GROUND_Y } from './petArt'

/**
 * Сцена-«окно»: небо, светила, облака, холмы, светлячки.
 * Палитра времени суток приходит из dayCycle, настроение питомца
 * (energy/warm) мягко вмешивается: звёзды и светлячки живут ярче,
 * когда питомцу хорошо.
 */

export interface SceneMood {
  energy: number
  warm: number
  /** запущенность 0..1: луг вянет, трава желтеет (neglectLevel / 3) */
  neglect: number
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

const rand = mulberry32(20261025)

const STARS = Array.from({ length: 34 }, () => ({
  x: rand(),
  y: rand() * 0.55,
  r: 0.6 + rand() * 1.3,
  ph: rand() * Math.PI * 2,
  sp: 0.5 + rand(),
}))

const FIREFLIES = Array.from({ length: 9 }, () => ({
  x0: rand(),
  y0: 0.45 + rand() * 0.4,
  ax: 20 + rand() * 40,
  ay: 8 + rand() * 14,
  ph: rand() * Math.PI * 2,
  sp: 0.2 + rand() * 0.3,
}))

const CLOUD_SPRITE_COUNT = 4

/**
 * Облако — цепочка перекрывающихся куполов: в середине крупнее, к краям
 * меньше, снизу общее плоское основание. Верх — «гребёнка» из дуг,
 * классический узнаваемый силуэт без одиноких пиков. Объём — тень
 * основания и подсветка макушки внутри силуэта. Спрайт белый,
 * цвет даёт тонировка палитрой суток при отрисовке.
 */
function buildCloudSprite(seed: number, far = false): HTMLCanvasElement {
  const W = far ? 190 : 300
  const H = far ? 70 : 100
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  if (!g) return c
  const rnd = mulberry32(seed)

  const baseY = H * 0.8
  const count = far ? 4 : 5 + Math.floor(rnd() * 2)
  g.fillStyle = '#ffffff'
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1)
    const edge = Math.abs(t - 0.5) * 2
    const r = H * (0.5 - 0.26 * edge * edge) * (0.92 + rnd() * 0.16)
    const x = W * 0.15 + W * 0.7 * t + (rnd() - 0.5) * W * 0.03
    g.beginPath()
    g.arc(x, baseY - r * 0.55 - rnd() * H * 0.03, r, 0, Math.PI * 2)
    g.fill()
  }
  g.beginPath()
  g.ellipse(W / 2, baseY, W * 0.4, H * 0.12, 0, 0, Math.PI * 2)
  g.fill()

  // объём — только внутри силуэта; дальним хватает лёгкой подсветки и тени
  g.globalCompositeOperation = 'source-atop'
  const shade = g.createLinearGradient(0, H * 0.4, 0, H)
  shade.addColorStop(0, 'rgba(148, 162, 190, 0)')
  shade.addColorStop(1, `rgba(148, 162, 190, ${far ? 0.3 : 0.5})`)
  g.fillStyle = shade
  g.fillRect(0, 0, W, H)
  // подсвеченная макушка
  const light = g.createLinearGradient(0, 0, 0, H * 0.6)
  light.addColorStop(0, 'rgba(255, 255, 255, 0.85)')
  light.addColorStop(1, 'rgba(255, 255, 255, 0)')
  g.fillStyle = light
  g.fillRect(0, 0, W, H * 0.6)
  g.globalCompositeOperation = 'source-over'
  return c
}

const FAR_SPRITE_INDEX = CLOUD_SPRITE_COUNT

const cloudSprites: HTMLCanvasElement[] = [
  ...Array.from({ length: CLOUD_SPRITE_COUNT }, (_, i) => buildCloudSprite(9001 + i * 137)),
  buildCloudSprite(7777, true),
]

/** Общий буфер тонировки: multiply-цвет, затем форма вырезается обратно по альфе. */
let cloudTintCanvas: HTMLCanvasElement | null = null

function drawTintedCloud(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
  alpha: number,
  color: RGB,
): void {
  if (!cloudTintCanvas) cloudTintCanvas = document.createElement('canvas')
  const tint = cloudTintCanvas
  if (tint.width !== sprite.width || tint.height !== sprite.height) {
    tint.width = sprite.width
    tint.height = sprite.height
  }
  const g = tint.getContext('2d')
  if (!g) return
  g.globalCompositeOperation = 'source-over'
  g.clearRect(0, 0, tint.width, tint.height)
  g.drawImage(sprite, 0, 0)
  g.globalCompositeOperation = 'multiply'
  g.fillStyle = `rgb(${color[0] | 0}, ${color[1] | 0}, ${color[2] | 0})`
  g.fillRect(0, 0, tint.width, tint.height)
  g.globalCompositeOperation = 'destination-in'
  g.drawImage(sprite, 0, 0)
  g.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = alpha
  ctx.drawImage(tint, x, y, w, h)
  ctx.globalAlpha = 1
}

const CLOUDS = Array.from({ length: 4 }, (_, i) => {
  // два плана: дальние — выше и заметно меньше, ближние — крупные
  const far = i % 2 === 0
  return {
    x0: rand(),
    y: far ? 0.07 + rand() * 0.08 : 0.18 + rand() * 0.18,
    scale: far ? 0.75 + rand() * 0.2 : 0.65 + rand() * 0.3,
    speed: far ? 0.003 + rand() * 0.003 : 0.006 + rand() * 0.005,
    sprite: far ? FAR_SPRITE_INDEX : i % CLOUD_SPRITE_COUNT,
    alpha: far ? 0.8 : 0.95,
  }
})

/** Травинки полянки под лапами питомца: пучки по бокам, качаются от «ветра». */
const GRASS = Array.from({ length: 16 }, (_, i) => ({
  side: i % 2 === 0 ? -1 : 1,
  dx: 26 + rand() * 70,
  h: 9 + rand() * 13,
  ph: rand() * Math.PI * 2,
  sp: 0.7 + rand() * 0.6,
  lean: (rand() - 0.5) * 0.8,
  light: i % 3 === 0,
}))

/** Блики на воде: чёрточки разной ширины, мерцают каждая в своём ритме. */
const SEA_GLINTS = Array.from({ length: 9 }, () => ({
  x: 0.06 + rand() * 0.88,
  dy: 0.12 + rand() * 0.55,
  w: 6 + rand() * 14,
  ph: rand() * Math.PI * 2,
  sp: 0.6 + rand() * 0.8,
}))

/** Луна живёт на своей орбите независимо от солнца. */
const MOON_POS: readonly [number, number] = [0.74, 0.16]

/**
 * Кэш серпа луны: диск с кратерами, «укус» вырезан прозрачностью
 * (destination-out), поэтому сквозь него видно настоящее небо
 * с гало и звёздами — без закрашенного круга.
 */
let moonSprite: HTMLCanvasElement | null = null
function getMoonSprite(): HTMLCanvasElement {
  if (moonSprite) return moonSprite
  const c = document.createElement('canvas')
  c.width = 120
  c.height = 120
  const m = c.getContext('2d')
  if (m) {
    m.fillStyle = 'rgb(247, 237, 216)'
    m.beginPath()
    m.arc(60, 60, 52, 0, Math.PI * 2)
    m.fill()
    m.fillStyle = 'rgba(200, 186, 168, 0.35)'
    m.beginPath()
    m.arc(44, 68, 8, 0, Math.PI * 2)
    m.arc(52, 84, 5, 0, Math.PI * 2)
    m.fill()
    m.globalCompositeOperation = 'destination-out'
    m.beginPath()
    m.arc(80, 50, 44, 0, Math.PI * 2)
    m.fill()
  }
  moonSprite = c
  return c
}

function rgba(c: RGB, alpha: number): string {
  return `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${Math.max(0, Math.min(1, alpha))})`
}

function lightenRGB(c: RGB, k: number): RGB {
  return [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k]
}

function darkenRGB(c: RGB, k: number): RGB {
  return [c[0] * (1 - k), c[1] * (1 - k), c[2] * (1 - k)]
}

function mixRGB(a: RGB, b: RGB, k: number): RGB {
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}

/** Сухая выгоревшая трава — цвет, к которому луг приходит при запущенности. */
const WILT_COLOR: RGB = [172, 144, 82]

export function drawScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  mood: SceneMood,
  tMs: number,
  sky: DayPalette,
): void {
  // небо
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h)
  skyGrad.addColorStop(0, rgba(sky.skyTop, 1))
  skyGrad.addColorStop(0.55, rgba(sky.skyMid, 1))
  skyGrad.addColorStop(1, rgba(sky.skyBot, 1))
  ctx.fillStyle = skyGrad
  ctx.fillRect(0, 0, w, h)

  // тёплая полоса у горизонта — время суток + настроение питомца
  const warmA = Math.max(sky.warm, mood.warm * 0.15)
  const warmGrad = ctx.createLinearGradient(0, h * 0.5, 0, h)
  warmGrad.addColorStop(0, 'rgba(255, 166, 87, 0)')
  warmGrad.addColorStop(1, `rgba(255, 166, 87, ${0.35 * warmA})`)
  ctx.fillStyle = warmGrad
  ctx.fillRect(0, h * 0.5, w, h * 0.5)

  // звёзды — за светилами, чтобы не рисовались поверх луны и солнца
  const starBase = sky.star * (0.4 + 0.6 * mood.energy)
  if (starBase > 0.02) {
    for (const s of STARS) {
      const a = starBase * (0.5 + 0.5 * Math.sin((tMs / 1000) * s.sp + s.ph))
      ctx.fillStyle = `rgba(245, 237, 255, ${a})`
      ctx.beginPath()
      ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // солнце и луна живут по собственным расписаниям из dayCycle
  const sunA = sky.sun
  const moonA = sky.moon
  if (sunA > 0.01) {
    const sx = sky.sunPos[0] * w
    const sy = sky.sunPos[1] * h
    const sr = sky.orbR
    const halo = ctx.createRadialGradient(sx, sy, 0, sx, sy, sr * 3)
    halo.addColorStop(0, rgba(sky.sunColor, 0.3 * sunA))
    halo.addColorStop(1, rgba(sky.sunColor, 0))
    ctx.fillStyle = halo
    ctx.fillRect(sx - sr * 3, sy - sr * 3, sr * 6, sr * 6)
    ctx.fillStyle = rgba(sky.sunColor, sunA)
    ctx.beginPath()
    ctx.arc(sx, sy, sr, 0, Math.PI * 2)
    ctx.fill()
  }
  if (moonA > 0.01) {
    const mx = MOON_POS[0] * w
    const my = MOON_POS[1] * h
    const halo = ctx.createRadialGradient(mx, my, 0, mx, my, 95)
    halo.addColorStop(0, `rgba(247, 237, 216, ${(0.06 + 0.07 * mood.energy) * moonA})`)
    halo.addColorStop(1, 'rgba(247, 237, 216, 0)')
    ctx.fillStyle = halo
    ctx.fillRect(mx - 95, my - 95, 190, 190)
    // серп-спрайт с прозрачным «укусом»: сквозь него видно настоящее
    // небо с гало и звёздами, а не закрашенный круг
    const sprite = getMoonSprite()
    ctx.globalAlpha = 0.9 * moonA
    ctx.drawImage(sprite, mx - 30, my - 30, 60, 60)
    ctx.globalAlpha = 1
  }

  // облака дрейфуют по небу — спрайты кучевые, тонированные временем суток
  if (sky.cloud > 0.02) {
    for (const c of CLOUDS) {
      const sprite = cloudSprites[c.sprite]!
      const cw = sprite.width * c.scale
      const ch = sprite.height * c.scale
      const cx = (((c.x0 + (tMs / 1000) * c.speed) % 1.3) - 0.15) * w
      drawTintedCloud(ctx, sprite, cx - cw / 2, c.y * h - ch / 2, cw, ch, 0.9 * c.alpha * sky.cloud, sky.cloudColor)
    }
  }

  // море: полоса от горизонта до начала луга; у горизонта светлее —
  // отражает небо, ниже темнее и глубже
  const seaTop = h * 0.6
  const seaBot = h * 0.75
  const seaGrad = ctx.createLinearGradient(0, seaTop, 0, seaBot)
  seaGrad.addColorStop(0, rgba(lightenRGB(sky.sea, 0.3), 1))
  seaGrad.addColorStop(1, rgba(sky.sea, 1))
  ctx.fillStyle = seaGrad
  ctx.fillRect(0, seaTop, w, seaBot - seaTop)
  ctx.strokeStyle = rgba(sky.rim, Math.min(0.5, sky.rimAlpha + 0.15))
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(0, seaTop)
  ctx.lineTo(w, seaTop)
  ctx.stroke()
  // световой столб от светила на воде: тёплый от солнца, прохладный от луны
  if (sunA > 0.01) {
    const sx = sky.sunPos[0] * w
    const colW = w * 0.16
    const col = ctx.createLinearGradient(sx - colW, 0, sx + colW, 0)
    col.addColorStop(0, rgba(sky.sunColor, 0))
    col.addColorStop(0.5, rgba(sky.sunColor, 0.22 * sunA * (0.5 + 0.5 * mood.energy)))
    col.addColorStop(1, rgba(sky.sunColor, 0))
    ctx.fillStyle = col
    ctx.fillRect(sx - colW, seaTop, colW * 2, seaBot - seaTop)
  }
  if (moonA > 0.01) {
    const mx = MOON_POS[0] * w
    const colW = w * 0.12
    const col = ctx.createLinearGradient(mx - colW, 0, mx + colW, 0)
    col.addColorStop(0, 'rgba(247, 237, 216, 0)')
    col.addColorStop(0.5, `rgba(247, 237, 216, ${(0.1 + 0.08 * mood.energy) * moonA})`)
    col.addColorStop(1, 'rgba(247, 237, 216, 0)')
    ctx.fillStyle = col
    ctx.fillRect(mx - colW, seaTop, colW * 2, seaBot - seaTop)
  }
  // солнечные блики на воде — мерцающие чёрточки у горизонта
  const glintA = (0.15 + 0.35 * mood.energy) * (0.4 + 0.6 * sky.sun)
  for (const s of SEA_GLINTS) {
    const a = glintA * (0.4 + 0.6 * Math.sin((tMs / 900) * s.sp + s.ph))
    ctx.strokeStyle = rgba(lightenRGB(sky.sea, 0.55), a)
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(s.x * w - s.w / 2, seaTop + s.dy * (seaBot - seaTop))
    ctx.lineTo(s.x * w + s.w / 2, seaTop + s.dy * (seaBot - seaTop))
    ctx.stroke()
  }

  // луг — питомец стоит на нём; градиент по глубине: у горизонта светлее,
  // к нижнему краю темнее — луг «ложится» под ноги зрителю
  const meadowGrad = ctx.createLinearGradient(0, h * 0.73, 0, h)
  meadowGrad.addColorStop(0, rgba(lightenRGB(sky.meadow, 0.14), 1))
  meadowGrad.addColorStop(0.5, rgba(sky.meadow, 1))
  meadowGrad.addColorStop(1, rgba(darkenRGB(sky.meadow, 0.22), 1))
  ctx.fillStyle = meadowGrad
  ctx.beginPath()
  ctx.moveTo(0, h * 0.75)
  ctx.bezierCurveTo(w * 0.25, h * 0.73, w * 0.6, h * 0.77, w, h * 0.74)
  ctx.lineTo(w, h)
  ctx.lineTo(0, h)
  ctx.closePath()
  ctx.fill()

  // запущенность: луг вянет — рыжий налёт поверх травы, тем сильнее, чем
  // дольше питомец без заботы (neglectLevel / 3 приходит с твином)
  if (mood.neglect > 0.02) {
    ctx.fillStyle = `rgba(122, 96, 44, ${(mood.neglect * 0.22).toFixed(3)})`
    ctx.beginPath()
    ctx.moveTo(0, h * 0.75)
    ctx.bezierCurveTo(w * 0.25, h * 0.73, w * 0.6, h * 0.77, w, h * 0.74)
    ctx.lineTo(w, h)
    ctx.lineTo(0, h)
    ctx.closePath()
    ctx.fill()
  }

  // светящаяся кромка луга
  ctx.strokeStyle = rgba(sky.rim, sky.rimAlpha * (0.5 + 0.5 * mood.energy))
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, h * 0.75)
  ctx.bezierCurveTo(w * 0.25, h * 0.73, w * 0.6, h * 0.77, w, h * 0.74)
  ctx.stroke()

  // полянка под лапами питомца: светлое пятно и качающиеся травинки;
  // питомец рисуется позже и стоит в центре, травинки торчат по бокам лап
  const gx = w / 2
  const gy = GROUND_Y + 8
  ctx.fillStyle = rgba(lightenRGB(sky.meadow, 0.16), 0.45)
  ctx.beginPath()
  ctx.ellipse(gx, gy, 92, 13, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.lineCap = 'round'
  ctx.lineWidth = 2.2
  for (const b of GRASS) {
    const bx = gx + b.dx * b.side
    const sway = Math.sin((tMs / 1000) * b.sp + b.ph) * 2.2
    // травинки вянут вместе с лугом: чем выше запущенность, тем суше цвет
    ctx.strokeStyle = rgba(mixRGB(lightenRGB(sky.meadow, b.light ? 0.3 : 0.13), WILT_COLOR, mood.neglect), 0.9)
    ctx.beginPath()
    ctx.moveTo(bx, gy + 2)
    ctx.quadraticCurveTo(bx + b.lean * 2.5, gy - b.h * 0.5, bx + b.lean * 5 + sway, gy - b.h)
    ctx.stroke()
  }

  // светлячки — ночная живность; днём спят
  const fireflyBase = sky.firefly * (0.3 + 0.7 * mood.energy)
  if (fireflyBase > 0.03) {
    for (const f of FIREFLIES) {
      const x = f.x0 * w + Math.sin((tMs / 1500) * f.sp + f.ph) * f.ax
      const y = f.y0 * h + Math.cos((tMs / 1200) * f.sp + f.ph * 1.7) * f.ay
      const a = fireflyBase * (0.5 + 0.5 * Math.sin(tMs / 700 + f.ph * 3))
      const dot = ctx.createRadialGradient(x, y, 0, x, y, 5)
      dot.addColorStop(0, `rgba(255, 215, 106, ${a})`)
      dot.addColorStop(1, 'rgba(255, 215, 106, 0)')
      ctx.fillStyle = dot
      ctx.fillRect(x - 5, y - 5, 10, 10)
    }
  }

  // виньетка собирает взгляд к центру
  const vg = ctx.createRadialGradient(w / 2, h * 0.55, h * 0.25, w / 2, h * 0.55, w * 0.75)
  vg.addColorStop(0, 'rgba(8, 4, 18, 0)')
  vg.addColorStop(1, `rgba(8, 4, 18, ${sky.vignette})`)
  ctx.fillStyle = vg
  ctx.fillRect(0, 0, w, h)
}

const DECOR_INK = '#3a2a4a'
const DECOR_WOOD = '#b5793f'
const DECOR_WOOD_DARK = '#8a5a2a'
const DECOR_LEAF_DARK = '#3d8f4e'

/**
 * Точки постановки декора — доли ширины и высоты сцены. Слот «луг» — левее
 * питомца, слот «море» — по центру полосы воды. Превью в магазине
 * (ItemPreview) кадрирует сцену вокруг этих же точек.
 */
export const DECOR_SPOT = {
  meadow: { x: 0.3, y: GROUND_Y + 4 },
  sea: { x: 0.7, y: 0.66 },
} as const

/** Деталь декора: эллипс с заливкой и (по умолчанию) контуром. */
function decorEllipse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string | CanvasGradient,
  stroke = true,
): void {
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) ctx.stroke()
}

/** Мягкая тень на земле под предметом декора. */
function decorShadow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(1, 0.24)
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
  g.addColorStop(0, 'rgba(12, 6, 24, 0.32)')
  g.addColorStop(1, 'rgba(12, 6, 24, 0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Пучок травы у основания предмета. */
function decorGrass(ctx: CanvasRenderingContext2D, x: number, baseY: number): void {
  ctx.strokeStyle = DECOR_LEAF_DARK
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  const tufts: [number, number, number][] = [
    [-18, -3, 9],
    [-11, 2, 12],
    [9, -2, 11],
    [17, 3, 8],
  ]
  for (const [dx, lean, h] of tufts) {
    ctx.beginPath()
    ctx.moveTo(x + dx, baseY)
    ctx.quadraticCurveTo(x + dx, baseY - h * 0.6, x + dx + lean, baseY - h)
    ctx.stroke()
  }
}

/**
 * Купленный декор сцены: слот «луг» — левее питомца (бока канваса режутся
 * cover'ом, поэтому полоса x 0.23–0.77), слот «море» — лодка качается на
 * волне. Вызывается из PetCanvas между сценой и питомцем; now — для качания,
 * дыма и полосок — живых мелочей.
 */
export function drawDecor(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  decor: { meadow: string | null; sea: string | null },
  now: number,
): void {
  // общий save: линии, прозрачность и градиенты декора не утекают в питомца
  ctx.save()
  ctx.strokeStyle = DECOR_INK
  if (decor.meadow !== null) {
    const x = w * DECOR_SPOT.meadow.x
    const y = DECOR_SPOT.meadow.y
    const kind = decor.meadow.replace(/^dec-/, '')
    if (kind === 'flower') drawFlowerDecor(ctx, x, y, now)
    if (kind === 'mushroom') drawMushroomDecor(ctx, x, y)
    if (kind === 'house') drawHouseDecor(ctx, x, y, now)
    if (kind === 'tree') drawTreeDecor(ctx, x, y, now)
  }
  if (decor.sea !== null) {
    const kind = decor.sea.replace(/^dec-/, '')
    if (kind === 'boat') drawBoatDecor(ctx, w * DECOR_SPOT.sea.x, h * DECOR_SPOT.sea.y, now)
    if (kind === 'whale') drawWhaleDecor(ctx, w * DECOR_SPOT.sea.x, h * DECOR_SPOT.sea.y + 4, now)
  }
  ctx.restore()
}

/** Клумба: три цветка разной высоты, каждый качается в своём ритме. */
function drawFlowerDecor(ctx: CanvasRenderingContext2D, x: number, baseY: number, now: number): void {
  const blooms = [
    { dx: -13, h: 26, r: 6.5, petal: '#f087b8', ph: 0 },
    { dx: 1, h: 38, r: 8, petal: '#ffb347', ph: 2.1 },
    { dx: 14, h: 21, r: 5.5, petal: '#fdf6ff', ph: 4.2 },
  ].map((b) => ({ ...b, top: x + b.dx + Math.sin(now / 1300 + b.ph) * 1.5 }))
  decorShadow(ctx, x, baseY, 24)
  // стебли
  ctx.strokeStyle = DECOR_LEAF_DARK
  ctx.lineWidth = 2.4
  ctx.lineCap = 'round'
  for (const b of blooms) {
    ctx.beginPath()
    ctx.moveTo(x + b.dx, baseY)
    ctx.quadraticCurveTo(x + b.dx - 2, baseY - b.h * 0.5, b.top, baseY - b.h)
    ctx.stroke()
  }
  // венчики: тёмная подложка даёт один чистый контур на все лепестки
  ctx.lineWidth = 2
  for (const b of blooms) {
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI * 2 * i) / 6
      decorEllipse(ctx, b.top + Math.cos(ang) * b.r * 0.8, baseY - b.h + Math.sin(ang) * b.r * 0.8, b.r * 0.62 + 1.4, b.r * 0.62 + 1.4, DECOR_INK, false)
    }
  }
  for (const b of blooms) {
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI * 2 * i) / 6
      decorEllipse(ctx, b.top + Math.cos(ang) * b.r * 0.8, baseY - b.h + Math.sin(ang) * b.r * 0.8, b.r * 0.62, b.r * 0.62, b.petal, false)
    }
    decorEllipse(ctx, b.top, baseY - b.h, b.r * 0.5, b.r * 0.5, '#f2c14e')
  }
  decorGrass(ctx, x, baseY)
}

/** Мухомор с белыми крапинками и малышом рядом. */
function drawMushroomDecor(ctx: CanvasRenderingContext2D, x: number, baseY: number): void {
  decorShadow(ctx, x + 3, baseY, 27)
  ctx.lineWidth = 2
  ctx.fillStyle = '#f4e9d3'
  ctx.beginPath()
  ctx.moveTo(x - 8, baseY)
  ctx.quadraticCurveTo(x - 7, baseY - 16, x - 6, baseY - 24)
  ctx.lineTo(x + 6, baseY - 24)
  ctx.quadraticCurveTo(x + 7, baseY - 16, x + 8, baseY)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  // пластинки под шляпкой
  decorEllipse(ctx, x, baseY - 23, 15, 4, '#e2cfa8')
  const cap = ctx.createLinearGradient(x - 12, baseY - 44, x + 14, baseY - 22)
  cap.addColorStop(0, '#f26a5c')
  cap.addColorStop(1, '#c93a33')
  ctx.fillStyle = cap
  ctx.beginPath()
  ctx.moveTo(x - 21, baseY - 23)
  ctx.bezierCurveTo(x - 21, baseY - 46, x + 21, baseY - 46, x + 21, baseY - 23)
  ctx.quadraticCurveTo(x, baseY - 20, x - 21, baseY - 23)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = 'rgba(255, 248, 236, 0.94)'
  const spots: [number, number, number, number][] = [
    [-11, -30, 3.4, 2.4],
    [-1, -39, 4, 2.8],
    [10, -32, 3, 2.2],
    [3, -27, 2.2, 1.6],
  ]
  for (const [dx, dy, rx, ry] of spots) {
    ctx.beginPath()
    ctx.ellipse(x + dx, baseY + dy, rx, ry, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  // малыш
  ctx.fillStyle = '#f4e9d3'
  ctx.fillRect(x + 16, baseY - 8, 6, 8)
  ctx.strokeRect(x + 16, baseY - 8, 6, 8)
  decorEllipse(ctx, x + 19, baseY - 9, 8, 5.5, '#d9483f')
  ctx.fillStyle = 'rgba(255, 248, 236, 0.94)'
  ctx.beginPath()
  ctx.arc(x + 17, baseY - 12, 1.6, 0, Math.PI * 2)
  ctx.fill()
  decorGrass(ctx, x - 4, baseY)
}

/** Домик: крыша, труба с дымом, тёплое окно и дверь. */
function drawHouseDecor(ctx: CanvasRenderingContext2D, x: number, baseY: number, now: number): void {
  decorShadow(ctx, x, baseY, 33)
  const w = 46
  const h = 28
  const left = x - w / 2
  const right = x + w / 2
  const top = baseY - h
  ctx.lineWidth = 2
  // дым: клубки поднимаются из трубы и тают
  for (let i = 0; i < 3; i++) {
    const t = (now / 3600 + i / 3) % 1
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.5 * (1 - t)).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(x + 14 + Math.sin(t * 5 + i) * 3, top - 27 - t * 22, 3 + t * 4, 0, Math.PI * 2)
    ctx.fill()
  }
  const wall = ctx.createLinearGradient(left, top, right, baseY)
  wall.addColorStop(0, '#ffe7b8')
  wall.addColorStop(1, '#f0c07c')
  ctx.fillStyle = wall
  ctx.fillRect(left, top, w, h)
  ctx.strokeRect(left, top, w, h)
  // дверь
  ctx.fillStyle = DECOR_WOOD_DARK
  ctx.beginPath()
  ctx.moveTo(x - 17, baseY)
  ctx.lineTo(x - 17, baseY - 13)
  ctx.quadraticCurveTo(x - 17, baseY - 19, x - 11, baseY - 19)
  ctx.quadraticCurveTo(x - 5, baseY - 19, x - 5, baseY - 13)
  ctx.lineTo(x - 5, baseY)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#f2c14e'
  ctx.beginPath()
  ctx.arc(x - 8, baseY - 10, 1.4, 0, Math.PI * 2)
  ctx.fill()
  // окно со тёплым светом и переплётом
  const win = ctx.createRadialGradient(x + 11, baseY - 15, 1, x + 11, baseY - 15, 8)
  win.addColorStop(0, '#fff6c9')
  win.addColorStop(1, '#ffc94d')
  decorEllipse(ctx, x + 11, baseY - 15, 7.5, 7.5, win)
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(x + 3.5, baseY - 15)
  ctx.lineTo(x + 18.5, baseY - 15)
  ctx.moveTo(x + 11, baseY - 22.5)
  ctx.lineTo(x + 11, baseY - 7.5)
  ctx.stroke()
  // труба (низ прячется под крышей)
  ctx.lineWidth = 2
  ctx.fillStyle = '#b9654f'
  ctx.fillRect(x + 10, top - 24, 9, 20)
  ctx.strokeRect(x + 10, top - 24, 9, 20)
  // крыша
  const roof = ctx.createLinearGradient(0, top - 22, 0, top)
  roof.addColorStop(0, '#ef6a58')
  roof.addColorStop(1, '#c9422f')
  ctx.fillStyle = roof
  ctx.beginPath()
  ctx.moveTo(left - 6, top + 1)
  ctx.lineTo(x, top - 22)
  ctx.lineTo(right + 6, top + 1)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  decorGrass(ctx, x - 20, baseY)
}

/** Парусник: грот, стаксель, флажок; качается на волне с пеной у борта. */
function drawBoatDecor(ctx: CanvasRenderingContext2D, x: number, y: number, now: number): void {
  // волны у борта — каждая мерцает в своём ритме
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  const foam: [number, number, number][] = [
    [-34, 13, 0],
    [20, 15, 2],
    [-6, 10, 4],
  ]
  for (const [dx, wave, ph] of foam) {
    const t = (Math.sin(now / 700 + ph) + 1) / 2
    ctx.globalAlpha = 0.35 + 0.5 * t
    ctx.beginPath()
    ctx.moveTo(x + dx, y + 8)
    ctx.quadraticCurveTo(x + dx + wave / 2, y + 5, x + dx + wave, y + 8)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.save()
  ctx.translate(x, y + Math.sin(now / 800) * 3)
  ctx.rotate(Math.sin(now / 900) * 0.05)
  ctx.lineWidth = 2
  // флажок
  const flap = Math.sin(now / 350) * 3
  ctx.fillStyle = '#e0483e'
  ctx.beginPath()
  ctx.moveTo(-2, -50)
  ctx.quadraticCurveTo(-16, -48 + flap, -24, -45)
  ctx.quadraticCurveTo(-14, -43 + flap * 0.5, -2, -41)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  // стаксель
  ctx.fillStyle = '#fff3d6'
  ctx.beginPath()
  ctx.moveTo(1, -40)
  ctx.quadraticCurveTo(16, -22, 22, -6)
  ctx.lineTo(1, -6)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  // грот
  const sail = ctx.createLinearGradient(-26, -40, 0, -6)
  sail.addColorStop(0, '#fffaf0')
  sail.addColorStop(1, '#f3e2bf')
  ctx.fillStyle = sail
  ctx.beginPath()
  ctx.moveTo(-2, -42)
  ctx.quadraticCurveTo(-18, -24, -27, -7)
  ctx.lineTo(-2, -7)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  // мачта
  ctx.strokeStyle = DECOR_WOOD_DARK
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(0, -50)
  ctx.lineTo(0, -2)
  ctx.stroke()
  // корпус
  const hull = ctx.createLinearGradient(0, -6, 0, 8)
  hull.addColorStop(0, '#d9884a')
  hull.addColorStop(1, '#a05a28')
  ctx.strokeStyle = DECOR_INK
  ctx.lineWidth = 2
  ctx.fillStyle = hull
  ctx.beginPath()
  ctx.moveTo(-30, -6)
  ctx.lineTo(28, -6)
  ctx.quadraticCurveTo(20, 8, 0, 8)
  ctx.quadraticCurveTo(-20, 8, -30, -6)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#e0483e'
  ctx.fillRect(-27, -5, 52, 3)
  for (const dx of [-14, 0, 14]) decorEllipse(ctx, dx, 1, 2.6, 2.6, '#fdf6ff')
  ctx.restore()
}

/** Дерево: пышная крона из шаров с яблоками, чуть покачивается. */
function drawTreeDecor(ctx: CanvasRenderingContext2D, x: number, baseY: number, now: number): void {
  decorShadow(ctx, x, baseY, 30)
  ctx.lineWidth = 2
  ctx.fillStyle = DECOR_WOOD
  ctx.beginPath()
  ctx.moveTo(x - 7, baseY)
  ctx.quadraticCurveTo(x - 4, baseY - 34, x - 4, baseY - 62)
  ctx.lineTo(x + 4, baseY - 62)
  ctx.quadraticCurveTo(x + 4, baseY - 34, x + 7, baseY)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  // крона: тёмная подложка даёт один чистый контур на все шары
  const sway = Math.sin(now / 1900) * 1.5
  const puffs: [number, number, number][] = [
    [0, -84, 26],
    [-20, -68, 17],
    [20, -68, 17],
    [-11, -98, 15],
    [11, -98, 15],
    [0, -106, 12],
  ]
  const crown = x + sway
  for (const [dx, dy, r] of puffs) decorEllipse(ctx, crown + dx, baseY + dy, r + 1.5, r + 1.5, DECOR_INK, false)
  for (const [dx, dy, r] of puffs) decorEllipse(ctx, crown + dx, baseY + dy, r, r, '#4fae5e', false)
  // свет сверху слева
  const lit: [number, number, number][] = [
    [-11, -98, 11],
    [0, -106, 9],
    [-20, -68, 11],
  ]
  for (const [dx, dy, r] of lit) decorEllipse(ctx, crown + dx, baseY + dy, r, r, '#74cc7c', false)
  // яблоки
  const apples: [number, number][] = [
    [-19, -76],
    [13, -88],
    [-3, -58],
  ]
  for (const [dx, dy] of apples) decorEllipse(ctx, crown + dx, baseY + dy, 3.2, 3.2, '#e0483e')
  decorGrass(ctx, x, baseY)
}

/** Кит: всплывает, пускает фонтанчик и машет хвостом. */
function drawWhaleDecor(ctx: CanvasRenderingContext2D, x: number, y: number, now: number): void {
  ctx.save()
  ctx.translate(x, y + Math.sin(now / 2600) * 1.5)
  ctx.scale(1.25, 1.25)
  ctx.lineWidth = 1.6
  // фонтанчик: чуть меньше половины цикла вода летит вверх и тает
  const spout = (now % 2600) / 2600
  if (spout < 0.45) {
    const k = spout / 0.45
    const water = `rgba(200, 236, 255, ${(0.85 * (1 - k)).toFixed(3)})`
    const top = -15 - 20 * k
    ctx.strokeStyle = water
    ctx.fillStyle = water
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(-8, -15)
    ctx.quadraticCurveTo(-11, -15 - 10 * k, -8 - 7 * k, top)
    ctx.moveTo(-8, -15)
    ctx.quadraticCurveTo(-5, -15 - 10 * k, -8 + 7 * k, top)
    ctx.stroke()
    for (const side of [-1, 1]) {
      ctx.beginPath()
      ctx.arc(-8 + side * 7 * k, top, 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.lineWidth = 2
  }
  // хвост
  ctx.save()
  ctx.translate(-25, 2)
  ctx.rotate(-0.5 + Math.sin(now / 1300) * 0.25)
  ctx.fillStyle = '#4f80c8'
  ctx.beginPath()
  ctx.moveTo(0, 3)
  ctx.quadraticCurveTo(-9, 0, -13, -10)
  ctx.quadraticCurveTo(-6, -7, -2, -6)
  ctx.quadraticCurveTo(-3, -1, 0, 3)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
  // спина
  const body = ctx.createLinearGradient(0, -20, 0, 8)
  body.addColorStop(0, '#6fa6e8')
  body.addColorStop(1, '#3f6fb8')
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.moveTo(-26, 6)
  ctx.bezierCurveTo(-24, -12, -4, -20, 10, -12)
  ctx.quadraticCurveTo(22, -6, 27, 6)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#1f2a44'
  ctx.beginPath()
  ctx.arc(14, -6, 1.8, 0, Math.PI * 2)
  ctx.fill()
  // пена по ватерлинии
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
  ctx.beginPath()
  ctx.moveTo(-36, 7)
  ctx.quadraticCurveTo(0, 11, 35, 7)
  ctx.stroke()
  ctx.restore()
}

/* ---------- события на сцене ---------- */

/**
 * Случайное событие: звёздочка мерцает в небе, бабочка порхает над лугом,
 * пузырьки всплывают над травой. Тёплое пульсирующее сияние вокруг —
 * приглашение тапнуть. alpha гаснет к концу окна события.
 */
export function drawSceneEvent(
  ctx: CanvasRenderingContext2D,
  kind: SceneEventKind,
  x: number,
  y: number,
  now: number,
  alpha: number,
): void {
  if (alpha <= 0.01) return
  ctx.save()
  ctx.globalAlpha = alpha
  const pulse = 0.5 + 0.5 * Math.sin(now / 300)
  const glow = ctx.createRadialGradient(x, y, 0, x, y, 30)
  glow.addColorStop(0, `rgba(255, 224, 130, ${(0.22 + 0.2 * pulse).toFixed(3)})`)
  glow.addColorStop(1, 'rgba(255, 224, 130, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(x - 30, y - 30, 60, 60)
  if (kind === 'star') drawEventStar(ctx, x, y, now)
  if (kind === 'butterfly') drawEventButterfly(ctx, x, y, now)
  if (kind === 'bubbles') drawEventBubbles(ctx, x, y, now)
  ctx.restore()
}

function drawEventStar(ctx: CanvasRenderingContext2D, x: number, y: number, now: number): void {
  ctx.save()
  ctx.translate(x, y + Math.sin(now / 700) * 3)
  ctx.rotate(Math.sin(now / 1100) * 0.25)
  const twinkle = 1 + Math.sin(now / 180) * 0.12
  ctx.scale(twinkle, twinkle)
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 13 : 5.5
    const a = (Math.PI * i) / 5 - Math.PI / 2
    const px = Math.cos(a) * r
    const py = Math.sin(a) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fillStyle = '#ffd76a'
  ctx.fill()
  ctx.strokeStyle = '#d9a832'
  ctx.lineWidth = 1.5
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)'
  ctx.beginPath()
  ctx.arc(0, 0, 2.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawEventButterfly(ctx: CanvasRenderingContext2D, x: number, y: number, now: number): void {
  const flap = Math.abs(Math.sin(now / 140))
  ctx.save()
  ctx.translate(x, y + Math.sin(now / 600) * 4)
  ctx.fillStyle = '#f087b8'
  ctx.strokeStyle = '#b35574'
  ctx.lineWidth = 1.4
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    ctx.beginPath()
    ctx.ellipse(8 * flap, -3, 9 * flap, 6, -0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(6 * flap, 5, 6 * flap, 4.5, 0.4, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
  ctx.fillStyle = '#5c4a6a'
  ctx.beginPath()
  ctx.ellipse(0, 0, 1.8, 7, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawEventBubbles(ctx: CanvasRenderingContext2D, x: number, y: number, now: number): void {
  const offs: [number, number, number][] = [
    [-10, 4, 7],
    [8, -2, 9],
    [-1, 9, 6],
  ]
  ctx.save()
  ctx.strokeStyle = '#8fd3ff'
  ctx.lineWidth = 1.6
  for (const [dx, dy, r] of offs) {
    const bob = Math.sin(now / 450 + dx) * 3
    ctx.beginPath()
    ctx.arc(x + dx, y + dy + bob, r, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(205, 234, 255, 0.45)'
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)'
    ctx.beginPath()
    ctx.arc(x + dx - r * 0.3, y + dy + bob - r * 0.3, r * 0.22, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/* ---------- превью декора в магазине ---------- */

/** Одна фигура декора в произвольной точке (в единицах сцены): x — центр
 * предмета, baseY — точка опоры (земля для луга, ватерлиния для моря).
 * Превью в магазине рисует предмет крупно, вне привязки к слоту сцены. */
export function drawDecorItem(ctx: CanvasRenderingContext2D, id: string, x: number, baseY: number, now: number): void {
  switch (id.replace(/^dec-/, '')) {
    case 'flower':
      drawFlowerDecor(ctx, x, baseY, now)
      break
    case 'mushroom':
      drawMushroomDecor(ctx, x, baseY)
      break
    case 'house':
      drawHouseDecor(ctx, x, baseY, now)
      break
    case 'tree':
      drawTreeDecor(ctx, x, baseY, now)
      break
    case 'boat':
      drawBoatDecor(ctx, x, baseY, now)
      break
    case 'whale':
      drawWhaleDecor(ctx, x, baseY, now)
      break
  }
}

/** Сцена-подложка превью: всегда полдень и ухоженный луг — как в игре днём. */
const PREVIEW_SKY = sampleDayCycle(12)

/** Масштаб фигуры и её точка опоры в карточке (доля высоты карточки). */
const PREVIEW_FIGURES: Record<string, { scale: number; ground: number }> = {
  'dec-flower': { scale: 1.45, ground: 0.8 },
  'dec-mushroom': { scale: 1.4, ground: 0.8 },
  'dec-house': { scale: 1.15, ground: 0.8 },
  'dec-tree': { scale: 0.78, ground: 0.86 },
  'dec-boat': { scale: 1.3, ground: 0.62 },
  'dec-whale': { scale: 1.5, ground: 0.66 },
}

/**
 * Превью декора для карточки магазина: чистая мини-сцена — полдень, внизу
 * полоса луга или моря — и крупная фигура по центру. Кадр живой сцены в
 * маленькой карточке читался плохо: горизонт резал карточку, предмет тонул
 * в небе. Фигура та же, что стоит на сцене (drawDecorItem).
 */
export function drawDecorPreview(ctx: CanvasRenderingContext2D, w: number, h: number, id: string, now: number): void {
  const sea = id === 'dec-boat' || id === 'dec-whale'
  const seaTop = h * 0.52
  const groundY = h * 0.78
  // небо — тем же полуденным цветом, что в живой сцене
  let g = ctx.createLinearGradient(0, 0, 0, sea ? seaTop : groundY)
  g.addColorStop(0, rgba(PREVIEW_SKY.skyMid, 1))
  g.addColorStop(1, rgba(PREVIEW_SKY.skyBot, 1))
  ctx.fillStyle = g
  ctx.fillRect(0, 0, w, sea ? seaTop : groundY)
  if (sea) {
    g = ctx.createLinearGradient(0, seaTop, 0, h)
    g.addColorStop(0, rgba(lightenRGB(PREVIEW_SKY.sea, 0.3), 1))
    g.addColorStop(1, rgba(PREVIEW_SKY.sea, 1))
    ctx.fillStyle = g
    ctx.fillRect(0, seaTop, w, h - seaTop)
    // блики на воде — пара светлых чёрточек, как у горизонта в живой сцене
    const glints: [number, number, number][] = [
      [-w * 0.22, 5, 14],
      [w * 0.16, 12, 18],
    ]
    ctx.strokeStyle = rgba(lightenRGB(PREVIEW_SKY.sea, 0.55), 0.8)
    ctx.lineWidth = 1.5
    for (const [dx, dy, wl] of glints) {
      ctx.beginPath()
      ctx.moveTo(w / 2 + dx - wl / 2, seaTop + dy)
      ctx.lineTo(w / 2 + dx + wl / 2, seaTop + dy)
      ctx.stroke()
    }
  } else {
    g = ctx.createLinearGradient(0, groundY, 0, h)
    g.addColorStop(0, rgba(lightenRGB(PREVIEW_SKY.meadow, 0.14), 1))
    g.addColorStop(1, rgba(darkenRGB(PREVIEW_SKY.meadow, 0.22), 1))
    ctx.fillStyle = g
    ctx.fillRect(0, groundY, w, h - groundY)
  }
  const fig = PREVIEW_FIGURES[id] ?? { scale: 1.2, ground: 0.8 }
  ctx.save()
  ctx.translate(w / 2, h * fig.ground)
  ctx.scale(fig.scale, fig.scale)
  ctx.strokeStyle = DECOR_INK
  drawDecorItem(ctx, id, 0, 0, now)
  ctx.restore()
}
