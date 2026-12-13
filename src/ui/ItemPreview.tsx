import { useEffect, useRef } from 'react'
import type { PetAppearance } from '../game/appearance'
import type { ShopItemConfig } from '../game/config'
import type { Stage } from '../game/types'
import { createVisualState, drawPet, GROUND_Y, petBodyHeight, SCENE_W } from './petArt'
import { drawDecorPreview } from './scene'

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
      // мини-сцена с крупным предметом — см. drawDecorPreview в scene.ts
      drawDecorPreview(ctx, W, H, item.id, PREVIEW_MS)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    // блюдо на тарелке: эмодзи стоит в центре блюда, а не парит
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
    ctx.font = '44px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(item.emoji, W / 2, H - 32)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }, [item, stage, appearance])
  return <canvas ref={ref} width={W * 2} height={H * 2} aria-hidden="true" />
}
