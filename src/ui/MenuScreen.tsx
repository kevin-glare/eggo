import { useEffect, useRef, useState } from 'react'
import type { ActionResult } from '../game/actions'
import type { TraitId } from '../game/character'
import type { ShopItemConfig } from '../game/config'
import type { BuyReason } from '../game/economy'
import type { ServiceId } from '../game/services'
import type { PetState } from '../game/types'
import type { Mood } from '../game/types'
import { setLang, useLang, useStrings } from './i18n'
import InvitePanel from './InvitePanel'
import HelpPanel from './HelpPanel'
import ItemPreview from './ItemPreview'
import PetBadge from './PetBadge'
import ShopCard from './ShopCard'
import Toggle from './Toggle'
import { useDialogFocus } from './useDialogFocus'
import { isSoundOn, playSound, setSoundOn } from './sound'
import { track } from '../metrika'
import { hapticTap, hapticWarning, tg } from '../telegram'

/** Иконки черт характера — рядом с подписью в профиле. */
const TRAIT_ICONS: Record<TraitId, string> = { sweetTooth: '🍭', playful: '🎾', affectionate: '💗' }

/** Ряды помощников в магазине — в этом порядке; ключи как у цен и строк. */
const SERVICES = ['feed', 'wash', 'sleep', 'vitamin', 'nanny'] as const
type ShopService = (typeof SERVICES)[number]
const SERVICE_EMOJI: Record<ShopService, string> = { feed: '🍽', wash: '🧼', sleep: '🌙', vitamin: '💊', nanny: '🧑‍🍼' }

/** Подэкраны меню: корень с рядами и карточки-объяснения поверх главного экрана. */
export type MenuView = 'root' | 'invite' | 'help' | 'achievements' | 'shop'

interface MenuScreenProps {
  open: boolean
  /** какой подэкран открывать: ☰ ведёт в корень, кнопка магазина — сразу в магазин */
  openView: MenuView
  onClose: () => void
  /** питомец для карточки-профиля и мини-арта */
  pet: PetState
  /** переименование: ActionResult с reason для ошибки формы; null — питомца нет */
  onRename: (name: string) => ActionResult | null
  /** предел длины имени из config.nameMaxLength */
  nameMaxLength: number
  /** цена смены имени из config.shop.renamePrice */
  renamePrice: number
  /** полный каталог достижений — порядок строк подэкрана */
  achievementIds: string[]
  /** открытые достижения питомца */
  unlockedAchievements: string[]
  /** каталог магазина из config.shop.items */
  shopItems: ShopItemConfig[]
  /** раскрытые черты характера: только уровнем ≥ 1, в порядке каталога */
  traits: { id: TraitId; level: number }[]
  /** магазин открыт: отметить квест «загляни в магазин» */
  onShopVisit?: () => void
  /** покупка: отказ несёт reason для тоста в меню */
  onBuy: (id: string) => { ok: boolean; reason?: BuyReason }
  /** цены автосервисов из config.services.prices */
  servicePrices: { feed: number; wash: number; sleep: number; vitamin: number; nanny: number }
  /** покупка суточного пропуска («няня» — все три) */
  onBuyService: (id: ServiceId | 'nanny') => { ok: boolean; reason?: 'no-stars' }
  /** витамин: лечит сразу; здоровому не нужен */
  onVitamin: () => { ok: boolean; reason?: 'healthy' | 'no-stars' }
  /** надеть/снять купленную косметику */
  onActivate: (id: string) => { ok: boolean }
  /** настроение питомца — рисуется в мини-арте */
  mood: Mood
  /** уведомления: состояние и переключение — из useNotifications в App */
  notifSupported: boolean
  notifEnabled: boolean
  notifBusy: boolean
  onToggleNotifications: () => void
  /** нотис тумблера пушей: показываем внутри меню, где он виден */
  notifNotice: string | null
  /** «Позови друга»: штатный шер Telegram со ссылкой-приглашением */
  onShare: () => void
  /** «Написать автору»: открыть штатным клиентом Telegram */
  onAuthor: () => void
  /** показывать ли строку автора (ссылка не задана — строки нет) */
  authorUrl: string | null
  /** сколько друзей пришло (с сервера); null — счётчик ещё не приходил */
  invited: number | null
  /** звёздочек за каждого друга из config.shop.referralStarsPerFriend */
  perFriend: number
  version: string
  /** строка состояния синка под версией; null — строки нет (вне Telegram) */
  syncStatus: string | null
}

