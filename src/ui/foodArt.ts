/**
 * Иконки блюд для магазина — рисованные, в грамматике арта игры (мягкий
 * коричневый контур, крем и блик), как торт из сценки дружбы в PetCanvas.
 * Каждая рисуется с началом в точке опоры: центр по x, «земля» по y;
 * габариты — в FOOD_BOUNDS, по ним плитка вписывает иконку.
 */

const FOOD_OUTLINE = '#7a4222'
const FOOD_CREAM = '#ffe9f1'

/** Скруглённый прямоугольник с контуром — базовая форма коробок и коржей. */
function foodBox(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string): void {
  // путь вручную: ctx.roundRect нет в старых WebView Telegram
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.lineWidth = 2
  ctx.stroke()
}

/** Блик: короткая белая дуга в левом верхнем углу формы. */
function foodGloss(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)'
  ctx.lineWidth = 2.5
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(x - w * 0.22, y - 2)
  ctx.quadraticCurveTo(x, y - 6, x + w * 0.22, y - 2)
  ctx.stroke()
}

/** Мягкая тень под предметом. */
function foodShadow(ctx: CanvasRenderingContext2D, w: number): void {
  ctx.fillStyle = 'rgba(12, 6, 24, 0.24)'
  ctx.beginPath()
  ctx.ellipse(0, 2, w / 2, 5, 0, 0, Math.PI * 2)
  ctx.fill()
}

