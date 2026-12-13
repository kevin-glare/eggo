import type { ReactNode } from 'react'

interface ShopCardProps {
  /** превью: канвас ItemPreview или крупный эмодзи */
  art: ReactNode
  title: string
  desc: string
  /** куплено навсегда: галочка на превью */
  owned?: boolean
  /** подпись галочки для скринридера */
  ownedLabel: string
  /** надето или стоит на сцене: золотая рамка */
  on?: boolean
  /** кнопка цены, «Надеть»/«Снять» или чип состояния */
  children: ReactNode
}

/** Карточка товара в магазине: превью, название, польза, действие. */
export default function ShopCard({ art, title, desc, owned = false, ownedLabel, on = false, children }: ShopCardProps) {
  return (
    <div className={on ? 'shop-card on' : 'shop-card'}>
      <div className="shop-card-art">
        {art}
        {owned && (
          <span className="shop-card-check" role="img" aria-label={ownedLabel}>
            ✓
          </span>
        )}
      </div>
      <p className="shop-card-name">{title}</p>
      <p className="shop-card-desc">{desc}</p>
      <div className="shop-card-foot">{children}</div>
    </div>
  )
}
