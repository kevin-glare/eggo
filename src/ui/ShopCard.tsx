import type { ReactNode } from 'react'

interface ShopCardProps {
  /** превью: канвас ItemPreview, эмодзи помощника или мини-арт питомца */
  art: ReactNode
  title: string
  /** польза: видна в карточке и дублируется в tooltip */
  desc?: string
  /** куплено навсегда: галочка на превью */
  owned?: boolean
  /** подпись галочки для скринридера */
  ownedLabel: string
  /** надето или стоит на сцене: золотая рамка */
  on?: boolean
  /** кнопка цены, «Надеть»/«Снять» или чип состояния */
  children: ReactNode
}

/** Карточка магазина: превью, название, польза, действие — все разделы одинаковы. */
export default function ShopCard({ art, title, desc, owned = false, ownedLabel, on = false, children }: ShopCardProps) {
  const cls = on ? 'shop-card on' : 'shop-card'
  return (
    <div className={cls} title={desc}>
      <div className="shop-card-art">
        {art}
        {owned && (
          <span className="shop-card-check" role="img" aria-label={ownedLabel}>
            ✓
          </span>
        )}
      </div>
      <div className="shop-card-body">
        <p className="shop-card-name">{title}</p>
        {desc && <p className="shop-card-desc">{desc}</p>}
      </div>
      <div className="shop-card-foot">{children}</div>
    </div>
  )
}
