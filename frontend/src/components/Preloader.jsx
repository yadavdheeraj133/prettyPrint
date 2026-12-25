import { useEffect, useState } from 'react'
import { prefersReducedMotion } from '../lib/motion'

export default function Preloader() {
  const reduced = prefersReducedMotion()
  const [progress, setProgress] = useState(reduced ? 100 : 0)
  const [out, setOut] = useState(false)
  const [gone, setGone] = useState(reduced)

  useEffect(() => {
    if (reduced) {
      document.body.classList.add('ready')
      return undefined
    }

    document.body.classList.remove('ready')
    const start = performance.now()
    let raf = 0
    let timeout = 0

    const tick = (now) => {
      const k = Math.min(1, (now - start) / 1300)
      setProgress(Math.round(k * 100))
      if (k < 1) {
        raf = requestAnimationFrame(tick)
      } else {
        setOut(true)
        document.body.classList.add('ready')
        timeout = window.setTimeout(() => setGone(true), 900)
      }
    }

    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      clearTimeout(timeout)
    }
  }, [reduced])

  if (gone) return null

  return (
    <div id="pre" className={out ? 'out' : ''} aria-hidden="true">
      <div className="pn">{progress}%</div>
      <div className="pb">
        <i style={{ width: `${progress}%` }} />
      </div>
      <p>Warming up the printer</p>
    </div>
  )
}
