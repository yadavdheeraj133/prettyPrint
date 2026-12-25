import { useEffect, useRef } from 'react'
import { prefersReducedMotion } from '../lib/motion'

const BIG_TARGETS = 'a,button,.card,.drop,.shop,.pm,.ticket,.giant span'

export default function Cursor() {
  const ringRef = useRef(null)

  useEffect(() => {
    if (!window.matchMedia('(hover: hover)').matches || prefersReducedMotion()) {
      return undefined
    }
    const ring = ringRef.current
    if (!ring) return undefined

    let cx = 0
    let cy = 0
    let tx = 0
    let ty = 0
    let raf = 0

    const onMove = (e) => {
      tx = e.clientX
      ty = e.clientY

      const target = e.target instanceof Element ? e.target : null
      ring.classList.toggle('big', Boolean(target?.closest(BIG_TARGETS)))

      const button = target?.closest('.btn:not([disabled])')
      if (button) {
        const r = button.getBoundingClientRect()
        button.style.setProperty('--mx', `${(e.clientX - r.left - r.width / 2) * 0.22}px`)
        button.style.setProperty('--my', `${(e.clientY - r.top - r.height / 2) * 0.3}px`)
      }

      const card = target?.closest('.card.shop')
      if (card) {
        const r = card.getBoundingClientRect()
        const rotateX = -((e.clientY - r.top) / r.height - 0.5) * 5
        const rotateY = ((e.clientX - r.left) / r.width - 0.5) * 5
        card.style.transform = `perspective(800px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`
      }
    }

    const onOut = (e) => {
      const target = e.target instanceof Element ? e.target : null
      const button = target?.closest('.btn')
      if (button) {
        button.style.removeProperty('--mx')
        button.style.removeProperty('--my')
      }
      const card = target?.closest('.card.shop')
      if (card) card.style.transform = ''
    }

    const loop = () => {
      cx += (tx - cx) * 0.2
      cy += (ty - cy) * 0.2
      ring.style.transform = `translate(${cx}px, ${cy}px)`
      raf = requestAnimationFrame(loop)
    }

    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseout', onOut)
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseout', onOut)
    }
  }, [])

  return <div id="cur" ref={ringRef} aria-hidden="true" />
}
