/**
 * Иконки блюд для магазина — рисованы без контуров, «натурально»: объём
 * дают радиальные и линейные градиенты, свет сверху-слева, мягкие тени.
 * Каждая иконка рисуется с началом в точке опоры: центр по x, «земля» по y;
 * габариты — в FOOD_BOUNDS, по ним плитка вписывает иконку.
 */

/** Мягкая тень под предметом. */
function foodShadow(ctx: CanvasRenderingContext2D, w: number): void {
  ctx.fillStyle = 'rgba(12, 6, 24, 0.22)'
  ctx.beginPath()
  ctx.ellipse(0, 2, w / 2, 5, 0, 0, Math.PI * 2)
  ctx.fill()
}

/** Вертикальный градиент между двумя точками. */
function foodVGrad(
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

/** Объёмный шар: свет сверху-слева, затемнение к краю. */
function foodBall(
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

/** Блик: мягкая белая дуга на выпуклой форме. */
function foodGloss(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x - w * 0.22, y - 2)
  ctx.quadraticCurveTo(x, y - 6, x + w * 0.22, y - 2)
  ctx.stroke()
}

/** Торт: два коржа с кремовыми прослойками и земляникой. */
function drawCakeIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 52)
  // нижний корж: бисквит, темнее к низу
  ctx.fillStyle = foodVGrad(ctx, 0, -14, 0, 0, '#d98d4a', '#b06a35')
  ctx.fillRect(-23, -14, 46, 14)
  // прослойка крема с потёками
  const cream = foodVGrad(ctx, 0, -22, 0, -6, '#fff8f3', '#ffdfec')
  ctx.fillStyle = cream
  ctx.beginPath()
  ctx.moveTo(-23, -14)
  for (let i = 0; i < 5; i++) {
    ctx.arc(-23 + 9.2 * i + 4.6, -14, 4.6, Math.PI, 0)
  }
  ctx.lineTo(23, -8)
  ctx.lineTo(-23, -8)
  ctx.closePath()
  ctx.fill()
  // верхний корж: клубничный
  ctx.fillStyle = foodVGrad(ctx, 0, -28, 0, -16, '#f8a8c0', '#e57298')
  ctx.fillRect(-16, -28, 32, 12)
  // шапка крема
  ctx.fillStyle = foodVGrad(ctx, 0, -36, 0, -28, '#fff8f3', '#ffd7e4')
  ctx.beginPath()
  ctx.moveTo(-16, -28)
  ctx.quadraticCurveTo(0, -38, 16, -28)
  ctx.quadraticCurveTo(0, -24, -16, -28)
  ctx.closePath()
  ctx.fill()
  // земляника: объёмная, с листиком и бликом
  foodBall(ctx, 0, -36, 4.6, '#f08a6a', '#e0533f', '#a83228')
  ctx.fillStyle = 'rgba(255, 255, 255, 0.65)'
  ctx.beginPath()
  ctx.ellipse(-1.4, -37.6, 1.2, 0.8, -0.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#5f9e4c'
  ctx.beginPath()
  ctx.ellipse(2.4, -41, 2.6, 1.4, -0.5, 0, Math.PI * 2)
  ctx.fill()
  foodGloss(ctx, -10, -24, 18)
}

