import { useEffect, useRef, useState } from 'react'
import { prefersReducedMotion } from '../lib/motion'

export function useCountUp(target, duration = 450) {
  const numeric = target === null || target === undefined ? null : Number(target)
  const [display, setDisplay] = useState(numeric ?? 0)
  const prevRef = useRef(numeric ?? 0)

  useEffect(() => {
    if (numeric === null || !Number.isFinite(numeric)) return
    const from = prevRef.current
    prevRef.current = numeric

    if (prefersReducedMotion() || from === numeric) {
      setDisplay(numeric)
      return
    }

    let raf = 0
    const start = performance.now()
    const tick = (now) => {
      const k = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - k, 3)
      setDisplay(from + (numeric - from) * eased)
      if (k < 1) raf = requestAnimationFrame(tick)
      else setDisplay(numeric)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [numeric, duration])

  return display
}
