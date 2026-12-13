import { useEffect, useRef } from 'react'
import type { PetAppearance } from '../game/appearance'
import type { ShopItemConfig } from '../game/config'
import type { Stage } from '../game/types'
import { sampleDayCycle } from './dayCycle'
import { createVisualState, drawPet, GROUND_Y, petBodyHeight, SCENE_H, SCENE_W } from './petArt'
import { DECOR_SPOT, drawDecor, drawScene } from './scene'

interface ItemPreviewProps {
  item: ShopItemConfig
  /** чей питомец меряет аксессуар; яйцо показывает манекен */
  stage: Stage
  appearance: PetAppearance
}

/** Логический размер кадра 4:3; пиксели — вдвое плотнее. */
const W = 160
const H = 120

/** Питомец-манекен для яйца: до вылупления гены и цвет не показываем. */
const MANNEQUIN: PetAppearance = {
  body: 'round',
  ears: 'round',
  eyes: 'big',
  nose: 'oval',
  arms: 'stub',
  legs: 'round',
  palette: 'sunny',
  spots: 'none',
  refMark: 0,
}

/** Момент кадра: блик короны в самой яркой фазе, кисточки шарфа отведены. */
const PREVIEW_MS = 650

/** Сцена в превью всегда дневная и ухоженная — товар виден при любом времени игры. */
const PREVIEW_SKY = sampleDayCycle(12)
const PREVIEW_MOOD = { energy: 1, warm: 0.3, neglect: 0 }

/** Какой участок сцены показать вокруг слота декора (в единицах сцены, 4:3):
 *  луг кадрируем от земли вверх, море — вокруг ватерлинии. */
const DECOR_VIEW = {
  meadow: { cx: SCENE_W * DECOR_SPOT.meadow.x, bottom: DECOR_SPOT.meadow.y + 12 },
  sea: { cx: SCENE_W * DECOR_SPOT.sea.x, cy: SCENE_H * DECOR_SPOT.sea.y - 8 },
} as const

/** Ширина кадра: высоким предметам отступаем больше, иначе не влезает верх. */
function decorViewWidth(id: string): number {
  return id === 'dec-tree' ? 176 : 140
}

let sceneBuffer: HTMLCanvasElement | null = null
function getSceneBuffer(): HTMLCanvasElement {
  if (!sceneBuffer) {
    sceneBuffer = document.createElement('canvas')
    sceneBuffer.width = SCENE_W
    sceneBuffer.height = SCENE_H
  }
  return sceneBuffer
}

/**
 * Превью товара для карточки магазина — тот же арт, что в игре: аксессуар
 * надет на питомца игрока, декор стоит на своей точке сцены, блюдо лежит
 * на тарелке. Один статичный кадр, перерисовывается при смене товара или
 * питомца.
 */
export default function ItemPreview({ item, stage, appearance }: ItemPreviewProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, W, H)

    if (item.kind === 'accessory') {
      const look = stage === 'egg' ? MANNEQUIN : appearance
      const petStage = stage === 'egg' ? 'adult' : stage
      // над телом — убор, нимб и длинные уши, под ним — тень: вписываем всё в кадр
      const over = 32 + (look.ears === 'long' ? 30 : 0)
      const s = Math.min(0.8, (H - 18) / (petBodyHeight(petStage, look.body) + over))
      ctx.translate(W / 2 - (SCENE_W / 2) * s, H - 8 - (GROUND_Y + 6) * s)
      ctx.scale(s, s)
      drawPet(ctx, petStage, 'happy', look, createVisualState(), PREVIEW_MS, 0, 0, [item.id])
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    if (item.kind === 'decor') {
      const atSea = item.decorSlot === 'sea'
      const buf = getSceneBuffer()
      const bctx = buf.getContext('2d')
      if (!bctx) return
      bctx.setTransform(1, 0, 0, 1, 0, 0)
      drawScene(bctx, SCENE_W, SCENE_H, PREVIEW_MOOD, 0, PREVIEW_SKY)
      drawDecor(bctx, SCENE_W, SCENE_H, atSea ? { meadow: null, sea: item.id } : { meadow: item.id, sea: null }, PREVIEW_MS)
      const vw = decorViewWidth(item.id)
      const vh = (vw * H) / W
      // луг: кадр от земли вверх; море: ватерлиния в середине кадра
      const { cx, sy } = atSea
        ? { cx: DECOR_VIEW.sea.cx, sy: DECOR_VIEW.sea.cy - vh / 2 }
        : { cx: DECOR_VIEW.meadow.cx, sy: DECOR_VIEW.meadow.bottom - vh }
      ctx.drawImage(buf, cx - vw / 2, sy, vw, vh, 0, 0, W, H)
      return
    }

    // блюдо на тарелке
    ctx.fillStyle = 'rgba(12, 6, 24, 0.28)'
    ctx.beginPath()
    ctx.ellipse(W / 2, H - 24, 50, 9, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#fdf8ff'
    ctx.strokeStyle = '#d9cbea'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.ellipse(W / 2, H - 28, 50, 19, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = '#efe6f8'
    ctx.beginPath()
    ctx.ellipse(W / 2, H - 28, 38, 13, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.font = '56px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(item.emoji, W / 2, H / 2 - 4)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }, [item, stage, appearance])
  return <canvas ref={ref} width={W * 2} height={H * 2} aria-hidden="true" />
}