/** Мороженое: вафельный рожок, два шарика, вишенка. */
function drawIcecreamIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 30)
  // рожок: вафельный, темнее к острию
  ctx.fillStyle = foodVGrad(ctx, -14, -8, 14, 30, '#f2c286', '#b57e35')
  ctx.beginPath()
  ctx.moveTo(-14, -8)
  ctx.lineTo(14, -8)
  ctx.lineTo(0, 30)
  ctx.closePath()
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.strokeStyle = 'rgba(122, 66, 34, 0.4)'
  ctx.lineWidth = 1.3
  for (const k of [0.3, 0.55, 0.8]) {
    const y = -8 + 38 * k
    const half = 14 * (1 - k)
    ctx.beginPath()
    ctx.moveTo(-half, y)
    ctx.lineTo(half, y)
    ctx.moveTo(-half, y - 6)
    ctx.lineTo(half, y + 6)
    ctx.moveTo(-half, y + 6)
    ctx.lineTo(half, y - 6)
    ctx.stroke()
  }
  ctx.restore()
  // подтёки на краю рожка
  ctx.fillStyle = '#ffedf3'
  ctx.beginPath()
  ctx.ellipse(-6, -7, 2.4, 4.2, 0, 0, Math.PI * 2)
  ctx.ellipse(5, -7, 2, 3.2, 0, 0, Math.PI * 2)
  ctx.fill()
  // шарик ванильный: объём + тень у рожка
  foodBall(ctx, 0, -12, 15, '#ffffff', '#f7efe4', '#dcc5ae')
  // шарик клубничный
  foodBall(ctx, -4, -26, 11, '#ffc3d6', '#ff8fb2', '#dd5f92')
  // подтёк клубничного
  ctx.fillStyle = '#ff8fb2'
  ctx.beginPath()
  ctx.ellipse(6, -18, 2.6, 4, 0.2, 0, Math.PI * 2)
  ctx.fill()
  // вишенка со стебельком
  foodBall(ctx, 1, -37, 4.4, '#f08a6a', '#d9433a', '#93231e')
  ctx.strokeStyle = '#4e8a44'
  ctx.lineWidth = 1.8
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(1, -41)
  ctx.quadraticCurveTo(5, -46, 9, -45)
  ctx.stroke()
  foodGloss(ctx, -11, -18, 13)
}

/** Кусок пиццы: сыр с бликом, тонкий печёный бортик, три пеперони. */
function drawPizzaIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 44)
  // сыр: тёплый, темнее к кончику
  ctx.fillStyle = foodVGrad(ctx, -14, -18, 6, 26, '#ffe08e', '#eaa93c')
  ctx.beginPath()
  ctx.moveTo(-21, -12)
  ctx.quadraticCurveTo(0, -8, 21, -12)
  ctx.lineTo(2, 26)
  ctx.quadraticCurveTo(0, 28, -2, 26)
  ctx.closePath()
  ctx.fill()
  // бортик: тонкая печёная дуга по верхнему краю
  ctx.fillStyle = foodVGrad(ctx, -20, -16, 20, -8, '#e0a35e', '#9c5f2e')
  ctx.beginPath()
  ctx.moveTo(-21, -12)
  ctx.quadraticCurveTo(0, -8, 21, -12)
  ctx.quadraticCurveTo(0, -16, -21, -12)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = 'rgba(110, 60, 20, 0.4)'
  const chars: [number, number, number][] = [
    [-13, -13, 0.9],
    [1, -14.5, 0.8],
    [14, -13, 0.9],
  ]
  for (const [dx, dy, r] of chars) {
    ctx.beginPath()
    ctx.arc(dx, dy, r, 0, Math.PI * 2)
    ctx.fill()
  }
  // пеперони: объёмные, с тёмной кромкой
  const pepperoni: [number, number][] = [
    [-9, -3],
    [8, -1],
    [0, 12],
  ]
  for (const [px, py] of pepperoni) {
    foodBall(ctx, px, py, 3.8, '#ef7a62', '#d34636', '#a02a20')
    ctx.fillStyle = 'rgba(255, 255, 255, 0.4)'
    ctx.beginPath()
    ctx.arc(px - 1.2, py - 1.2, 0.9, 0, Math.PI * 2)
    ctx.fill()
  }
  // жирный блик сыра
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)'
  ctx.lineWidth = 1.6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-15, 2)
  ctx.quadraticCurveTo(-12, 8, -14, 13)
  ctx.stroke()
  foodGloss(ctx, -12, -10, 14)
}

