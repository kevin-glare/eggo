import { useEffect, useRef } from 'react'

/**
 * Единственный игровой цикл канвасной мини-игры: requestAnimationFrame
 * с зажимом dt (как у главной сцены), останов на размонтировании и на
 * active = false — пауза оверлея, сворачивание вкладки.
 *
 * Возвращает реф времени партии: сколько миллисекунд игра шла без пауз
 * (в том же зажатом dt, что и шаги ядра). Итог снимает его в момент конца —
 * дальше цикл ещё дорисовывает, но в исход это уже не попадает.
 */
export function useGameLoop(callback: (dtMs: number) => void, active: boolean) {
  const cbRef = useRef(callback)
  cbRef.current = callback
  const playedRef = useRef(0)
  useEffect(() => {
    if (!active) return
    let raf = 0
    let last = performance.now()
    const frame = (now: number) => {
      const dt = Math.min(64, now - last)
      last = now
      playedRef.current += dt
      cbRef.current(dt)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [active])
  return playedRef
}
