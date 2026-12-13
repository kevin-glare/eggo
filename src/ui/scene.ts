import type { SceneEventKind } from '../game/types'
import type { DayPalette, RGB } from './dayCycle'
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

/** Натуральная палитра декора: дерево, листва. Объём даёт градиент,
 * контуров нет — так предметы дружат с мягким небом и морем сцены. */
const DECOR_LEAF_LIGHT = '#8cc47a'
const DECOR_LEAF = '#5f9e4c'
const DECOR_LEAF_DARK = '#3c7a38'

/**
 * Точки постановки декора — доли ширины и высоты сцены. Слот «луг» — левее
 * питомца, слот «море» — по центру полосы воды. Превью в магазине
 * (ItemPreview) кадрирует сцену вокруг этих же точек.
 */
export const DECOR_SPOT = {
  meadow: { x: 0.3, y: GROUND_Y + 4 },
  sea: { x: 0.7, y: 0.66 },
} as const

/** Объёмный шар без контура: свет сверху-слева, затемнение к краю. */
function decorBall(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  light: string,
  base: string,
  dark: string,
): void {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.12, x, y, r * 1.02)
  g.addColorStop(0, light)
  g.addColorStop(0.55, base)
  g.addColorStop(1, dark)
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
}

/** Вертикальный градиент между двумя точками — базовая заливка фигур. */
function decorVGrad(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  top: string,
  bottom: string,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  return g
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
  ctx.strokeStyle = 'rgba(84, 144, 72, 0.8)'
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
 * cover'ом, поэтому полоса x 0.23–0.77), слот «море» — парусник или кит
 * живут на волне. Вызывается из PetCanvas между сценой и питомцем; now —
 * для качания, дыма и полосок — живых мелочей.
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
    { dx: -13, h: 26, r: 6.5, ph: 0, light: '#f8b8d0', base: '#ef8bb0', dark: '#c96a94' },
    { dx: 1, h: 38, r: 8, ph: 2.1, light: '#ffc984', base: '#ffa14e', dark: '#d97e2e' },
    { dx: 14, h: 21, r: 5.5, ph: 4.2, light: '#ffffff', base: '#f7efe2', dark: '#d3c3a6' },
  ].map((b) => ({ ...b, top: x + b.dx + Math.sin(now / 1300 + b.ph) * 1.5 }))
  decorShadow(ctx, x, baseY, 24)
  // стебли с мягким изгибом
  ctx.strokeStyle = 'rgba(74, 132, 62, 0.9)'
  ctx.lineWidth = 2.4
  ctx.lineCap = 'round'
  for (const b of blooms) {
    ctx.beginPath()
    ctx.moveTo(x + b.dx, baseY)
    ctx.quadraticCurveTo(x + b.dx - 2, baseY - b.h * 0.5, b.top, baseY - b.h)
    ctx.stroke()
    // лист на стебле
    const ly = baseY - b.h * 0.4
    ctx.fillStyle = 'rgba(106, 168, 92, 0.95)'
    ctx.beginPath()
    ctx.ellipse(x + b.dx + 4, ly, 5, 2, -0.5, 0, Math.PI * 2)
    ctx.fill()
  }
  // венчики: ровные круглые лепестки в два ряда, сверху золотая серединка
  for (const b of blooms) {
    const cy = baseY - b.h
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI * 2 * i) / 6 + Math.PI / 6
      decorBall(ctx, b.top + Math.cos(ang) * b.r * 0.78, cy + Math.sin(ang) * b.r * 0.78, b.r * 0.52, b.base, b.dark, b.dark)
    }
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI * 2 * i) / 6
      decorBall(ctx, b.top + Math.cos(ang) * b.r * 0.72, cy + Math.sin(ang) * b.r * 0.72, b.r * 0.46, b.light, b.base, b.base)
    }
    decorBall(ctx, b.top, cy, b.r * 0.45, '#ffe28a', '#f2b73e', '#c9861e')
    // тычинки
    ctx.fillStyle = 'rgba(122, 84, 20, 0.5)'
    for (let i = 0; i < 3; i++) {
      ctx.beginPath()
      ctx.arc(b.top - 1.5 + i * 1.5, cy - 0.5 + (i % 2) * 1.4, 0.6, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  decorGrass(ctx, x, baseY)
}

/** Мухомор с белыми крапинками и малышом рядом. */
function drawMushroomDecor(ctx: CanvasRenderingContext2D, x: number, baseY: number): void {
  decorShadow(ctx, x + 3, baseY, 27)
  // ножка: тёплый крем с тенью справа
  ctx.fillStyle = decorVGrad(ctx, x - 8, baseY - 26, x + 8, baseY, '#f8efdc', '#cdb587')
  ctx.beginPath()
  ctx.moveTo(x - 8, baseY)
  ctx.quadraticCurveTo(x - 7, baseY - 16, x - 6, baseY - 24)
  ctx.lineTo(x + 6, baseY - 24)
  ctx.quadraticCurveTo(x + 7, baseY - 16, x + 8, baseY)
  ctx.closePath()
  ctx.fill()
  // пластинки под шляпкой — мягкая тень, а не линия
  ctx.fillStyle = 'rgba(150, 108, 70, 0.35)'
  ctx.beginPath()
  ctx.ellipse(x, baseY - 23, 15, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  // шляпка: купол со светом сверху-слева
  ctx.fillStyle = decorVGrad(ctx, x - 21, baseY - 48, x + 18, baseY - 20, '#e8705c', '#8e2e24')
  ctx.beginPath()
  ctx.moveTo(x - 21, baseY - 23)
  ctx.bezierCurveTo(x - 21, baseY - 46, x + 21, baseY - 46, x + 21, baseY - 23)
  ctx.quadraticCurveTo(x, baseY - 20, x - 21, baseY - 23)
  ctx.closePath()
  ctx.fill()
  // глянец
  ctx.save()
  ctx.translate(x - 7, baseY - 36)
  ctx.rotate(-0.55)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)'
  ctx.beginPath()
  ctx.ellipse(0, 0, 6.5, 2.6, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // крапинки
  ctx.fillStyle = 'rgba(255, 250, 240, 0.92)'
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
  // малыш: своя маленькая ножка и шляпка с бликом
  ctx.fillStyle = decorVGrad(ctx, x + 16, baseY, x + 22, baseY - 8, '#f8efdc', '#cdb587')
  ctx.fillRect(x + 16, baseY - 8, 6, 8)
  ctx.fillStyle = decorVGrad(ctx, x + 11, baseY - 16, x + 27, baseY - 8, '#e8705c', '#8e2e24')
  ctx.beginPath()
  ctx.ellipse(x + 19, baseY - 9, 8, 5.5, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.4)'
  ctx.beginPath()
  ctx.ellipse(x + 16, baseY - 12, 2.6, 1.2, -0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 250, 240, 0.92)'
  ctx.beginPath()
  ctx.arc(x + 21, baseY - 11, 1.4, 0, Math.PI * 2)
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
  // дым: клубки поднимаются из трубы и тают
  for (let i = 0; i < 3; i++) {
    const t = (now / 3600 + i / 3) % 1
    ctx.fillStyle = `rgba(255, 255, 255, ${(0.5 * (1 - t)).toFixed(3)})`
    ctx.beginPath()
    ctx.arc(x + 14 + Math.sin(t * 5 + i) * 3, top - 16 - t * 12, 2.5 + t * 3, 0, Math.PI * 2)
    ctx.fill()
  }
  // стены: кремовая штукатурка, темнее к низу
  ctx.fillStyle = decorVGrad(ctx, left, top, left, baseY, '#f8ecd0', '#dfc08e')
  ctx.fillRect(left, top, w, h)
  // доски стен — едва заметные линии
  ctx.strokeStyle = 'rgba(150, 112, 64, 0.22)'
  ctx.lineWidth = 1
  for (const k of [0.38, 0.72]) {
    ctx.beginPath()
    ctx.moveTo(left, top + h * k)
    ctx.lineTo(right, top + h * k)
    ctx.stroke()
  }
  // дверь: дерево с объёмом и ручкой
  ctx.fillStyle = decorVGrad(ctx, x - 17, baseY - 20, x - 5, baseY, '#96683f', '#5f3f26')
  ctx.beginPath()
  ctx.moveTo(x - 17, baseY)
  ctx.lineTo(x - 17, baseY - 13)
  ctx.quadraticCurveTo(x - 17, baseY - 19, x - 11, baseY - 19)
  ctx.quadraticCurveTo(x - 5, baseY - 19, x - 5, baseY - 13)
  ctx.lineTo(x - 5, baseY)
  ctx.closePath()
  ctx.fill()
  decorBall(ctx, x - 8, baseY - 10, 1.5, '#ffe28a', '#f2b73e', '#c9861e')
  // окно: тёплое свечение + мягкая рама
  const win = ctx.createRadialGradient(x + 11, baseY - 15, 1, x + 11, baseY - 15, 8)
  win.addColorStop(0, '#fff8d2')
  win.addColorStop(1, '#f5b23e')
  ctx.fillStyle = win
  ctx.beginPath()
  ctx.arc(x + 11, baseY - 15, 7.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(96, 62, 30, 0.75)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(x + 3.5, baseY - 15)
  ctx.lineTo(x + 18.5, baseY - 15)
  ctx.moveTo(x + 11, baseY - 22.5)
  ctx.lineTo(x + 11, baseY - 7.5)
  ctx.stroke()
  // труба: кирпич со швом-крышкой (низ прячется под крышей)
  ctx.fillStyle = decorVGrad(ctx, x + 10, top - 24, x + 19, top - 4, '#b06a50', '#83493a')
  ctx.fillRect(x + 10, top - 24, 9, 20)
  ctx.fillStyle = '#96543f'
  ctx.fillRect(x + 8.6, top - 26, 11.8, 3.5)
  // крыша: черепица с бликом на коньке
  ctx.fillStyle = decorVGrad(ctx, 0, top - 22, 0, top + 1, '#d4604a', '#8e3526')
  ctx.beginPath()
  ctx.moveTo(left - 6, top + 1)
  ctx.lineTo(x, top - 22)
  ctx.lineTo(right + 6, top + 1)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 224, 200, 0.5)'
  ctx.lineWidth = 1.6
  ctx.beginPath()
  ctx.moveTo(left - 4, top - 1)
  ctx.lineTo(x, top - 20)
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
  // флажок: красный с тёмной кромкой
  const flap = Math.sin(now / 350) * 3
  ctx.fillStyle = decorVGrad(ctx, -24, -50, 0, -41, '#ef6a58', '#b53a2e')
  ctx.beginPath()
  ctx.moveTo(-2, -50)
  ctx.quadraticCurveTo(-16, -48 + flap, -24, -45)
  ctx.quadraticCurveTo(-14, -43 + flap * 0.5, -2, -41)
  ctx.closePath()
  ctx.fill()
  // стаксель: кремовый парус со швом
  ctx.fillStyle = decorVGrad(ctx, 1, -40, 22, -6, '#fffdf4', '#e4d9bc')
  ctx.beginPath()
  ctx.moveTo(1, -40)
  ctx.quadraticCurveTo(16, -22, 22, -6)
  ctx.lineTo(1, -6)
  ctx.closePath()
  ctx.fill()
  // грот: светлее к мачте
  ctx.fillStyle = decorVGrad(ctx, -27, -40, 0, -6, '#fffaf0', '#e2d2ae')
  ctx.beginPath()
  ctx.moveTo(-2, -42)
  ctx.quadraticCurveTo(-18, -24, -27, -7)
  ctx.lineTo(-2, -7)
  ctx.closePath()
  ctx.fill()
  // швы парусов — едва заметные линии
  ctx.strokeStyle = 'rgba(150, 130, 90, 0.28)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(-8, -32)
  ctx.quadraticCurveTo(-15, -22, -19, -12)
  ctx.moveTo(7, -30)
  ctx.quadraticCurveTo(12, -20, 15, -11)
  ctx.stroke()
  // мачта: дерево с бликом
  ctx.fillStyle = decorVGrad(ctx, -1.6, 0, 1.6, 0, '#8a6242', '#5f3f26')
  ctx.fillRect(-1.6, -50, 3.2, 48)
  // корпус: дерево, темнее к килю, светлый фальшборт сверху
  ctx.fillStyle = decorVGrad(ctx, 0, -6, 0, 8, '#a5794f', '#63432a')
  ctx.beginPath()
  ctx.moveTo(-30, -6)
  ctx.lineTo(28, -6)
  ctx.quadraticCurveTo(20, 8, 0, 8)
  ctx.quadraticCurveTo(-20, 8, -30, -6)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 236, 204, 0.55)'
  ctx.fillRect(-27, -5.4, 52, 2.2)
  ctx.fillStyle = '#c9503e'
  ctx.fillRect(-27, -3.4, 52, 2.4)
  // иллюминаторы: объёмные шарики со светом
  for (const dx of [-14, 0, 14]) decorBall(ctx, dx, 1, 2.6, '#ffffff', '#e8d9c4', '#b09a7e')
  ctx.restore()
}

/** Дерево: пышная крона из шаров с яблоками, чуть покачивается. */
function drawTreeDecor(ctx: CanvasRenderingContext2D, x: number, baseY: number, now: number): void {
  decorShadow(ctx, x, baseY, 30)
  // ствол: дерево с бликом слева
  ctx.fillStyle = decorVGrad(ctx, x - 7, 0, x + 7, 0, '#96683f', '#5a3d24')
  ctx.beginPath()
  ctx.moveTo(x - 7, baseY)
  ctx.quadraticCurveTo(x - 4, baseY - 34, x - 4, baseY - 62)
  ctx.lineTo(x + 4, baseY - 62)
  ctx.quadraticCurveTo(x + 4, baseY - 34, x + 7, baseY)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 226, 180, 0.35)'
  ctx.beginPath()
  ctx.moveTo(x - 4.6, baseY - 2)
  ctx.quadraticCurveTo(x - 2.6, baseY - 34, x - 2.6, baseY - 60)
  ctx.lineTo(x - 1.4, baseY - 60)
  ctx.quadraticCurveTo(x - 1.8, baseY - 34, x - 2.4, baseY - 2)
  ctx.closePath()
  ctx.fill()
  // крона: объёмные шары листвы, свет сверху-слева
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
  for (const [dx, dy, r] of puffs) decorBall(ctx, crown + dx, baseY + dy, r + 1.5, '#4e8a44', '#3c7a38', '#2e5f2a')
  for (const [dx, dy, r] of puffs) decorBall(ctx, crown + dx, baseY + dy, r, DECOR_LEAF_LIGHT, DECOR_LEAF, DECOR_LEAF_DARK)
  // яблоки с бликом
  const apples: [number, number][] = [
    [-19, -76],
    [13, -88],
    [-3, -58],
  ]
  for (const [dx, dy] of apples) {
    decorBall(ctx, crown + dx, baseY + dy, 3.2, '#f08a6a', '#e0533f', '#a83228')
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)'
    ctx.beginPath()
    ctx.arc(crown + dx - 1, baseY + dy - 1, 0.9, 0, Math.PI * 2)
    ctx.fill()
  }
  decorGrass(ctx, x, baseY)
}