/**
 * Полноэкранный экран меню поверх игры: карточка-профиль, настройки, ссылки
 * и правила. «Позови друга» и «Как играть» — подэкраны внутри меню, больше
 * не карточки в потоке главного экрана. Закрывается ✕ и Escape.
 */
export default function MenuScreen({
  open,
  openView,
  onClose,
  pet,
  onRename,
  nameMaxLength,
  renamePrice,
  achievementIds,
  unlockedAchievements,
  shopItems,
  traits,
  onShopVisit,
  onBuy,
  servicePrices,
  onBuyService,
  onVitamin,
  onActivate,
  mood,
  notifSupported,
  notifEnabled,
  notifBusy,
  onToggleNotifications,
  notifNotice,
  onShare,
  onAuthor,
  authorUrl,
  invited,
  perFriend,
  version,
  syncStatus,
}: MenuScreenProps) {
  const str = useStrings()
  const lang = useLang()
  const [view, setView] = useState<MenuView>('root')
  // открытие с нужным подэкраном: ☰ → корень, кнопка магазина → магазин
  useEffect(() => {
    if (open) setView(openView)
  }, [open, openView])
  // магазин реально открыт (из меню, панели действий или «что нового»):
  // раз за открытие отмечаем квест «загляни в магазин»
  const onShopVisitRef = useRef(onShopVisit)
  onShopVisitRef.current = onShopVisit
  useEffect(() => {
    if (open && view === 'shop') onShopVisitRef.current?.()
  }, [open, view])
  // смена имени за звёздочки: инлайн-форма в разделе магазина «Имя питомца»
  const [renaming, setRenaming] = useState(false)
  const [draftName, setDraftName] = useState('')

  const startRename = () => {
    setDraftName(pet.name ?? '')
    setRenaming(true)
  }

  const submitRename = () => {
    const result = onRename(draftName)
    setShopNoticeFlash(result?.ok ? str.renameDone : str.reason[result?.reason ?? 'invalid-name'])
    if (result?.ok) {
      setRenaming(false)
      playSound('win')
    } else {
      hapticWarning()
    }
  }

  // магазин: тост результата покупки внутри меню (слот нотиса пушей свободен)
  const [shopNotice, setShopNotice] = useState<string | null>(null)
  const shopNoticeRef = useRef<number>(0)

  const setShopNoticeFlash = (text: string) => {
    setShopNotice(text)
    window.clearTimeout(shopNoticeRef.current)
    shopNoticeRef.current = window.setTimeout(() => setShopNotice(null), 2600)
  }

  const handleBuy = (id: string) => {
    const item = shopItems.find((it) => it.id === id)
    const title = str.shopItem[id]?.title ?? id
    const res = onBuy(id)
    if (res.ok) playSound('win')
    else hapticWarning()
    setShopNoticeFlash(res.ok ? str.shopBought(item?.emoji ? `${item.emoji} ${title}` : title) : res.reason === 'dish-active' ? str.shopDishActive : str.shopNoStars)
  }

  const buyServiceRow = (id: ServiceId | 'nanny', title: string) => {
    const res = onBuyService(id)
    if (res.ok) playSound('win')
    else hapticWarning()
    setShopNoticeFlash(res.ok ? str.shopBought(title) : str.shopNoStars)
  }

  const buyVitaminRow = () => {
    const res = onVitamin()
    if (res.ok) playSound('win')
    else hapticWarning()
    setShopNoticeFlash(res.ok ? str.shopBought(str.svc.vitamin.title) : res.reason === 'healthy' ? str.serviceHealthy : str.shopNoStars)
  }

  const buyService = (id: ShopService) => {
    if (id === 'vitamin') buyVitaminRow()
    else buyServiceRow(id, str.svc[id].title)
  }

  /** Сколько часов осталось у пропуска сервиса; null — не активен. */
  const serviceLeftHours = (until: number): number | null => {
    const ms = until - Date.now()
    return ms > 0 ? Math.ceil(ms / 3_600_000) : null
  }
  /** До какого момента работает помощник; null — у витамина и няни нет своего поля. */
  const serviceUntil = (id: ShopService): number | null =>
    id === 'feed' ? pet.services.feedUntil : id === 'wash' ? pet.services.washUntil : id === 'sleep' ? pet.services.sleepUntil : null
  // звук: локальная настройка устройства, как язык
  const [soundOn, setSoundOnState] = useState(isSoundOn())
  const panelRef = useRef<HTMLElement>(null)
  // экран закрыт — подэкран сбрасывается, следующее открытие начинается с корня
  useEffect(() => {
    if (!open) setView('root')
  }, [open])
  // фокус-менеджмент диалога: фокус в панель, Tab не выпускает, Escape закрывает
  useDialogFocus(panelRef, open, onClose)
  // Telegram BackButton: из корня закрывает меню, из подэкрана ведёт назад
  useEffect(() => {
    if (!open) return
    const btn = tg()?.BackButton
    if (!btn) return
    btn.show()
    const onBack = () => {
      if (view === 'root') onClose()
      else setView('root')
    }
    btn.onClick(onBack)
    return () => {
      btn.offClick(onBack)
      btn.hide()
    }
  }, [open, view, onClose])

  // каждый ряд экрана отвечает на тап хаптикой
  const tap = (fn: () => void) => () => {
    hapticTap()
    fn()
  }

  const back = () => setView('root')

  // смена языка на живую: useStrings/useLang перерисовывают меню сами, без перезагрузки
  const switchLang = () => {
    track('lang-switch')
    setLang(lang === 'ru' ? 'en' : 'ru')
  }

  // тумблер звука: включение подтверждаем коротким «дзынь»
  const toggleSound = () => {
    const on = !soundOn
    setSoundOn(on)
    setSoundOnState(on)
    if (on) playSound('ding')
  }

  return (
    <div className={open ? 'menu-root open' : 'menu-root'} aria-hidden={!open}>
      <section
        className="menu-screen"
        role="dialog"
        aria-modal="true"
        aria-label={str.menuAria}
        ref={panelRef}
        tabIndex={-1}
      >
        <div className="menu-head">
          <p className="menu-title">{str.menuAria}</p>
          {/* на подэкранах — возврат левее закрытия всего меню */}
          <div className="menu-head-tools">
            {view !== 'root' && (
              <button type="button" className="tool-btn" onClick={tap(back)} aria-label={str.menuBack}>
                ←
              </button>
            )}
            <button type="button" className="tool-btn" onClick={tap(onClose)} aria-label={str.menuClose}>
              ✕
            </button>
          </div>
        </div>
        {/* тосты внутри меню: нотис пушей и результат покупки */}
        {notifNotice && <div className="menu-toast">{notifNotice}</div>}
        {shopNotice && <div className="menu-toast">{shopNotice}</div>}
        <div className="menu-body">
          {/* ключ = подэкран: смена вьюхи переигрывает слайд-анимацию */}
          <div className="menu-pane" key={view}>
          {view === 'root' ? (
            <>
              <div className="menu-profile">
                <PetBadge
                  stage={pet.stage}
                  mood={mood}
                  appearance={pet.appearance}
                  accessories={[
                    pet.cosmetics.accessories.head,
                    pet.cosmetics.accessories.face,
                    pet.cosmetics.accessories.neck,
                  ].filter((x): x is string => x !== null)}
                  className="menu-avatar"
                />
                <div className="menu-profile-text">
                  <p className="menu-profile-name">{pet.name?.trim() ? pet.name : str.stage[pet.stage]}</p>
                  {/* характер: черты с уровнями под именем; ни одной — строка не рисуется */}
                  {traits.length > 0 && (
                    <p className="menu-profile-traits" aria-label={str.characterAria}>
                      {traits.map((t) => (
                        <span className="trait-chip" key={t.id}>
                          <span aria-hidden="true">{TRAIT_ICONS[t.id]}</span> {str.traits[t.id]}{' '}
                          <span className="num">{t.level}</span>
                        </span>
                      ))}
                    </p>
                  )}
                </div>
                <div className="menu-profile-right">
                  <p className="menu-profile-stage">{str.stage[pet.stage]}</p>
                  <p className="menu-profile-age">
                    {str.ageLabel} <span className="num">{str.formatAge(pet.ageMs)}</span>
                  </p>
                </div>
              </div>
              {/* порядок пунктов задан владельцем: магазин → достижения →
                  как играть → позови друга → автор; настройки — внизу */}
              <nav className="menu-rows">
                <button
                  type="button"
                  className="menu-row"
                  onClick={tap(() => {
                    track('shop-open')
                    setView('shop')
                  })}
                >
                  <span className="menu-row-icon" aria-hidden="true">
                    🛍
                  </span>
                  <span className="menu-row-label">{str.menuShop}</span>
                  <span className="menu-profile-stars num">⭐ {pet.stars}</span>
                  <span className="menu-row-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
                <button
                  type="button"
                  className="menu-row"
                  onClick={tap(() => {
                    track('achievements-open')
                    setView('achievements')
                  })}
                >
                  <span className="menu-row-icon" aria-hidden="true">
                    🏅
                  </span>
                  <span className="menu-row-label">{str.menuAchievements}</span>
                  <span className="mg-chip">
                    {str.achievementsCount(unlockedAchievements.length, achievementIds.length)}
                  </span>
                  <span className="menu-row-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
                <button
                  type="button"
                  className="menu-row"
                  onClick={tap(() => {
                    track('help-open')
                    setView('help')
                  })}
                >
                  <span className="menu-row-icon" aria-hidden="true">
                    ❓
                  </span>
                  <span className="menu-row-label">{str.menuHelp}</span>
                  <span className="menu-row-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
                <button
                  type="button"
                  className="menu-row"
                  onClick={tap(() => {
                    track('invite-open')
                    setView('invite')
                  })}
                >
                  <span className="menu-row-icon" aria-hidden="true">
                    ✨
                  </span>
                  <span className="menu-row-label">{str.inviteAria}</span>
                  <span className="menu-row-chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
                {authorUrl !== null && (
                  <button type="button" className="menu-row" onClick={tap(onAuthor)}>
                    <span className="menu-row-icon" aria-hidden="true">
                      ✉️
                    </span>
                    <span className="menu-row-label">{str.authorAria}</span>
                    <span className="menu-row-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                )}
              </nav>
              <p className="menu-section">{str.menuSettings}</p>
              <nav className="menu-rows">
                <button type="button" className="menu-row" onClick={tap(switchLang)}>
                  <span className="menu-row-icon" aria-hidden="true">
                    🌐
                  </span>
                  <span className="menu-row-label">
                    {str.menuLang}: {lang === 'ru' ? 'Русский' : 'English'}
                  </span>
                </button>
                <button type="button" className="menu-row" onClick={tap(toggleSound)}>
                  <span className="menu-row-icon" aria-hidden="true">
                    {soundOn ? '🔊' : '🔇'}
                  </span>
                  <span className="menu-row-label">{soundOn ? str.menuSoundOn : str.menuSoundOff}</span>
                  <Toggle on={soundOn} label={soundOn ? str.menuSoundOn : str.menuSoundOff} />
                </button>
                {notifSupported && (
                  <button type="button" className="menu-row" onClick={tap(onToggleNotifications)} disabled={notifBusy}>
                    <span className="menu-row-icon" aria-hidden="true">
                      {notifEnabled ? '🔔' : '🔕'}
                    </span>
                    <span className="menu-row-label">{notifEnabled ? str.menuNotifOn : str.menuNotifOff}</span>
                    <Toggle on={notifEnabled} label={notifEnabled ? str.menuNotifOn : str.menuNotifOff} />
                  </button>
                )}
              </nav>
              <p className="menu-footer">
                Eggo {str.menuVersion} {version}
              </p>
              {syncStatus !== null && <p className="menu-footer sync-status">{syncStatus}</p>}
            </>
          ) : (
            <div className="menu-sub">
              {view === 'shop' ? (
                <div className="shop">
                  {(['dish', 'accessory', 'decor'] as const).map((kind) => {
                    const items = shopItems.filter((it) => it.kind === kind)
                    if (items.length === 0) return null
                    const section = kind === 'dish' ? str.shopDishes : kind === 'accessory' ? str.shopAccessories : str.shopDecor
                    return (
                      <div key={kind}>
                        <p className="menu-section">{section}</p>
                        <div className="shop-grid">
                          {items.map((it) => {
                            const card = str.shopItem[it.id]
                            const active = it.kind === 'dish' && pet.dish === it.id
                            const worn = it.kind === 'accessory' && it.accSlot !== undefined && pet.cosmetics.accessories[it.accSlot] === it.id
                            const decorOn =
                              it.kind === 'decor' &&
                              it.decorSlot !== undefined &&
                              pet.cosmetics.decor[it.decorSlot] === it.id
                            const owned = it.kind !== 'dish' && pet.cosmetics.owned.includes(it.id)
                            return (
                              <ShopCard
                                key={it.id}
                                art={<ItemPreview item={it} stage={pet.stage} appearance={pet.appearance} />}
                                title={card?.title ?? it.id}
                                desc={it.kind === 'dish' ? str.dishBonusDesc(it.bonusPerFood ?? 0) : card?.desc}
                                badge={it.kind === 'dish' && it.bonusPerFood ? `+${it.bonusPerFood} 🍔` : undefined}
                                owned={owned}
                                ownedLabel={str.shopOwned}
                                on={active || worn || decorOn}
                              >
                                {active ? (
                                  <span className="mg-chip">{str.shopActive}</span>
                                ) : owned ? (
                                  <button
                                    type="button"
                                    className={worn || decorOn ? 'shop-buy ghost' : 'shop-buy'}
                                    onClick={tap(() => onActivate(it.id))}
                                  >
                                    {worn || decorOn ? str.remove : str.wear}
                                  </button>
                                ) : (
                                  <button type="button" className="shop-buy" onClick={tap(() => handleBuy(it.id))}>
                                    ⭐ {it.price}
                                  </button>
                                )}
                              </ShopCard>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                  <p className="menu-section">{str.shopServices}</p>
                  <div className="shop-grid services">
                    {SERVICES.map((id) => {
                      const until = serviceUntil(id)
                      const left = until === null ? null : serviceLeftHours(until)
                      return (
                        <ShopCard
                          key={id}
                          row
                          art={
                            <span className="shop-card-emoji" aria-hidden="true">
                              {SERVICE_EMOJI[id]}
                            </span>
                          }
                          title={str.svc[id].title}
                          desc={str.svc[id].desc}
                          ownedLabel={str.shopOwned}
                        >
                          {left !== null ? (
                            <span className="mg-chip">{str.serviceLeft(left)}</span>
                          ) : (
                            <button type="button" className="shop-buy" onClick={tap(() => buyService(id))}>
                              ⭐ {servicePrices[id]}
                            </button>
                          )}
                        </ShopCard>
                      )
                    })}
                  </div>
                  <p className="menu-section">{str.shopNameSection}</p>
                  <div className="shop-row">
                    <span className="shop-row-emoji" aria-hidden="true">
                      ✏️
                    </span>
                    {renaming ? (
                      <form
                        className="menu-rename"
                        onSubmit={(e) => {
                          e.preventDefault()
                          submitRename()
                        }}
                      >
                        <input
                          className="menu-rename-input"
                          value={draftName}
                          maxLength={nameMaxLength}
                          onChange={(e) => setDraftName(e.target.value)}
                          aria-label={str.renameAria}
                          autoFocus
                        />
                        <span className="menu-rename-price" aria-hidden="true">
                          {str.renamePriceHint(renamePrice)}
                        </span>
                        <button type="submit" className="menu-rename-btn save" aria-label={str.renameSave}>
                          ✓
                        </button>
                        <button
                          type="button"
                          className="menu-rename-btn"
                          onClick={tap(() => setRenaming(false))}
                          aria-label={str.renameCancel}
                        >
                          ✕
                        </button>
                      </form>
                    ) : (
                      <>
                        <span className="shop-row-title">{str.shopRenameTitle}</span>
                        <button type="button" className="shop-buy" onClick={tap(startRename)}>
                          ⭐ {renamePrice}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : view === 'invite' ? (
                <InvitePanel invited={invited} perFriend={perFriend} onShare={onShare} />
              ) : view === 'achievements' ? (
                <div className="menu-ach">
                  {achievementIds.map((id) => {
                    const open = unlockedAchievements.includes(id)
                    return (
                      <div key={id} className={open ? 'menu-ach-row open' : 'menu-ach-row'}>
                        <span className="menu-ach-icon" aria-hidden="true">
                          {open ? '🏅' : '🔒'}
                        </span>
                        <span className="menu-ach-title">{str.achievements[id]?.title ?? id}</span>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <HelpPanel />
              )}
            </div>
          )}
          </div>
        </div>
      </section>
    </div>
  )
}
