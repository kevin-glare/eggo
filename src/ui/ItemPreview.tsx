import { useEffect, useRef } from 'react'
import type { PetAppearance } from '../game/appearance'
import type { ShopItemConfig } from '../game/config'
import type { Stage } from '../game/types'
import { drawFoodIcon } from './foodArt'
import { createVisualState, drawPet, GROUND_Y, petBodyHeight, SCENE_W } from './petArt'
import { drawDecorIcon } from './scene'

interface ItemPreviewProps {
  item: ShopItemConfig
  /** чей питомец меряет аксессуар; яйцо показывает манекен */
  stage: Stage
  appearance: PetAppearance
}

/** Логический размер квадратной плитки; пиксели — вдвое плотнее. */
const SIZE = 96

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
 * Превью товара для плитки магазина — тот же арт, что в игре: аксессуар
 * надет на питомца игрока (у яйца — манекен, чтобы не выдать гены), декор
 * и еда — иконки того же рисованного стиля. Фон и подсветку даёт плитка.
 */
export default function ItemPreview({ item, stage, appearance }: ItemPreviewProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, SIZE, SIZE)

    if (item.kind === 'accessory') {
      const look = stage === 'egg' ? MANNEQUIN : appearance
      const petStage = stage === 'egg' ? 'adult' : stage
      // над телом — убор, нимб и длинные уши, под ним — тень: вписываем всё в плитку
      const over = 26 + (look.ears === 'long' ? 30 : 0)
      const s = Math.min(0.9, (SIZE - 10) / (petBodyHeight(petStage, look.body) + over))
      ctx.translate(SIZE / 2 - (SCENE_W / 2) * s, SIZE * 0.92 - (GROUND_Y + 6) * s)
      ctx.scale(s, s)
      drawPet(ctx, petStage, 'happy', look, createVisualState(), PREVIEW_MS, 0, 0, [item.id])
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    if (item.kind === 'decor') {
      drawDecorIcon(ctx, SIZE, item.id, PREVIEW_MS)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    drawFoodIcon(ctx, SIZE, item.id)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }, [item, stage, appearance])
  return <canvas ref={ref} width={SIZE * 2} height={SIZE * 2} aria-hidden="true" />
}