/** Кит: всплывает, пускает фонтанчик и машет хвостом. */
function drawWhaleDecor(ctx: CanvasRenderingContext2D, x: number, y: number, now: number): void {
  ctx.save()
  ctx.translate(x, y + Math.sin(now / 2600) * 1.5)
  ctx.scale(1.25, 1.25)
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
  }
  // хвост
  ctx.save()
  ctx.translate(-25, 2)
  ctx.rotate(-0.5 + Math.sin(now / 1300) * 0.25)
  ctx.fillStyle = decorVGrad(ctx, -13, -10, 0, 3, '#6f9ed6', '#3d68a8')
  ctx.beginPath()
  ctx.moveTo(0, 3)
  ctx.quadraticCurveTo(-9, 0, -13, -10)
  ctx.quadraticCurveTo(-6, -7, -2, -6)
  ctx.quadraticCurveTo(-3, -1, 0, 3)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  // спина: светлее к гребню, темнее к воде
  const bodyGrad = decorVGrad(ctx, 0, -20, 0, 8, '#8ab6e8', '#3d68a8')
  const bodyPath = () => {
    ctx.beginPath()
    ctx.moveTo(-26, 6)
    ctx.bezierCurveTo(-24, -12, -4, -20, 10, -12)
    ctx.quadraticCurveTo(22, -6, 27, 6)
    ctx.closePath()
  }
  ctx.fillStyle = bodyGrad
  bodyPath()
  ctx.fill()
  // брюшко: светлая полоса по низу, спрятана в силуэт тела
  ctx.save()
  bodyPath()
  ctx.clip()
  ctx.fillStyle = 'rgba(228, 240, 255, 0.55)'
  ctx.beginPath()
  ctx.ellipse(0, 7, 24, 6, 0, 0, Math.PI * 2)
  ctx.fill()
  // блик по гребню спины
  ctx.fillStyle = 'rgba(255, 255, 255, 0.3)'
  ctx.beginPath()
  ctx.ellipse(-4, -14, 16, 3, -0.12, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // глаз с бликом
  ctx.fillStyle = '#1f2a44'
  ctx.beginPath()
  ctx.arc(14, -6, 1.8, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)'
  ctx.beginPath()
  ctx.arc(13.4, -6.6, 0.6, 0, Math.PI * 2)
  ctx.fill()
  // пена по ватерлинии
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.7)'
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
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

