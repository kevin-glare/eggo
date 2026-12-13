import type { ReactNode } from 'react'

interface ShopCardProps {
  /** превью: канвас ItemPreview или эмодзи помощника */
  art: ReactNode
  title: string
  /** польза: в плитке уходит в tooltip, в строке помощника видна */
  desc?: string
  /** бейдж на превью: у блюд «+N 🍔» */
  badge?: string
  /** куплено навсегда: галочка на превью */
  owned?: boolean
  /** подпись галочки для скринридера */
  ownedLabel: string
  /** надето или стоит на сцене: золотая рамка */
  on?: boolean
  /** строка вместо плитки: помощники с описанием */
  row?: boolean
  /** кнопка цены, «Надеть»/«Снять» или чип состояния */
  children: ReactNode
}

/** Карточка товара в магазине: превью, название, действие. */
export default function ShopCard({ art, title, desc, badge, owned = false, ownedLabel, on = false, row = false, children }: ShopCardProps) {
  const cls = ['shop-card', on && 'on', row && 'row'].filter(Boolean).join(' ')
  return (
    <div className={cls} title={desc}>
      <div className="shop-card-art">
        {art}
        {badge && (
          <span className="shop-card-badge" aria-hidden="true">
            {badge}
          </span>
        )}
        {owned && (
          <span className="shop-card-check" role="img" aria-label={ownedLabel}>
            ✓
          </span>
        )}
      </div>
      <div className="shop-card-body">
        <p className="shop-card-name">{title}</p>
        {row && desc && <p className="shop-card-desc">{desc}</p>}
        {/* в плитке описания нет — пользу блюда читает скринридер */}
        {!row && desc && <p className="sr-only">{desc}</p>}
      </div>
      <div className="shop-card-foot">{children}</div>
    </div>
  )
}
