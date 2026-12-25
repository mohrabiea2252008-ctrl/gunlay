import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import { m, n0 } from './geo'

const PX = 0.22 // per metre
const STEP = 50

interface Props { value: number; needed: number | null; max: number; onChange: (v: number) => void }

/** The range drum of a gunsight. Drag the tape, or use the arrow keys, to set the sight. */
export function Drum({ value, needed, max, onChange }: Props) {
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; v: number } | null>(null)
  const set = (v: number) => onChange(Math.min(Math.max(Math.round(v / 10) * 10, 0), max))

  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, v: value }
    setDragging(true)
  }
  const move = (e: PointerEvent) => { if (start.current) set(start.current.v - (e.clientX - start.current.x) / PX) }
  const up = () => { start.current = null; setDragging(false) }
  const key = (e: KeyboardEvent) => {
    const k: Record<string, number> = { ArrowRight: 10, ArrowUp: 10, ArrowLeft: -10, ArrowDown: -10, PageUp: 100, PageDown: -100 }
    const d = k[e.key]
    if (d === undefined && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    set(e.key === 'Home' ? 0 : e.key === 'End' ? max : value + (d as number))
  }

  const ticks = Math.floor(max / STEP)
  // Past the edge of the drum the pointer becomes an arrow at that edge.
  const off = needed === null ? 0 : (needed - value) * PX
  const beyond = Math.abs(off) > 124
  const major = max > 6000 ? 500 : 200
  return (
    <div className={dragging ? 'drum dragging' : 'drum'} role="slider" tabIndex={0} aria-label="Sight setting"
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={m(value)}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
      <svg className="tape" height="56" width={max * PX + 80} viewBox={`-40 0 ${max * PX + 80} 56`} aria-hidden="true"
        style={{ transform: `translateX(${-value * PX - 40}px)` }}>
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const r = i * STEP
          const big = r % major === 0
          return (
            <g key={r} transform={`translate(${r * PX} 0)`}>
              <line y1="0" y2={big ? 16 : 8} className={big ? 'major' : undefined} />
              {big && <text y="34" textAnchor="middle">{n0(r)}</text>}
            </g>
          )
        })}
        {needed !== null && !beyond && <path className="needed" d="M0 40 6 50H-6Z" transform={`translate(${needed * PX} 0)`} />}
      </svg>
      {beyond && <svg className={off > 0 ? 'beyond right' : 'beyond left'} viewBox="0 0 10 12" width="10" height="12" aria-hidden="true"><path d="M0 0 10 6 0 12Z" /></svg>}
      <span className="index" aria-hidden="true" />
    </div>
  )
}
