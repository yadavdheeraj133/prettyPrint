import { prefersReducedMotion } from '../lib/motion'

const COLORS = ['#6B4BFF', '#FF7A2F', '#22D6A0', '#FFD43B', '#FF5FA2']

export function fireConfetti() {
  if (prefersReducedMotion()) return
  for (let i = 0; i < 44; i += 1) {
    const piece = document.createElement('i')
    piece.className = 'cf'
    piece.style.cssText = [
      'left:50%',
      'top:38%',
      `background:${COLORS[i % COLORS.length]}`,
      `--x:${(Math.random() - 0.5) * 720}px`,
      `--y:${-120 - Math.random() * 260}px`,
      `--r:${Math.random() * 720}deg`,
    ].join(';')
    document.body.appendChild(piece)
    window.setTimeout(() => piece.remove(), 1500)
  }
}

export default function Confetti() {
  return null
}