/** Торт: два коржа с кремовыми прослойками и земляникой. */
function drawCakeIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 52)
  foodBox(ctx, -23, -14, 46, 14, 5, '#d98d4a')
  ctx.fillStyle = FOOD_CREAM
  ctx.beginPath()
  ctx.moveTo(-23, -14)
  for (let i = 0; i < 5; i++) {
    const x = -23 + 9.2 * i + 4.6
    ctx.arc(x, -14, 4.6, Math.PI, 0)
  }
  ctx.lineTo(23, -8)
  ctx.lineTo(-23, -8)
  ctx.closePath()
  ctx.fill()
  foodBox(ctx, -16, -28, 32, 12, 5, '#f79cd0')
  ctx.fillStyle = FOOD_CREAM
  ctx.beginPath()
  ctx.arc(0, -31, 6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#e0533f'
  ctx.beginPath()
  ctx.arc(0, -36, 4.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.lineWidth = 1.6
  ctx.stroke()
  ctx.fillStyle = '#58b368'
  ctx.beginPath()
  ctx.ellipse(2.4, -41, 2.6, 1.4, -0.5, 0, Math.PI * 2)
  ctx.fill()
  foodGloss(ctx, -10, -24, 20)
}

/** Мороженое: вафельный рожок, два шарика, вишенка. */
function drawIcecreamIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 30)
  ctx.fillStyle = '#e8b063'
  ctx.beginPath()
  ctx.moveTo(-14, -8)
  ctx.lineTo(14, -8)
  ctx.lineTo(0, 30)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.save()
  ctx.clip()
  ctx.strokeStyle = 'rgba(122, 66, 34, 0.55)'
  ctx.lineWidth = 1.4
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
  ctx.fillStyle = '#fff3f6'
  ctx.beginPath()
  ctx.arc(0, -12, 15, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#ff9dc0'
  ctx.beginPath()
  ctx.arc(-4, -26, 11, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#e0533f'
  ctx.beginPath()
  ctx.arc(1, -37, 4.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.lineWidth = 1.6
  ctx.stroke()
  ctx.strokeStyle = '#3d8f4e'
  ctx.lineWidth = 1.8
  ctx.beginPath()
  ctx.moveTo(1, -41)
  ctx.quadraticCurveTo(5, -46, 9, -45)
  ctx.stroke()
  foodGloss(ctx, -11, -20, 14)
}

/** Кусок пиццы: корж-дуга сверху, сыр, три пеперони. */
function drawPizzaIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 44)
  ctx.fillStyle = '#f7c95c'
  ctx.beginPath()
  ctx.moveTo(-21, -12)
  ctx.quadraticCurveTo(0, -4, 21, -12)
  ctx.lineTo(2, 26)
  ctx.quadraticCurveTo(0, 28, -2, 26)
  ctx.closePath()
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = '#d98d4a'
  ctx.beginPath()
  ctx.moveTo(-21, -12)
  ctx.quadraticCurveTo(0, -4, 21, -12)
  ctx.quadraticCurveTo(0, -20, -21, -12)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  const pepperoni: [number, number][] = [
    [-9, -4],
    [8, -2],
    [0, 12],
  ]
  ctx.fillStyle = '#e0533f'
  for (const [x, y] of pepperoni) {
    ctx.beginPath()
    ctx.arc(x, y, 3.8, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.strokeStyle = 'rgba(122, 66, 34, 0.4)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(-14, 4)
  ctx.quadraticCurveTo(-11, 10, -14, 15)
  ctx.moveTo(12, 8)
  ctx.quadraticCurveTo(9, 12, 11, 16)
  ctx.stroke()
  foodGloss(ctx, -13, -8, 16)
}

/** Пир: бенто-коробка с рисом, ножкой и овощами. */
function drawFeastIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 60)
  foodBox(ctx, -29, -14, 58, 28, 7, '#7a5a3a')
  foodBox(ctx, -25, -11, 50, 22, 5, '#5a3f26')
  ctx.fillStyle = '#fff5ea'
  ctx.beginPath()
  ctx.ellipse(-12, -2, 11, 7, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.lineWidth = 1.6
  ctx.stroke()
  ctx.save()
  ctx.translate(11, -4)
  ctx.rotate(-0.5)
  ctx.fillStyle = '#c96a3f'
  ctx.beginPath()
  ctx.ellipse(0, 0, 8.4, 6.2, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.stroke()
  ctx.fillStyle = '#fff5ea'
  ctx.beginPath()
  ctx.arc(9.4, -4.4, 2.6, 0, Math.PI * 2)
  ctx.arc(12.2, -2.6, 2.2, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  const greens: [number, number][] = [
    [-14, -12],
    [-9, -10],
    [4, -12],
  ]
  ctx.fillStyle = '#58b368'
  for (const [x, y] of greens) {
    ctx.beginPath()
    ctx.arc(x, y, 2.2, 0, Math.PI * 2)
    ctx.fill()
  }
  foodGloss(ctx, -18, -9, 22)
}

/** Габариты иконок уже отрисованными — по ним плитка вписывает в квадрат. */
export const FOOD_BOUNDS: Record<string, { w: number; h: number }> = {
  'dish-cake': { w: 46, h: 48 },
  'dish-icecream': { w: 30, h: 70 },
  'dish-pizza': { w: 42, h: 46 },
  'dish-feast': { w: 58, h: 30 },
}

/**
 * Иконка блюда для плитки магазина: вписана в квадрат size, точка опоры
 * у нижнего края; фон и подсветку даёт плитка (CSS). Неизвестное блюдо
 * рисуется кружком-заглушкой — каталог и арт не обязаны совпадать.
 */
export function drawFoodIcon(ctx: CanvasRenderingContext2D, size: number, id: string): void {
  const draw: Record<string, (ctx: CanvasRenderingContext2D) => void> = {
    'dish-cake': drawCakeIcon,
    'dish-icecream': drawIcecreamIcon,
    'dish-pizza': drawPizzaIcon,
    'dish-feast': drawFeastIcon,
  }
  const b = FOOD_BOUNDS[id] ?? { w: 40, h: 40 }
  const s = Math.min((size - 14) / b.h, (size - 10) / b.w)
  ctx.save()
  ctx.translate(size / 2, size * 0.88)
  ctx.scale(s, s)
  ;(draw[id] ?? drawFallbackIcon)(ctx)
  ctx.restore()
}

/** Заглушка: печенье — чтобы новый id в каталоге не остался без картинки. */
function drawFallbackIcon(ctx: CanvasRenderingContext2D): void {
  foodShadow(ctx, 36)
  ctx.fillStyle = '#d98d4a'
  ctx.beginPath()
  ctx.arc(0, -10, 14, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = FOOD_OUTLINE
  ctx.lineWidth = 2
  ctx.stroke()
  const chips: [number, number][] = [
    [-5, -14],
    [4, -8],
    [-2, -5],
    [6, -16],
  ]
  ctx.fillStyle = '#7a4222'
  for (const [x, y] of chips) {
    ctx.beginPath()
    ctx.arc(x, y, 1.8, 0, Math.PI * 2)
    ctx.fill()
  }
  foodGloss(ctx, -8, -16, 12)
}
