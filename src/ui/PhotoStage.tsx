import { useLayoutEffect, useRef } from 'react'
import { reducedMotion } from './motion'

export interface Photo {
  file: string; w: number; h: number; focus: [number, number]; tone: string; sky: 'left' | 'right' | 'top' | 'bottom'
  shows: string; title: string; author: string; licence: string; licenceUrl: string; source: string; changes?: string
}

const CW = 11
const CH = 18
const MS = 900
/** Width of the strip of characters that runs ahead of the new photograph. */
const BAND = 0.26

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)

/** A full-width photograph. The next one is written across the old one by a moving strip of ones and noughts in its own colours. */
export function PhotoStage({ photo }: { photo: Photo }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const ticket = useRef(0)
  useLayoutEffect(() => {
    const el = box.current
    const c = canvas.current
    if (!el || !c) return
    const mine = ++ticket.current
    let raf = 0
    const img = new Image()
    img.src = photo.file
    img.alt = photo.shows
    img.draggable = false
    img.style.objectPosition = `${photo.focus[0] * 100}% ${photo.focus[1] * 100}%`
    const settle = () => { el.querySelectorAll('img').forEach((x) => { if (x !== img) x.remove() }); img.style.clipPath = ''; c.hidden = true }
    img.decode().then(() => {
      if (mine !== ticket.current) return
      // A change made during a change starts from the photograph that was arriving.
      el.querySelectorAll('img').forEach((x, i, all) => { if (i < all.length - 1) x.remove(); else x.style.clipPath = '' })
      const w = el.clientWidth
      const h = el.clientHeight
      if (reducedMotion() || !w) { el.insertBefore(img, c); return settle() }
      const cols = Math.ceil(w / CW)
      const rows = Math.ceil(h / CH)
      // The photograph's own colours, sampled as it will be cropped.
      const s = document.createElement('canvas')
      s.width = cols
      s.height = rows
      const q = s.getContext('2d', { willReadFrequently: true })!
      const k = Math.max(w / img.naturalWidth, h / img.naturalHeight)
      const [iw, ih] = [w / k, h / k]
      q.drawImage(img, (img.naturalWidth - iw) * photo.focus[0], (img.naturalHeight - ih) * photo.focus[1], iw, ih, 0, 0, cols, rows)
      const px = q.getImageData(0, 0, cols, rows).data
      const dpr = Math.min(devicePixelRatio || 1, 1.5)
      c.width = w * dpr
      c.height = h * dpr
      const g = c.getContext('2d')!
      g.scale(dpr, dpr)
      g.font = '700 15px "B612 Mono", monospace'
      g.textBaseline = 'top'
      img.style.clipPath = 'inset(0 100% 0 0)'
      el.insertBefore(img, c)
      c.hidden = false
      const t0 = performance.now()
      const frame = (now: number) => {
        const t = Math.min((now - t0) / MS, 1)
        const front = ease(t) * (1 + BAND)
        img.style.clipPath = `inset(0 ${(1 - Math.min(Math.max(front - BAND, 0), 1)) * 100}% 0 0)`
        g.clearRect(0, 0, w, h)
        const lo = Math.max(Math.floor((front - BAND) * cols), 0)
        const hi = Math.min(Math.ceil(front * cols), cols)
        const beat = Math.floor((now - t0) / 60)
        for (let x = lo; x < hi; x++) {
          const near = (front - x / cols) / BAND // 0 at the leading edge, 1 where the photograph is whole
          for (let y = 0; y < rows; y++) {
            const r = hash(y * 211 + x)
            if (r > near * 1.5) continue
            const i = (y * cols + x) * 4
            const colour = `rgb(${px[i]} ${px[i + 1]} ${px[i + 2]})`
            if (near > 0.45 + r * 0.4) { g.fillStyle = colour; g.fillRect(x * CW, y * CH, CW + 0.5, CH + 0.5); g.fillStyle = 'rgb(255 255 255 / 0.45)' } else g.fillStyle = colour
            if (near < 0.9) g.fillText(hash(y * 57 + x * 131 + beat) > 0.5 ? '1' : '0', x * CW + 1, y * CH + 1)
          }
        }
        if (t < 1) raf = requestAnimationFrame(frame)
        else settle()
      }
      img.animate([{ transform: 'scale(1.04)' }, { transform: 'none' }], { duration: 1100, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
      raf = requestAnimationFrame(frame)
    }, () => {})
    return () => cancelAnimationFrame(raf)
  }, [photo])
  return <div className="photo" ref={box} style={{ background: photo.tone }}><canvas ref={canvas} aria-hidden="true" hidden /></div>
}
