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
  { x: 0.24, y: 0.9, r: 22 },
  { x: 0.76, y: 0.895, r: 18 },
  { x: 0.46, y: 0.925, r: 14 },
]

const TREE = { x: 0.71, y: 0.87, h: 64 }
const SNOWMAN = { x: 0.29, y: 0.875, s: 1 }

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
  // сугробы за декором, снег — поверх всего
  for (const d of DRIFTS) drawDrift(ctx, d.x * w, d.y * h, d.r, night)
  drawSnowman(ctx, SNOWMAN.x * w, SNOWMAN.y * h, SNOWMAN.s)
  drawTree(ctx, TREE.x * w, TREE.y * h, TREE.h, tMs)
  ctx.fillStyle = `rgba(255, 255, 255, ${0.75 + 0.2 * night})`
  for (const f of FLAKES) {
    const x = (f.x0 + Math.sin(t * 0.5 + f.ph) * f.amp) * w
    const y = (((t * f.fall + f.ph) % 1) * 1.1 - 0.05) * h
    const r = 1.3 * f.s + Math.sin(t * 2 + f.ph) * 0.2
    ctx.beginPath()
    ctx.arc(x, y, Math.max(r, 0.8), 0, Math.PI * 2)
    ctx.fill()
  }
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
  ctx.fillStyle = 'rgba(10, 20, 10, 0.14)'
  ctx.beginPath()
  ctx.ellipse(0, 2, 17, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  // тело и голова
  ctx.fillStyle = '#f6f9ff'
  ctx.beginPath()
  ctx.arc(0, -9, 11, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, -25, 7.5, 0, Math.PI * 2)
  ctx.fill()
  // лёгкая холодная тень по низу шаров
  ctx.strokeStyle = 'rgba(170, 195, 225, 0.55)'
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(0, -9, 10.5, Math.PI * 0.15, Math.PI * 0.85)
  ctx.stroke()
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
