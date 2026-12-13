/**
 * Зимняя тема: падающий снег, ёлочка с гирляндой, снеговик и сугробы.
 * Только добавляет декор поверх базовой сцены: небо, море и луг остаются
 * обычными. Ночью снег и огоньки читаются чуть ярче. Позиции
 * детерминированы — никакого Math.random на кадре.
 */
import type { DayPalette } from '../dayCycle'

interface Flake {
  /** стартовая доля ширины сцены; fall — доля высоты сцены в секунду */
  x0: number
  s: number
  fall: number
  /** фазы синус-дрейфа по горизонтали и покачивания */
  ph: number
  amp: number
}

const FLAKES: Flake[] = [
  { x0: 0.24, s: 1, fall: 0.055, ph: 0, amp: 0.014 },
  { x0: 0.3, s: 0.7, fall: 0.042, ph: 1.7, amp: 0.02 },
  { x0: 0.35, s: 1.2, fall: 0.068, ph: 3.4, amp: 0.01 },
  { x0: 0.41, s: 0.8, fall: 0.05, ph: 0.9, amp: 0.018 },
  { x0: 0.47, s: 1, fall: 0.06, ph: 4.8, amp: 0.013 },
  { x0: 0.53, s: 0.6, fall: 0.038, ph: 2.6, amp: 0.022 },
  { x0: 0.58, s: 1.1, fall: 0.065, ph: 5.5, amp: 0.011 },
  { x0: 0.63, s: 0.75, fall: 0.046, ph: 1.1, amp: 0.019 },
  { x0: 0.68, s: 1.25, fall: 0.07, ph: 3.9, amp: 0.009 },
  { x0: 0.74, s: 0.85, fall: 0.052, ph: 0.4, amp: 0.016 },
  { x0: 0.79, s: 0.65, fall: 0.04, ph: 2.2, amp: 0.021 },
  { x0: 0.26, s: 0.9, fall: 0.048, ph: 5.1, amp: 0.015 },
  { x0: 0.33, s: 0.7, fall: 0.044, ph: 4.2, amp: 0.017 },
  { x0: 0.4, s: 1.05, fall: 0.058, ph: 1.5, amp: 0.012 },
  { x0: 0.46, s: 0.65, fall: 0.039, ph: 3.1, amp: 0.02 },
  { x0: 0.52, s: 0.95, fall: 0.054, ph: 5.9, amp: 0.014 },
  { x0: 0.59, s: 0.7, fall: 0.043, ph: 0.7, amp: 0.018 },
  { x0: 0.66, s: 1.15, fall: 0.066, ph: 4.5, amp: 0.01 },
  { x0: 0.72, s: 0.8, fall: 0.05, ph: 2.9, amp: 0.015 },
  { x0: 0.77, s: 0.6, fall: 0.037, ph: 1.9, amp: 0.02 },
  { x0: 0.28, s: 1.1, fall: 0.062, ph: 5.3, amp: 0.011 },
  { x0: 0.37, s: 0.75, fall: 0.047, ph: 0.2, amp: 0.016 },
  { x0: 0.45, s: 0.9, fall: 0.056, ph: 3.7, amp: 0.013 },
  { x0: 0.55, s: 0.7, fall: 0.045, ph: 2.4, amp: 0.019 },
  { x0: 0.64, s: 1, fall: 0.059, ph: 6.1, amp: 0.012 },
]

/** x, y — доли сцены; r — радиус основания. «Резиновая» сцена прижимает канвас
    к низу и режет бока (object-fit: cover), поэтому держимся полосы
    x ≈ 0.23–0.77 — она видна на любом экране, от широкого до высокого. */
const DRIFTS = [
  { x: 0.155, y: 0.9, r: 22 },
  { x: 0.76, y: 0.895, r: 18 },
  { x: 0.46, y: 0.925, r: 14 },
]

const TREE = { x: 0.8, y: 0.92, h: 118 }
const SNOWMAN = { x: 0.155, y: 0.9, s: 1.65 }

/** Фейерверки: каждая вспышка живёт на своём цикле — цикл 4 секунды,
    первые 0.8 с заряд летит вверх, затем 1.6 с шар расцветает и гаснет.
    Позиции и цвета детерминированы, расписание разнесено фазами. */
