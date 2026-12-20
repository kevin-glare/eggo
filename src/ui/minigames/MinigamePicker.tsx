import { useCallback, useEffect, useRef, useState } from 'react'
import { MINIGAME_IDS } from '../../game/minigames'
import type { MinigameId } from '../../game/minigames/types'
import { fetchLeaderboard, hapticTap, tg, type DayBoard, type LeaderboardView } from '../../telegram'
import { useStrings } from '../i18n'
import { useDialogFocus } from '../useDialogFocus'

interface MinigamePickerProps {
  /** рекорды игр: у неигранных плитки рекорда нет */
  best: Partial<Record<MinigameId, number>>
  /** игра дня: на её плитке бейдж 🔥 ×2 */
  dayGameId: MinigameId
  /** таблица игры дня, приехавшая с синком (и кэш прошлого синка); null — данных ещё нет */
  board: DayBoard | null
  onPick: (id: MinigameId | 'random') => void
  onClose: () => void
}

/** Сколько строк чужого топа показывать: пикер должен остаться компактным. */
const LB_ROWS_SHOWN = 5

/** Пауза перед единственным тихим ретраем запасного fetch после сетевой неудачи. */
const LB_RETRY_MS = 2500

/** Что принёс запасной fetch; null в состоянии — запрос ещё в полёте. */
type FetchedBoard = LeaderboardView | 'empty' | 'offline' | 'hidden'

/**
 * Выбор мини-игры кнопкой «Играть»: плитка «Случайная» сохраняет сюрприз,
 * дальше — все игры с рекордами и бейджем игры дня. Паттерн меню:
 * фокус-ловушка, Escape, BackButton; выход без выбора награды не трогает.
 */
export default function MinigamePicker({ best, dayGameId, board, onPick, onClose }: MinigamePickerProps) {
  const str = useStrings()
  const panelRef = useRef<HTMLElement>(null)
  useDialogFocus(panelRef, true, onClose)
  // таблица игры дня рисуется сразу из состояния синка — он доезжает и в
  // капризных сетях, где отдельный запрос таблицы виснет. Fetch остаётся
  // запасным: освежить топ, пока пикер открыт, и что-то показать, если синка
  // не было вовсе; в не-Telegram данных нет ниоткуда — секция не рисуется
  const [fetched, setFetched] = useState<FetchedBoard | null>(null)
  const retriedRef = useRef(false)
  useEffect(() => {
    let cancelled = false
    const load = (): void => {
      void fetchLeaderboard(dayGameId).then((b) => {
        if (cancelled) return
        setFetched(b ?? 'hidden')
        // в части мобильных сетей запрос тихо висит: один быстрый ретрай часто спасает
        if (b === 'offline' && !retriedRef.current) {
          retriedRef.current = true
          setTimeout(load, LB_RETRY_MS)
        }
      })
    }
    load()
    return () => {
      cancelled = true
    }
  }, [dayGameId])

  // свой топ из синка приоритетнее запасного fetch: он свежее по определению —
  // пересчитывается при каждом обмене, а не один раз на открытие пикера
  const instant = board !== null && board.game === dayGameId ? board : null
  const shown: DayBoard | LeaderboardView | null =
    instant ?? (fetched !== null && typeof fetched !== 'string' ? fetched : null)
  const sectionVisible = instant !== null || fetched !== 'hidden'

  // BackButton Telegram: закрытие без выбора
  useEffect(() => {
    const btn = tg()?.BackButton
    if (!btn) return
    btn.show()
    btn.onClick(onClose)
    return () => {
      btn.offClick(onClose)
      btn.hide()
    }
  }, [onClose])

  const pick = useCallback(
    (id: MinigameId | 'random') => {
      hapticTap()
      onPick(id)
    },
    [onPick],
  )

  return (
    <div className="mg-root">
      <section
        className="mg-screen"
        role="dialog"
        aria-modal="true"
        aria-label={str.pickTitle}
        ref={panelRef}
        tabIndex={-1}
      >
        <header className="mg-head">
          <p className="mg-title">{str.pickTitle}</p>
          {/* закрыть — как в меню: без выбора награды не трогаем */}
          <button
            type="button"
            className="tool-btn"
            onClick={() => {
              hapticTap()
              onClose()
            }}
            aria-label={str.menuClose}
          >
            ✕
          </button>
        </header>
        {/* один скроллящийся столбец: все плитки, ниже — таблица; таблица никогда
            не делит высоту со списком и не сжимает его */}
        <div className="picker-scroll">
          <div className="picker-list">
            <button type="button" className="picker-tile random" onClick={() => pick('random')}>
              <span className="picker-name">🎲 {str.pickRandom}</span>
            </button>
            {MINIGAME_IDS.map((id) => (
              <button key={id} type="button" className="picker-tile" onClick={() => pick(id)}>
                <span className="picker-name">{str.game[id].title}</span>
                {id === dayGameId && <span className="picker-day" title={str.pickDayTitle}>🎯 ×2</span>}
                {best[id] !== undefined && <span className="mg-chip">{str.mgBest(best[id]!)}</span>}
              </button>
            ))}
          </div>
          {sectionVisible && (
            <section className="lb" aria-label={str.lbTitle}>
              <p className="lb-title">
                {str.lbTitle} · {str.game[dayGameId].title}
              </p>
              {shown !== null ? (
                <>
                  {shown.you !== null && <p className="lb-you">{str.lbYou(shown.you)}</p>}
                  <ul className="lb-rows">
                    {shown.rows.slice(0, LB_ROWS_SHOWN).map((r) => (
                      <li key={r.place} className={r.place === shown.you ? 'lb-row me' : 'lb-row'}>
                        <span className="lb-place num">{r.place}</span>
                        <span className="lb-name">{r.name || str.lbAnon}</span>
                        <span className="lb-best num">{r.best}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : fetched === 'empty' ? (
                <p className="lb-empty">{str.lbEmpty}</p>
              ) : fetched === 'offline' ? (
                <p className="lb-empty">{str.lbOffline}</p>
              ) : (
                <p className="lb-empty">{str.lbLoading}</p>
              )}
            </section>
          )}
        </div>
      </section>
    </div>
  )
}
