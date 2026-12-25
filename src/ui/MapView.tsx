import { ChevronDown, Crosshair, Maximize, Minus, Plus } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BattleMap } from '../types'
import type { MapVersion } from '../types2'
import { bearing, clampToMap, distance, gridRef, letter, lift, m, type Point } from './geo'
import { reducedMotion } from './motion'
import { useSize } from './useSize'

export type Tool = 'gun' | 'target'

interface View { x: number; z: number; s: number }

interface Props {
  map: BattleMap
  gun: Point | null
  target: Point | null
  tool: Tool
  /** Where the round comes down with the sight as set now. */
  fall: Point | null
  willHit: boolean
  /** Round in flight, or its last impact. */
  round: { at: Point; flying: boolean; hit: boolean } | null
  onTool: (t: Tool) => void
  onPlace: (t: Tool, p: Point) => void
  onChoose: () => void
  versions?: MapVersion[]
  version?: MapVersion | undefined
  onVersion?: (key: string) => void
  /** Filled with a function from world metres to a place in the window. */
  project?: RefObject<((q: Point) => { x: number; y: number }) | null>
}

const ARROWS: Record<string, Point> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }

export function MapView({ map, gun, target, tool, fall, willHit, round, onTool, onPlace, onChoose, project, versions = [], version, onVersion }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View | null>(null)
  const viewRef = useRef<View | null>(null)
  const goal = useRef<View | null>(null)
  const raf = useRef(0)
  const pointers = useRef(new Map<number, Point>())
  const drag = useRef<{ kind: 'pan' | Tool; moved: boolean; start: Point; view: View } | null>(null)
  const pinch = useRef<{ d: number; view: View; mid: Point } | null>(null)

  const [w, h] = useSize(box)
  const span = Math.max(map.ne[0] - map.sw[0], map.ne[1] - map.sw[1])
  const fitScale = Math.min(w, h) / span

  const fit = useCallback((): View => {
    return { x: (map.sw[0] + map.ne[0]) / 2, z: (map.sw[1] + map.ne[1]) / 2, s: fitScale }
  }, [map, fitScale])

  /** The opening view fills the pane, edge to edge, with the shot in the middle. */
  const open = useCallback((): View => {
    const mid = gun && target ? [(gun[0] + target[0]) / 2, (gun[1] + target[1]) / 2] as Point : gun ?? target
    const v = fit()
    return { x: mid?.[0] ?? v.x, z: mid?.[1] ?? v.z, s: Math.max(w / (map.ne[0] - map.sw[0]), h / (map.ne[1] - map.sw[1])) }
  }, [map, w, h, fit]) // eslint-disable-line

  const bound = useCallback((v: View): View => {
    const s = Math.min(Math.max(v.s, fitScale), fitScale * 14)
    const pad = (lo: number, hi: number, half: number, c: number) =>
      hi - lo <= half * 2 ? (lo + hi) / 2 : Math.min(Math.max(c, lo + half), hi - half)
    return { s, x: pad(map.sw[0], map.ne[0], w / 2 / s, v.x), z: pad(map.sw[1], map.ne[1], h / 2 / s, v.z) }
  }, [map, w, h, fitScale])

  const show = useCallback((v: View) => { viewRef.current = v; setView(v) }, [])

  const jump = useCallback((v: View) => {
    cancelAnimationFrame(raf.current)
    goal.current = null
    show(bound(v))
  }, [bound, show])

  /** Glides to a view. Frame-rate independent. */
  const glide = useCallback((v: View) => {
    goal.current = bound(v)
    if (reducedMotion()) return jump(v)
    cancelAnimationFrame(raf.current)
    let last = performance.now()
    const tick = (now: number) => {
      const from = viewRef.current
      const to = goal.current
      if (!from || !to) return
      const k = 1 - Math.exp(-(now - last) / 70)
      last = now
      const s = from.s * (to.s / from.s) ** k
      // Move the centre in step with the scale so the point under the cursor stays put.
      const q = Math.abs(to.s - from.s) < 1e-9 ? k : (1 / s - 1 / from.s) / (1 / to.s - 1 / from.s)
      const next = { s, x: from.x + (to.x - from.x) * q, z: from.z + (to.z - from.z) * q }
      const done = Math.abs(to.s / s - 1) < 0.001 && Math.hypot(to.x - next.x, to.z - next.z) * s < 0.3
      show(done ? to : next)
      if (!done) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }, [bound, jump, show])

  useLayoutEffect(() => { if (w && h) jump(open()) }, [map.id, w, h]) // eslint-disable-line
  useEffect(() => () => cancelAnimationFrame(raf.current), [])

  const toWorld = (v: View, px: number, py: number): Point => [v.x + (px - w / 2) / v.s, v.z - (py - h / 2) / v.s]
  const zoomAt = useCallback((factor: number, px = w / 2, py = h / 2, smooth = true) => {
    const v = goal.current ?? viewRef.current
    if (!v) return
    const s = Math.min(Math.max(v.s * factor, fitScale), fitScale * 14)
    const [wx, wz] = [v.x + (px - w / 2) / v.s, v.z - (py - h / 2) / v.s]
    const next = { s, x: wx - (px - w / 2) / s, z: wz + (py - h / 2) / s }
    smooth ? glide(next) : jump(next)
  }, [w, h, fitScale, glide, jump])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016)), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  const local = (e: PointerEvent): Point => {
    const r = (box.current as HTMLDivElement).getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  const onDown = (e: PointerEvent) => {
    if (!view || e.button !== 0) return
    const p = local(e)
    pointers.current.set(e.pointerId, p)
    box.current?.setPointerCapture(e.pointerId)
    cancelAnimationFrame(raf.current)
    goal.current = null
    const live = viewRef.current as View
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Point, Point]
      pinch.current = { d: distance(a, b), view: live, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }
      drag.current = null
      return
    }
    const mark = (e.target as Element).closest('[data-mark]')?.getAttribute('data-mark') as Tool | null
    drag.current = { kind: mark ?? 'pan', moved: false, start: p, view: live }
  }

  const onMove = (e: PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return
    const p = local(e)
    pointers.current.set(e.pointerId, p)
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [Point, Point]
      const { d, view: v, mid } = pinch.current
      const s = Math.min(Math.max((v.s * distance(a, b)) / d, fitScale), fitScale * 14)
      const [wx, wz] = toWorld(v, mid[0], mid[1])
      const now: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      jump({ s, x: wx - (now[0] - w / 2) / s, z: wz + (now[1] - h / 2) / s })
      return
    }
    const g = drag.current
    if (!g) return
    if (!g.moved && distance(g.start, p) < 5) return
    g.moved = true
    if (g.kind === 'pan') jump({ ...g.view, x: g.view.x - (p[0] - g.start[0]) / g.view.s, z: g.view.z + (p[1] - g.start[1]) / g.view.s })
    else onPlace(g.kind, clampToMap(map, toWorld(viewRef.current as View, p[0], p[1])))
  }

  const onUp = (e: PointerEvent) => {
    const g = drag.current
    pointers.current.delete(e.pointerId)
    if (pinch.current) {
      if (pointers.current.size === 0) pinch.current = null
      return
    }
    drag.current = null
    if (e.type === 'pointerup' && g?.kind === 'pan' && !g.moved && view) {
      const p = toWorld(view, ...local(e))
      if (p[0] >= map.sw[0] && p[0] <= map.ne[0] && p[1] >= map.sw[1] && p[1] <= map.ne[1]) onPlace(tool, p)
    }
  }

  const nudge = (which: Tool, at: Point) => (e: KeyboardEvent) => {
    const d = ARROWS[e.key]
    if (!d) return
    e.preventDefault()
    const k = e.shiftKey ? 50 : 5
    onPlace(which, clampToMap(map, [at[0] + d[0] * k, at[1] + d[1] * k]))
  }

  const at = (p: Point): Point => (view ? [w / 2 + (p[0] - view.x) * view.s, h / 2 - (p[1] - view.z) * view.s] : [0, 0])

  if (project) project.current = (q) => { const r = box.current!.getBoundingClientRect(); const [x, y] = at(q); return { x: r.x + x, y: r.y + y } }

  let overlay = null
  if (view) {
    const { zero, step, size: gs } = map.grid
    const cols = Math.ceil(gs[0] / step[0] - 0.05)
    const rows = Math.ceil(gs[1] / step[1] - 0.05)
    const [gx, gy] = at(zero)
    const cw = step[0] * view.s
    const rh = step[1] * view.s
    // Small squares: draw and label only every nth one until you zoom in.
    const nth = [1, 2, 5, 10, 20].find((k) => Math.min(cw, rh) * k >= 26) ?? 40
    const every = (n: number) => Array.from({ length: Math.ceil(n / nth) }, (_, i) => i * nth)
    // Labels sit outside the map when there is room beside it.
    const labelY = gy > 20 ? gy - 7 : 16
    const labelX = gx > 28 ? gx - 20 : 8
    const G = gun && at(gun)
    const T = target && at(target)
    const F = fall && at(fall)
    const R = round && at(round.at)
    const mid = G && T ? ([(G[0] + T[0]) / 2, (G[1] + T[1]) / 2] as Point) : null
    const turn = gun && target ? bearing(gun, target) : 0
    // Offset the range label to the side of the line, never on it.
    const side = mid ? ([Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)] as Point) : null
    const flip = side && side[0] < 0 ? -1 : 1

    overlay = (
      <svg className="overlay" width={w} height={h} aria-hidden={!gun && !target}>
        <g className="grid" aria-hidden="true">
          {[...every(cols).map((i) => i * cw), gs[0] * view.s].map((d) => <line key={`c${d}`} x1={gx + d} x2={gx + d} y1={gy} y2={gy + gs[1] * view.s} />)}
          {[...every(rows).map((i) => i * rh), gs[1] * view.s].map((d) => <line key={`r${d}`} y1={gy + d} y2={gy + d} x1={gx} x2={gx + gs[0] * view.s} />)}
        </g>
        <g className="grid-label" aria-hidden="true">
          {every(cols).map((i) => <text key={`n${i}`} x={gx + (i * cw + Math.min((i + 1) * cw, gs[0] * view.s)) / 2} y={labelY} textAnchor="middle">{i + 1}</text>)}
          {every(rows).map((i) => <text key={`l${i}`} x={labelX} y={gy + (i * rh + Math.min((i + 1) * rh, gs[1] * view.s)) / 2 + 4}>{letter(i)}</text>)}
        </g>
        {G && T && <><line className="shot-case" x1={G[0]} y1={G[1]} x2={T[0]} y2={T[1]} /><line className="shot-line" x1={G[0]} y1={G[1]} x2={T[0]} y2={T[1]} /></>}
        {F && !willHit && (
          <g className="fall" transform={`translate(${F[0]} ${F[1]})`}><path d="M-5-5 5 5M5-5-5 5" /></g>
        )}
        {gun && target && mid && side && distance(G as Point, T as Point) > 72 && (
          <text className="range-label" x={mid[0] + side[0] * 36 * flip} y={mid[1] + side[1] * 14 * flip + 5}>{m(distance(gun, target))}</text>
        )}
        {gun && G && (
          <g className="mark gun" data-mark="gun" transform={`translate(${G[0]} ${G[1]})`} tabIndex={0} role="button"
            aria-label={`Your position, ${gridRef(map, gun) ?? 'outside the grid'}. Move it with the arrow keys`} onKeyDown={nudge('gun', gun)}>
            <circle className="grab" r="22" />
            <g transform={`rotate(${turn})`}><path d="M0-17 11 11 0 5-11 11Z" /></g>
          </g>
        )}
        {target && T && (
          <g className="mark target" data-mark="target" transform={`translate(${T[0]} ${T[1]})`} tabIndex={0} role="button"
            aria-label={`Target, ${gridRef(map, target) ?? 'outside the grid'}. Move it with the arrow keys`} onKeyDown={nudge('target', target)}>
            <circle className="grab" r="22" />
            <circle className="case" r="11" /><circle className="ring" r="11" /><circle className="dot" r="2.5" />
          </g>
        )}
        {R && round && (round.flying
          ? <g transform={`translate(${R[0]} ${R[1]})`}><circle className="tracer" r="4" /></g>
          : <g transform={`translate(${R[0]} ${R[1]})`}><circle key={`${round.at}`} className={round.hit ? 'burst hit' : 'burst'} r="20" /></g>)}
      </svg>
    )
  }

  return (
    <div className="map" ref={box} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {view && (
        <img key={map.id} className="map-image" src={map.image} alt="" draggable={false} width={map.px} height={map.px}
          style={{ backgroundImage: `url(${map.thumb})`, filter: lift(map.id), transform: `translate(${w / 2 + (map.sw[0] - view.x) * view.s}px, ${h / 2 - (map.ne[1] - view.z) * view.s}px) scale(${((map.ne[0] - map.sw[0]) * view.s) / map.px}, ${((map.ne[1] - map.sw[1]) * view.s) / map.px})` }} />
      )}
      {overlay}
      <button type="button" className="map-name" aria-haspopup="dialog" aria-label={`Map: ${map.name}. Change it`} onPointerDown={(e) => e.stopPropagation()} onClick={onChoose}>{map.name}<ChevronDown aria-hidden="true" /></button>
      <div className="map-tools" onPointerDown={(e) => e.stopPropagation()}>
        {versions.length > 1 && (
          <div className="segment" role="radiogroup" aria-label="Version of the map">
            {versions.map((v) => <label key={v.key} className={v === version ? 'on' : undefined}><input type="radio" name="size" checked={v === version} onChange={() => onVersion?.(v.key!)} />{v.label}</label>)}
          </div>
        )}
        <div className="segment" role="radiogroup" aria-label="A click on the map places">
          {(['gun', 'target'] as const).map((t) => (
            <label key={t} className={tool === t ? 'on' : undefined}>
              <input type="radio" name="tool" checked={tool === t} onChange={() => onTool(t)} />
              {t === 'gun' ? 'Place gun' : 'Place target'}
            </label>
          ))}
        </div>
      </div>
      <div className="map-zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="icon" aria-label="Zoom in" onClick={() => zoomAt(1.8)}><Plus /></button>
        <button type="button" className="icon" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.8)}><Minus /></button>
        <button type="button" className="icon" aria-label="Show the whole map" onClick={() => glide(fit())}><Maximize /></button>
        {gun && target && (
          <button type="button" className="icon" aria-label="Frame the shot" onClick={() => {
            const s = Math.min(w, h) / Math.max(distance(gun, target) * 1.5, 120)
            glide({ s, x: (gun[0] + target[0]) / 2, z: (gun[1] + target[1]) / 2 })
          }}><Crosshair /></button>
        )}
      </div>
    </div>
  )
}
