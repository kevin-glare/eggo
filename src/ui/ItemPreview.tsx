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

/** Логический размер кадра 5:4; пиксели — вдвое плотнее. */
const W = 150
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

/** Цвет поля под предметом — у каждого товара свой «конфетный» тон, в тон
 * самому предмету не попадает (гриб красный — поле зелёное и т.д.).
 * Аксессуары рисуют питомца на подсветке плитки, поле им не нужно. */
const BACKDROP_HUE: Record<string, number> = {
  'dish-cake': 335,
  'dish-icecream': 197,
  'dish-pizza': 38,
  'dish-feast': 18,
  'dec-flower': 320,
  'dec-mushroom': 130,
  'dec-house': 205,
  'dec-tree': 45,
  'dec-boat': 205,
  'dec-whale': 25,
}

/** Залить плитку цветным полем с бликом — как леденцовая витрина. */
function drawBackdrop(ctx: CanvasRenderingContext2D, hue: number): void {
  const g = ctx.createLinearGradient(0, 0, 0, H)
  g.addColorStop(0, `hsl(${hue} 68% 82%)`)
  g.addColorStop(1, `hsl(${hue} 58% 64%)`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  const sheen = ctx.createRadialGradient(W / 2, H * 0.32, 4, W / 2, H * 0.32, H * 0.7)
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.4)')
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = sheen
  ctx.fillRect(0, 0, W, H)
}

/**
 * Превью товара для карточки магазина — тот же арт, что в игре: аксессуар
 * надет на питомца игрока (у яйца — манекен, чтобы не выдать гены), еда и
 * декор — рисованные иконки на цветном поле.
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
      const over = 26 + (look.ears === 'long' ? 30 : 0)
      const s = Math.min(0.95, (H - 12) / (petBodyHeight(petStage, look.body) + over))
      ctx.translate(W / 2 - (SCENE_W / 2) * s, H * 0.94 - (GROUND_Y + 6) * s)
      ctx.scale(s, s)
      drawPet(ctx, petStage, 'happy', look, createVisualState(), PREVIEW_MS, 0, 0, [item.id])
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    const hue = BACKDROP_HUE[item.id]
    if (hue !== undefined) drawBackdrop(ctx, hue)
    if (item.kind === 'decor') {
      drawDecorIcon(ctx, W, H, item.id, PREVIEW_MS)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    drawFoodIcon(ctx, W, H, item.id)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }, [item, stage, appearance])
  return <canvas ref={ref} width={W * 2} height={H * 2} aria-hidden="true" />
}