/** Пир: бенто-коробка с рисом, ножкой и овощами. */
function drawFeastIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 60)
  // коробка: дерево с волокнами
  ctx.fillStyle = foodVGrad(ctx, 0, -14, 0, 14, '#96683f', '#63432a')
  ctx.fillRect(-29, -14, 58, 28)
  ctx.strokeStyle = 'rgba(50, 32, 16, 0.35)'
  ctx.lineWidth = 1
  for (const k of [0.3, 0.62]) {
    ctx.beginPath()
    ctx.moveTo(-29, -14 + 28 * k)
    ctx.lineTo(29, -14 + 28 * k)
    ctx.stroke()
  }
  // отсеки
  ctx.fillStyle = foodVGrad(ctx, 0, -11, 0, 11, '#4a3018', '#6e4a2e')
  ctx.fillRect(-25, -11, 50, 22)
  // горка риса с зёрнами
  ctx.fillStyle = foodVGrad(ctx, 0, -10, 0, 4, '#fffaf0', '#e4d6bc')
  ctx.beginPath()
  ctx.ellipse(-12, -3, 11, 7.4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(170, 158, 134, 0.7)'
  const grains: [number, number][] = [
    [-17, -5],
    [-11, -2],
    [-6, -6],
    [-14, 0],
  ]
  for (const [rx, ry] of grains) {
    ctx.beginPath()
    ctx.ellipse(rx, ry, 1.6, 0.7, 0.4, 0, Math.PI * 2)
    ctx.fill()
  }
  // ножка: мясо на косточке — косточка крупнее, мясо с бликом
  ctx.save()
  ctx.translate(11, -5)
  ctx.rotate(-0.5)
  foodBall(ctx, 0, 0, 7, '#e08a5c', '#c96a3f', '#96432a')
  ctx.fillStyle = 'rgba(255, 255, 255, 0.35)'
  ctx.beginPath()
  ctx.ellipse(-2, -2.4, 2.6, 1.4, -0.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#fff5ea'
  ctx.lineWidth = 2.4
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(5.4, -3.4)
  ctx.lineTo(9.6, -6.4)
  ctx.stroke()
  ctx.fillStyle = '#fff5ea'
  ctx.beginPath()
  ctx.arc(11.4, -7.8, 2.2, 0, Math.PI * 2)
  ctx.arc(13.6, -5.6, 1.9, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  // овощи: мягкие горошины брокколи
  const greens: [number, number][] = [
    [-14, -12],
    [-9, -10],
    [4, -12],
  ]
  for (const [vx, vy] of greens) {
    foodBall(ctx, vx, vy, 2.4, '#8cc47a', '#5f9e4c', '#3c7a38')
  }
  foodGloss(ctx, -18, -10, 20)
}

/** Габариты иконок относительно точки опоры (слева/справа/сверху/снизу).
 *  У рожка и ломтика низ ниже опоры — габариты это учитывают, иконка
 *  вписывается в поле целиком, без обрезки. */
export const FOOD_BOUNDS: Record<string, { left: number; right: number; top: number; bottom: number }> = {
  'dish-cake': { left: -24, right: 24, top: -47, bottom: 3 },
  'dish-icecream': { left: -16, right: 16, top: -46, bottom: 31 },
  'dish-pizza': { left: -22, right: 22, top: -18, bottom: 29 },
  'dish-feast': { left: -30, right: 30, top: -27, bottom: 15 },
}

/**
 * Иконка блюда для карточки магазина: вписана в поле w×h — центр габаритов
 * по середине плитки, низ габаритов у нижнего края; фон и подсветку даёт
 * плитка. Неизвестное блюдо рисуется печеньем-заглушкой — каталог и арт
 * не обязаны совпадать.
 */
export function drawFoodIcon(ctx: CanvasRenderingContext2D, w: number, h: number, id: string): void {
  const draw: Record<string, (ctx: CanvasRenderingContext2D) => void> = {
    'dish-cake': drawCakeIcon,
    'dish-icecream': drawIcecreamIcon,
    'dish-pizza': drawPizzaIcon,
    'dish-feast': drawFeastIcon,
  }
  const b = FOOD_BOUNDS[id] ?? { left: -15, right: 15, top: -25, bottom: 1 }
  const s = Math.min((w - 8) / (b.right - b.left), (h - 10) / (b.bottom - b.top))
  ctx.save()
  ctx.translate(w / 2 - ((b.left + b.right) / 2) * s, h * 0.94 - b.bottom * s)
  ctx.scale(s, s)
  ;(draw[id] ?? drawFallbackIcon)(ctx)
  ctx.restore()
}

/** Заглушка: печенье — чтобы новый id в каталоге не остался без картинки. */
function drawFallbackIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 36)
  foodBall(ctx, 0, -10, 14, '#e8b063', '#cf9340', '#9c6a30')
  ctx.fillStyle = 'rgba(96, 58, 22, 0.75)'
  const chips: [number, number][] = [
    [-5, -14],
    [4, -8],
    [-2, -5],
    [6, -16],
  ]
  for (const [cx, cy] of chips) {
    ctx.beginPath()
    ctx.arc(cx, cy, 1.8, 0, Math.PI * 2)
    ctx.fill()
  }
  foodGloss(ctx, -8, -16, 12)
}
