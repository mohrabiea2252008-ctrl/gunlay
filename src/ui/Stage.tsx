import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import type { Art } from '../types2'
import { type Morph, morph, type Picture, readPicture } from './codeMorph'
import { reducedMotion } from './motion'
import { coatOf, hueOf } from './paint'

const ARRIVE = 'cubic-bezier(0.16, 1, 0.3, 1)'

/** The page's coat of paint. A new nation's paint sweeps across from the left, in step with the vehicle that brings it. */
export function Paint({ nation }: { nation: string }) {
  const box = useRef<HTMLDivElement>(null)
  const last = useRef('')
  useLayoutEffect(() => {
    const el = box.current
    if (!el || last.current === nation) return
    const first = !last.current
    last.current = nation
    document.documentElement.style.setProperty('--hue', String(hueOf(nation)))
    const coat = document.createElement('div')
    coat.style.background = coatOf(nation)
    document.documentElement.style.background = coatOf(nation)
    el.append(coat)
    const settle = () => { while (el.firstChild !== coat && el.firstChild) el.firstChild.remove() }
    if (first || reducedMotion()) return settle()
    const a = coat.animate([{ transform: 'translateX(-112%) skewX(-8deg)' }, { transform: 'translateX(0) skewX(-8deg)' }], { duration: 620, easing: ARRIVE })
    a.onfinish = settle
  }, [nation])
  return <div className="paint" ref={box} aria-hidden="true" />
}

interface StageProps {
  id: string
  name: string
  art: Art | undefined
  imageRef?: RefObject<HTMLDivElement | null>
  children?: ReactNode
}

const cache = new Map<string, HTMLImageElement>()
/** A decoded picture, kept, so going back to a vehicle is instant. */
export function picture(file: string): Promise<HTMLImageElement> {
  const known = cache.get(file)
  if (known) return Promise.resolve(known)
  const img = new Image()
  img.src = file
  return img.decode().then(() => {
    if (cache.size > 40) cache.delete(cache.keys().next().value!)
    cache.set(file, img)
    return img
  })
}

let ticket = 0
/** Runs `then` once the picture is decoded, or after 200 ms, so picture, paint and text start together. Only the newest call counts. */
export function whenReady(file: string, then: () => void) {
  const mine = ++ticket
  void Promise.race([picture(file).catch(() => undefined), new Promise((r) => setTimeout(r, 200))]).then(() => { if (mine === ticket) then() })
}

/** Shows the chosen vehicle. Changing it takes the old one apart into characters and builds the new one from them. */
export function Stage({ name, art, imageRef, children }: StageProps) {
  const own = useRef<HTMLDivElement>(null)
  const box = imageRef ?? own
  const canvas = useRef<HTMLCanvasElement>(null)
  const last = useRef<{ picture: Picture; x: number; y: number } | null>(null)
  const running = useRef<Morph | null>(null)
  const busy = useRef(false)
  const calm = useRef(0)
  const ticket = useRef(0)
  const file = art?.file

  useLayoutEffect(() => {
    const el = box.current
    const c = canvas.current
    if (!el || !c || !file) return
    const mine = ++ticket.current
    const clear = () => el.querySelectorAll('img').forEach((x) => x.remove())
    picture(file).then((source) => {
      if (mine !== ticket.current) return
      // Clicking on quickly: the picture fades over. The characters are for a change someone is watching.
      const hurried = busy.current
      running.current?.stop()
      const w = el.clientWidth
      const h = el.clientHeight
      const settle = () => {
        clear()
        const img = source.cloneNode() as HTMLImageElement
        img.alt = name
        img.draggable = false
        el.append(img)
        c.hidden = true
      }
      if (reducedMotion() || !w) return settle()
      if (hurried) {
        const [r, s] = [el.getBoundingClientRect(), el.parentElement!.getBoundingClientRect()]
        last.current = { picture: readPicture(source, w, h, Math.min(devicePixelRatio || 1, 2)), x: r.x - s.x, y: r.y - s.y }
        settle()
        el.querySelector('img')?.animate([{ opacity: 0.2 }, { opacity: 1 }], 140)
        busy.current = true
        clearTimeout(calm.current)
        calm.current = window.setTimeout(() => { busy.current = false }, 260)
        return
      }
      const dpr = Math.min(devicePixelRatio || 1, 2)
      const next = readPicture(source, w, h, dpr)
      const from = last.current
      const [r, s] = [el.getBoundingClientRect(), el.parentElement!.getBoundingClientRect()]
      const at = { x: r.x - s.x, y: r.y - s.y }
      last.current = { picture: next, ...at }
      c.hidden = false
      const run = morph(c, from?.picture ?? null, next, dpr, from ? [from.x - at.x, from.y - at.y] : undefined)
      running.current = run
      busy.current = true
      clear()
      run.done.then((whole) => { if (whole) busy.current = false; if (whole && mine === ticket.current) settle() })
    }, () => { if (mine === ticket.current) { clear(); c.hidden = true; last.current = null } })
  }, [file]) // eslint-disable-line
  useEffect(() => () => running.current?.stop(), [])

  return (
    <div className="stage">
      <div className="vehicle" ref={box} style={{ '--nose': art?.box[2] ?? 0.9, '--foot': art?.box[3] ?? 0.95 } as CSSProperties}>
        <canvas ref={canvas} aria-hidden="true" hidden />
      </div>
      {children}
    </div>
  )
}

/** Text that decodes into its new value: ones and noughts first, then the letters settle from the left. */
export function Roll({ children, as: Tag = 'span', className }: { children: string; as?: 'span' | 'h1' | 'h2' | 'p'; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const before = useRef(children)
  useLayoutEffect(() => {
    if (before.current === children) return
    before.current = children
    const el = ref.current
    if (!el || reducedMotion()) return
    // Each letter keeps the room it will need, so nothing around it moves while the text decodes.
    el.textContent = ''
    const cells = [...children].map((ch) => {
      const outer = document.createElement('span')
      outer.className = 'glyph'
      outer.textContent = ch
      el.append(outer)
      return outer
    })
    const step = Math.min(26, 420 / Math.max(cells.length, 1))
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = now - t0 - 60
      let open = false
      cells.forEach((c, i) => {
        const settled = t > 120 + i * step || c.textContent === ' '
        if (settled) delete c.dataset.code
        else { open = true; c.dataset.code = Math.sin((i + 1) * 91.7 + Math.floor(now / 45) * 13.3) > 0 ? '1' : '0' }
      })
      if (open) raf = requestAnimationFrame(tick)
      else el.textContent = children
    }
    tick(t0)
    return () => { cancelAnimationFrame(raf); el.textContent = children }
  }, [children])
  return <Tag className={className ? `roll ${className}` : 'roll'} aria-label={Tag === 'h1' || Tag === 'h2' ? children : undefined}><span ref={ref}>{children}</span></Tag>
}