const FIREWORKS = [
  { x0: 0.32, y0: 0.18, ph: 0, hue: '#ffd66a' },
  { x0: 0.52, y0: 0.12, ph: 2.1, hue: '#9ad8ff' },
  { x0: 0.66, y0: 0.22, ph: 4.3, hue: '#ff8a7a' },
  { x0: 0.42, y0: 0.26, ph: 6.4, hue: '#c9f76f' },
]
const FW_CYCLE = 4
const FW_RISE = 0.8
const FW_BLOOM = 1.6

/** Подарки под ёлкой: коробка с лентой. x — доля высоты ёлки влево/вправо. */
const GIFTS = [
  { dx: -0.3, s: 0.5, box: '#d64545', ribbon: '#ffe9a8' },
  { dx: 0.28, s: 0.4, box: '#4f7fd6', ribbon: '#ffe9a8' },
  { dx: -0.1, s: 0.3, box: '#e8b84a', ribbon: '#d64545' },
]

export function drawWinter(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tMs: number,
  sky: DayPalette,
): void {
  const t = tMs / 1000
  // ночью декор подсвечивается холодным светом, чтобы не тонул в тёмном небе
  const night = sky.star
  // море замёрзло: ледяная корка от 0.6 до 0.75 высоты (полоса моря в сцене).
  // Днём бледно-голубой лёд, ночью темнеет; сверху светлее — у горизонта.
  const iceTop = `rgb(${205 - 60 * night}, ${226 - 55 * night}, ${240 - 50 * night})`
  const iceBot = `rgb(${165 - 45 * night}, ${195 - 45 * night}, ${218 - 42 * night})`
  const iceGrad = ctx.createLinearGradient(0, h * 0.6, 0, h * 0.75)
  iceGrad.addColorStop(0, iceTop)
  iceGrad.addColorStop(1, iceBot)
  ctx.fillStyle = iceGrad
  ctx.fillRect(0, h * 0.6, w, h * 0.15)
  // трещинки и блики на льду: детерминированные горизонтальные штрихи
  ctx.strokeStyle = `rgba(255, 255, 255, ${0.35 - 0.15 * night})`
  ctx.lineWidth = 1
  const CRACKS = [
    { x0: 0.24, y0: 0.63, len: 0.13, dy: 0.006 },
    { x0: 0.45, y0: 0.67, len: 0.18, dy: -0.004 },
    { x0: 0.68, y0: 0.635, len: 0.1, dy: 0.005 },
    { x0: 0.3, y0: 0.71, len: 0.15, dy: 0.003 },
    { x0: 0.58, y0: 0.725, len: 0.12, dy: -0.005 },
  ]
  ctx.beginPath()
  for (const cr of CRACKS) {
    ctx.moveTo(cr.x0 * w, cr.y0 * h)
    ctx.lineTo((cr.x0 + cr.len) * w, (cr.y0 + cr.dy) * h)
  }
  ctx.stroke()
  // снежное покрывало на лугу: луг в сцене — от 0.73 высоты до низа.
  // Днём чистый белый с холодной тенью внизу, ночью слегка синеет.
  const snowTop = `rgb(${243 + 5 * night}, ${246 + 4 * night}, ${250 + 3 * night})`
  const snowBot = `rgb(${214 + 14 * night}, ${222 + 12 * night}, ${234 + 10 * night})`
  const meadowGrad = ctx.createLinearGradient(0, h * 0.72, 0, h)
  meadowGrad.addColorStop(0, snowTop)
  meadowGrad.addColorStop(0.25, snowTop)
  meadowGrad.addColorStop(1, snowBot)
  ctx.fillStyle = meadowGrad
  ctx.fillRect(0, h * 0.73, w, h * 0.27)
  // мягкая волнистая кромка снега у моря, чтобы не было голой линии
  ctx.beginPath()
  ctx.moveTo(0, h * 0.73)
  for (let x = 0; x <= w; x += w / 8) {
    ctx.quadraticCurveTo(x + w / 16, h * 0.715 + Math.sin(x / w * Math.PI * 3 + 1) * h * 0.006, x + w / 8, h * 0.73)
  }
  ctx.lineTo(w, h * 0.73 + h * 0.02)
  ctx.lineTo(0, h * 0.73 + h * 0.02)
  ctx.closePath()
  ctx.fillStyle = snowTop
  ctx.fill()
  // сугробы за декором, снег — поверх всего
  for (const d of DRIFTS) drawDrift(ctx, d.x * w, d.y * h, d.r, night)
  drawSnowman(ctx, SNOWMAN.x * w, SNOWMAN.y * h, SNOWMAN.s)
  drawTree(ctx, TREE.x * w, TREE.y * h, TREE.h, tMs)
  // фейерверки — только в темноте: днём невидимы, в сумерках постепенно проявляются
  const fwAlpha = Math.max(0, (night - 0.25) / 0.75)
  if (fwAlpha > 0) {
    for (const fw of FIREWORKS) drawFirework(ctx, fw.x0 * w, fw.y0 * h, t, fw.ph, fw.hue, fwAlpha)
  }
  ctx.fillStyle = `rgba(255, 255, 255, ${0.75 + 0.2 * night})`
  ctx.strokeStyle = `rgba(235, 245, 255, ${0.8 + 0.15 * night})`
  ctx.lineWidth = 1
  ctx.lineCap = 'round'
  for (const f of FLAKES) {
    const x = (f.x0 + Math.sin(t * 0.5 + f.ph) * f.amp) * w
    const y = (((t * f.fall + f.ph) % 1) * 1.1 - 0.05) * h
    const r = 1.3 * f.s + Math.sin(t * 2 + f.ph) * 0.2
    if (f.s >= 1) drawCrystalFlake(ctx, x, y, r * 2.2, t * 0.6 + f.ph)
    else {
      ctx.beginPath()
      ctx.arc(x, y, Math.max(r, 0.8), 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

/** Фейерверк: заряд взлетает, шар из лучей расцветает и тает. */
function drawFirework(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number,
  ph: number,
  hue: string,
  intensity: number,
): void {
  const local = (t + ph) % FW_CYCLE
  ctx.save()
  ctx.globalAlpha = intensity
  if (local < FW_RISE) {
    // заряд летит вверх, оставляя короткий след
    const p = local / FW_RISE
    const cy = y + 0.12 * (1 - p)
    ctx.strokeStyle = hexWithAlpha(hue, 0.5 * (1 - p * 0.6))
    ctx.lineWidth = 1.2
    ctx.beginPath()
    ctx.moveTo(x, cy - 10 * (1 - p))
    ctx.lineTo(x, cy)
    ctx.stroke()
    ctx.fillStyle = hexWithAlpha('#fff6d8', 0.7 + 0.3 * Math.sin(t * 30))
    ctx.beginPath()
    ctx.arc(x, cy, 1.4, 0, Math.PI * 2)
    ctx.fill()
  } else if (local < FW_RISE + FW_BLOOM) {
    // шар: лучи разлетаются и тают, между ними искры
    const p = (local - FW_RISE) / FW_BLOOM
    const alpha = (1 - p) * 0.85
    const r = 6 + p * 26
    const rays = 12
    for (let i = 0; i < rays; i++) {
      const a = (i * Math.PI) / (rays / 2)
      const rr = r * (i % 2 === 0 ? 1 : 0.72)
      const sx = x + Math.cos(a) * rr * 0.35
      const sy = y + Math.sin(a) * rr * 0.35
      const ex = x + Math.cos(a) * rr
      const ey = y + Math.sin(a) * rr
      ctx.strokeStyle = hexWithAlpha(hue, alpha)
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(sx, sy)
      ctx.lineTo(ex, ey)
      ctx.stroke()
      ctx.fillStyle = hexWithAlpha(hue, alpha * 0.9)
      ctx.beginPath()
      ctx.arc(ex, ey, 1.3 * (1 - p * 0.5), 0, Math.PI * 2)
      ctx.fill()
    }
    // мягкое свечение в центре шара
    const halo = ctx.createRadialGradient(x, y, 0, x, y, r)
    halo.addColorStop(0, hexWithAlpha(hue, alpha * 0.18))
    halo.addColorStop(1, hexWithAlpha(hue, 0))
    ctx.fillStyle = halo
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  ctx.restore()
}

/** Крупная снежинка-кристалл: шесть лучей с крючочками, медленно вращается. */
function drawCrystalFlake(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    const ex = Math.cos(a) * r
    const ey = Math.sin(a) * r
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(ex, ey)
    // крючочки ближе к концу луча
    const bx = ex * 0.65
    const by = ey * 0.65
    ctx.moveTo(bx + Math.cos(a + 1) * r * 0.3, by + Math.sin(a + 1) * r * 0.3)
    ctx.lineTo(bx, by)
    ctx.lineTo(bx + Math.cos(a - 1) * r * 0.3, by + Math.sin(a - 1) * r * 0.3)
    ctx.stroke()
  }
  ctx.restore()
}

/** Сугроб: белая «шапка» с лёгким холодным контуром, читается и на траве, и ночью. */
function drawDrift(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  night: number,
): void {
  ctx.save()
  ctx.fillStyle = `rgba(${244 + 6 * night}, ${246 + 4 * night}, 252, 0.92)`
  ctx.beginPath()
  ctx.ellipse(x, y, r, r * 0.36, 0, Math.PI, 0)
  ctx.closePath()
  ctx.fill()
  // блик «глянца» — светлая полоска на верхней кромке
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
  ctx.beginPath()
  ctx.ellipse(x - r * 0.25, y - r * 0.12, r * 0.4, r * 0.14, -0.15, Math.PI, 0)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** Ёлочка: три зелёных яруса, ствол, звезда и гирлянда из мигающих огоньков. */
function drawTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  tMs: number,
): void {
  ctx.save()
  ctx.translate(x, y)
  // тень на траве
  ctx.fillStyle = 'rgba(10, 20, 10, 0.14)'
  ctx.beginPath()
  ctx.ellipse(0, 2, h * 0.32, h * 0.06, 0, 0, Math.PI * 2)
  ctx.fill()
  // ствол
  ctx.fillStyle = '#7a5230'
  ctx.fillRect(-h * 0.06, -h * 0.16, h * 0.12, h * 0.16)
  // ярусы снизу вверх
  const tiers = [
    { w: h * 0.44, top: -h * 0.3, bot: -h * 0.1 },
    { w: h * 0.34, top: -h * 0.55, bot: -h * 0.32 },
    { w: h * 0.25, top: -h * 0.78, bot: -h * 0.52 },
  ]
  for (const tier of tiers) {
    ctx.fillStyle = '#2f7d46'
    ctx.beginPath()
    ctx.moveTo(-tier.w, tier.bot)
    ctx.lineTo(0, tier.top)
    ctx.lineTo(tier.w, tier.bot)
    ctx.closePath()
    ctx.fill()
    // снежная кромка на каждом ярусе
    ctx.fillStyle = 'rgba(250, 252, 255, 0.85)'
    ctx.beginPath()
    ctx.moveTo(-tier.w, tier.bot)
    ctx.quadraticCurveTo(-tier.w * 0.5, tier.bot - h * 0.03, 0, tier.bot - h * 0.015)
    ctx.quadraticCurveTo(tier.w * 0.5, tier.bot - h * 0.03, tier.w, tier.bot)
    ctx.closePath()
    ctx.fill()
  }
  // звезда на макушке
  ctx.fillStyle = '#ffd66a'
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 === 0 ? h * 0.07 : h * 0.03
    const px = Math.cos(a) * rr
    const py = -h * 0.84 + Math.sin(a) * rr
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()
  // подарки под ёлкой
  for (const gift of GIFTS) drawGift(ctx, gift.dx * h, -h * 0.02, gift.s * h, gift.box, gift.ribbon)
  // гирлянда: огоньки мерцают вразнобой, тёплые и красные
  const lights = [
    { lx: -h * 0.22, ly: -h * 0.14, hue: '#ffd66a', ph: 0 },
    { lx: h * 0.18, ly: -h * 0.2, hue: '#ff8a7a', ph: 1.3 },
    { lx: -h * 0.14, ly: -h * 0.38, hue: '#ff8a7a', ph: 2.7 },
    { lx: h * 0.13, ly: -h * 0.44, hue: '#ffd66a', ph: 3.9 },
    { lx: 0, ly: -h * 0.6, hue: '#9ad8ff', ph: 5.1 },
  ]
  for (const light of lights) {
    const glow = 0.55 + 0.45 * Math.sin(tMs / 400 + light.ph)
    const halo = ctx.createRadialGradient(light.lx, light.ly, 0, light.lx, light.ly, h * 0.09)
    halo.addColorStop(0, hexWithAlpha(light.hue, 0.35 * glow))
    halo.addColorStop(1, hexWithAlpha(light.hue, 0))
    ctx.fillStyle = halo
    ctx.fillRect(light.lx - h * 0.09, light.ly - h * 0.09, h * 0.18, h * 0.18)
    ctx.fillStyle = hexWithAlpha(light.hue, 0.45 + 0.55 * glow)
    ctx.beginPath()
    ctx.arc(light.lx, light.ly, h * 0.022, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

/** Подарочная коробка с лентой и бантиком. */
function drawGift(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  box: string,
  ribbon: string,
): void {
  ctx.save()
  ctx.translate(x, y)
  // тень на траве
  ctx.fillStyle = 'rgba(10, 20, 10, 0.14)'
  ctx.beginPath()
  ctx.ellipse(0, 1, s * 0.42, s * 0.08, 0, 0, Math.PI * 2)
  ctx.fill()
  // коробка
  ctx.fillStyle = box
  ctx.fillRect(-s * 0.35, -s * 0.36, s * 0.7, s * 0.36)
  // вертикальная и горизонтальная лента
  ctx.fillStyle = ribbon
  ctx.fillRect(-s * 0.06, -s * 0.36, s * 0.12, s * 0.36)
  ctx.fillRect(-s * 0.35, -s * 0.22, s * 0.7, s * 0.08)
  // бантик
  ctx.beginPath()
  ctx.ellipse(-s * 0.1, -s * 0.4, s * 0.1, s * 0.06, -0.4, 0, Math.PI * 2)
  ctx.ellipse(s * 0.1, -s * 0.4, s * 0.1, s * 0.06, 0.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** Снеговик: два шара, морковка, глазки-угольки и шарф. */
function drawSnowman(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)
  // тень на траве
  ctx.fillStyle = 'rgba(10, 20, 10, 0.18)'
  ctx.beginPath()
  ctx.ellipse(0, 2, 17, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  // тело и голова: белый к синеве к низу — на снегу шар видно за счёт объёма
  const ball = (cy: number, r: number) => {
    const g = ctx.createRadialGradient(-r * 0.4, cy - r * 0.5, r * 0.2, 0, cy, r * 1.15)
    g.addColorStop(0, '#ffffff')
    g.addColorStop(0.6, '#f2f6fd')
    g.addColorStop(1, '#cfdff0')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(0, cy, r, 0, Math.PI * 2)
    ctx.fill()
    // холодный контур по всему шару — отделяет силуэт от снежного фона
    ctx.strokeStyle = 'rgba(116, 148, 188, 0.95)'
    ctx.lineWidth = 1.4
    ctx.stroke()
  }
  ball(-9, 11)
  ball(-25, 7.5)
  // шарф
  ctx.fillStyle = '#d64545'
  ctx.fillRect(-5.5, -20.5, 11, 3)
  ctx.fillRect(3, -20.5, 3.5, 8)
  // глазки и морковка
  ctx.fillStyle = '#333'
  ctx.beginPath()
  ctx.arc(-2.4, -27.5, 1, 0, Math.PI * 2)
  ctx.arc(2.4, -27.5, 1, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e8862e'
  ctx.beginPath()
  ctx.moveTo(-1, -25.5)
  ctx.lineTo(6.5, -24.6)
  ctx.lineTo(-1, -23.8)
  ctx.closePath()
  ctx.fill()
  // пуговки
  ctx.fillStyle = '#333'
  ctx.beginPath()
  ctx.arc(0, -12, 1.1, 0, Math.PI * 2)
  ctx.arc(0, -7.5, 1.1, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** '#rrggbb' → rgba() с альфой — для свечений гирлянды. */
function hexWithAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}
