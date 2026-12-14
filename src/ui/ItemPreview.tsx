import { useEffect, useRef, useState } from 'react'
import type { PetAppearance } from '../game/appearance'
import type { ShopItemConfig } from '../game/config'
import type { Stage } from '../game/types'
import { drawFoodIcon } from './foodArt'
import { resolveHolidayTheme } from './holidays'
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

/** Предметы-вырезки с прозрачным фоном (эталонные картинки): вписываются
 *  целиком на цветное поле, а не заливают его край в край. */
const CUTOUT_ART = new Set(['dish-pizza', 'dish-icecream', 'dish-cake', 'dish-feast', 'dec-tree', 'dec-whale', 'dec-flower', 'dec-mushroom'])

/** Вырезки, которым мало обычного поля: крупные «на весь кадр» предметы
 *  (мухомор с малышом) ужимаются сильнее, чтобы не липнуть к краям. */
const SMALLER_CUTOUTS = new Set(['dec-mushroom'])

/** Класс картинки: вырезки — contain с полями, крупные — с большими полями. */
function artClass(id: string): string {
  if (SMALLER_CUTOUTS.has(id)) return 'shop-card-img contain small'
  return CUTOUT_ART.has(id) ? 'shop-card-img contain' : 'shop-card-img'
}

/** Зимой у домика — своя заснеженная картинка вместо летней. */
function itemArtSrc(item: ShopItemConfig): { src: string; cls: string } {
  const winterHouse = item.id === 'dec-house' && resolveHolidayTheme(new Date())?.id === 'winter'
  if (winterHouse) return { src: '/art/dec-house-winter.webp', cls: 'shop-card-img contain' }
  return { src: `/art/${item.id}.webp`, cls: artClass(item.id) }
}

/** Момент кадра: блик короны в самой яркой фазе, кисточки шарфа отведены. */
const PREVIEW_MS = 650

/** Цвет поля под предметом — у каждого товара свой «конфетный» тон, в тон
 * самому предмету не попадает (гриб красный — поле зелёное и т.д.).
 * Аксессуары рисуют питомца на подсветке плитки, поле им не нужно.
 * Дом и парусник разведены: дом на тёплом персиковом, парусник на синем. */
const BACKDROP_HUE: Record<string, number> = {
  'dish-cake': 335,
  'dish-icecream': 197,
  'dish-pizza': 38,
  'dish-feast': 18,
  // клумба: мятное поле под зелень холма, цветы не спорят с фоном
  'dec-flower': 170,
  // мухомор: сиреневое поле — красная шляпка и зелень читаются лучше всего
  'dec-mushroom': 280,
  'dec-house': 30,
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

/** Карточка помощника: просто крупный эмодзи на подсветке плитки. */
export function ServiceArt({ emoji }: { id?: string; emoji: string }) {
  return (
    <span className="shop-card-emoji" aria-hidden="true">
      {emoji}
    </span>
  )
}

/**
 * Превью товара для карточки магазина. Для еды и декора — готовые картинки
 * из public/art (единый стиль, рисует AI); пока картинка грузится или если
 * её нет — рисованная иконка-заглушка (foodArt/scene). Аксессуар всегда
 * живой: питомец игрока носит товар (у яйца — манекен, чтобы не выдать гены).
 */
export default function ItemPreview({ item, stage, appearance }: ItemPreviewProps) {
  const [artOk, setArtOk] = useState(item.kind === 'accessory')
  useEffect(() => {
    if (item.kind === 'accessory') setArtOk(true)
    else setArtOk(false)
  }, [item.id, item.kind])
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    if (item.kind === 'accessory') {
      // живой питомец в товаре; у яйца — манекен, чтобы не выдать гены
      const look = stage === 'egg' ? MANNEQUIN : appearance
      const petStage = stage === 'egg' ? 'adult' : stage
      // над телом — убор, нимб и длинные уши, под ним — тень: вписываем всё в кадр
      const over = 26 + (look.ears === 'long' ? 30 : 0)
      const s = Math.min(0.95, (H - 12) / (petBodyHeight(petStage, look.body) + over))
      ctx.setTransform(2, 0, 0, 2, 0, 0)
      ctx.clearRect(0, 0, W, H)
      ctx.translate(W / 2 - (SCENE_W / 2) * s, H * 0.94 - (GROUND_Y + 6) * s)
      ctx.scale(s, s)
      drawPet(ctx, petStage, 'happy', look, createVisualState(), PREVIEW_MS, 0, 0, [item.id])
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, W, H)
    // цветное поле рисуется всегда: у вырезок с альфой оно видно сквозь картинку
    const hue = BACKDROP_HUE[item.id]
    if (hue !== undefined) drawBackdrop(ctx, hue)
    // картинка загрузилась — иконка-заглушка не нужна, иначе она просвечивает
    if (artOk) {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }
    if (item.kind === 'decor') {
      drawDecorIcon(ctx, W, H, item.id, PREVIEW_MS)
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      return
    }

    drawFoodIcon(ctx, W, H, item.id)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
  }, [item, stage, appearance, artOk])
  const art = itemArtSrc(item)
  return (
    <>
      <canvas ref={ref} width={W * 2} height={H * 2} aria-hidden="true" />
      {item.kind !== 'accessory' && (
        <img
          key={item.id}
          className={art.cls}
          src={art.src}
          alt=""
          aria-hidden="true"
          onLoad={() => setArtOk(true)}
          onError={() => setArtOk(false)}
        />
      )}
    </>
  )
}