/** Габариты фигур относительно точки постановки (слева/справа/сверху/снизу,
 *  с учётом качания, дыма и внутреннего масштаба кита). По ним иконка
 *  вписывается в карточку целиком, без обрезки. */
const DECOR_BOUNDS: Record<string, { left: number; right: number; top: number; bottom: number }> = {
  'dec-flower': { left: -26, right: 28, top: -50, bottom: 6 },
  'dec-mushroom': { left: -22, right: 28, top: -44, bottom: 3 },
  'dec-house': { left: -30, right: 30, top: -62, bottom: 3 },
  'dec-tree': { left: -26, right: 26, top: -122, bottom: 6 },
  'dec-boat': { left: -37, right: 37, top: -54, bottom: 10 },
  'dec-whale': { left: -46, right: 45, top: -45, bottom: 14 },
}

/** Иконка декора для карточки магазина: фигура вписана в поле w×h — центр
 *  габаритов по середине плитки, низ габаритов у нижнего края. Поле и
 *  подсветку даёт плитка (CSS или цветной фон превью). */
export function drawDecorIcon(ctx: CanvasRenderingContext2D, w: number, h: number, id: string, now: number): void {
  const b = DECOR_BOUNDS[id] ?? { left: -30, right: 30, top: -60, bottom: 6 }
  const s = Math.min((w - 8) / (b.right - b.left), (h - 8) / (b.bottom - b.top))
  ctx.save()
  ctx.translate(w / 2 - ((b.left + b.right) / 2) * s, h * 0.96 - b.bottom * s)
  ctx.scale(s, s)
  drawDecorItem(ctx, id, 0, 0, now)
  ctx.restore()
}
