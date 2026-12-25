import { Maximize, Minus, Plus } from 'lucide-react'
import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import type { Point } from './geo'
import { useSize } from './useSize'

interface Area { image: string; thumb?: string; sw: readonly number[]; ne: readonly number[]; filter?: string | undefined }
interface View { x: number; z: number; s: number }

/** A map to look at: drag to move, wheel or buttons to zoom. Marks are drawn by the caller at screen positions. */
export function Chart({ area, focus, children }: { area: Area; focus?: { at: Point; r: number } | null | undefined; children: (at: (p: readonly number[]) => Point, scale: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, h] = useSize(box)
  const spanX = area.ne[0]! - area.sw[0]!
  const spanZ = area.ne[1]! - area.sw[1]!
  const least = Math.min(w / spanX, h / spanZ) || 0
  const whole: View = { x: (area.sw[0]! + area.ne[0]!) / 2, z: (area.sw[1]! + area.ne[1]!) / 2, s: least }
  const [view, setView] = useState<View | null>(null)
  const drag = useRef<{ id: number; x: number; y: number; v: View } | null>(null)
  const bound = (v: View): View => {
    const s = Math.min(Math.max(v.s, least), least * 24)
    const keep = (c: number, lo: number, hi: number, half: number) => (hi - lo <= half * 2 ? (lo + hi) / 2 : Math.min(Math.max(c, lo + half), hi - half))
    return { s, x: keep(v.x, area.sw[0]!, area.ne[0]!, w / 2 / s), z: keep(v.z, area.sw[1]!, area.ne[1]!, h / 2 / s) }
  }
  useEffect(() => { setView(null) }, [area.image])
  useEffect(() => { if (focus && least) setView(bound({ x: focus.at[0], z: focus.at[1], s: Math.max(Math.min(w, h) / (focus.r * 2), least) })) }, [focus, least > 0]) // eslint-disable-line
  const v = view ? bound(view) : whole
  const zoom = (k: number, px = w / 2, py = h / 2) => setView((was) => {
    const o = was ? bound(was) : whole
    const s = Math.min(Math.max(o.s * k, least), least * 24)
    return bound({ s, x: o.x + (px - w / 2) * (1 / o.s - 1 / s), z: o.z - (py - h / 2) * (1 / o.s - 1 / s) })
  })
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  useEffect(() => {
    const el = box.current
    if (!el) return
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomRef.current(Math.exp(-e.deltaY * 0.0016), e.clientX - r.x, e.clientY - r.y) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  const at = (p: readonly number[]): Point => [w / 2 + (p[0]! - v.x) * v.s, h / 2 - (p[1]! - v.z) * v.s]
  const [left, top] = at([area.sw[0]!, area.ne[1]!])
  const down = (e: PointerEvent) => { if ((e.target as Element).closest('button, [role=button]')) return; box.current!.setPointerCapture(e.pointerId); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, v } }
  const move = (e: PointerEvent) => { const d = drag.current; if (d && d.id === e.pointerId) setView(bound({ s: d.v.s, x: d.v.x - (e.clientX - d.x) / d.v.s, z: d.v.z + (e.clientY - d.y) / d.v.s })) }
  return (
    <div className="map chart" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}>
      {w > 0 && <img key={area.image} className="chart-image" src={area.image} alt="" draggable={false} style={{ transform: `translate(${left}px, ${top}px)`, width: spanX * v.s, height: spanZ * v.s, filter: area.filter }} />}
      {w > 0 && <svg className="overlay" width={w} height={h}>{children(at, v.s)}</svg>}
      <div className="map-zoom">
        <button type="button" className="icon" aria-label="Zoom in" onClick={() => zoom(1.8)}><Plus /></button>
        <button type="button" className="icon" aria-label="Zoom out" onClick={() => zoom(1 / 1.8)}><Minus /></button>
        <button type="button" className="icon" aria-label="Show the whole map" onClick={() => setView(null)}><Maximize /></button>
      </div>
    </div>
  )
}
