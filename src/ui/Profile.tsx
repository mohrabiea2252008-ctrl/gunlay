import { useRef } from 'react'
import type { ShotResult } from '../engine'
import { fixed, n0 } from './geo'
import { useSize } from './useSize'

interface Props {
  shot: ShotResult
  range: number
  dh: number
  targetHeight: number
  ground: ((x: number) => number) | null
  /** Height of the building at a distance along the shot, 0 where there is none. */
  houses: ((x: number) => number) | null
  /** This map has no building data */
  unknown: boolean
  /** Seconds into the flight, or null when nothing is flying. */
  time: number | null
}

const nice = (raw: number) => {
  const p = 10 ** Math.floor(Math.log10(raw))
  return ([1, 2, 5, 10].find((k) => k * p >= raw) as number) * p
}

/** Side view of the flight path over the terrain. */
export function Profile({ shot, range, dh, targetHeight, ground, houses, unknown, time }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [w, h] = useSize(box)

  let chart = null
  if (w && h) {
    const [l, r, t, b] = [44, 16, 16, 24]
    const far = Math.max(range * 1.08, Math.min(shot.impact.x, range * 1.6) * 1.03, 50)
    const pts = shot.trajectory.points.filter((p) => p.x <= far)
    const terrain = Array.from({ length: 121 }, (_, i) => {
      const x = (i / 120) * far
      return [x, ground ? ground(x) : (dh - targetHeight / 2) * (x / range)] as const
    })
    const floor = (x: number) => (ground ? ground(x) : (dh - targetHeight / 2) * (x / range))
    // Every house the line crosses, from its near wall to its far wall.
    const blocks: { a: number; b: number; h: number }[] = []
    if (houses) for (let x = 0; x <= far; x += 1) {
      const top = houses(x)
      if (!(top > 0)) continue
      const last = blocks.at(-1)
      if (last && last.b >= x - 1) { last.b = x; last.h = Math.max(last.h, top) } else blocks.push({ a: x, b: x, h: top })
    }
    const ys = [...blocks.map((q) => floor((q.a + q.b) / 2) + q.h), ...pts.map((p) => p.y).filter((y) => y > dh - 60 || y > -60), ...terrain.map((p) => p[1]), dh + targetHeight]
    let lo = Math.min(...ys)
    let hi = Math.max(...ys)
    const pad = Math.max((hi - lo) * 0.12, 2)
    lo -= pad
    hi += pad
    const X = (x: number) => l + (x / far) * (w - l - r)
    const Y = (y: number) => t + ((hi - y) / (hi - lo)) * (h - t - b)
    const line = (a: readonly (readonly [number, number])[]) => a.map(([x, y], i) => `${i ? 'L' : 'M'}${X(x).toFixed(1)} ${Y(y).toFixed(1)}`).join('')
    const xs = nice(far / Math.max(Math.floor((w - l) / 110), 2))
    const yStep = nice((hi - lo) / 3)
    const live = time === null ? null : pts.findLast((p) => p.t <= time) ?? null
    const flown = live ? pts.filter((p) => p.t <= live.t) : pts
    const over = shot.impact
    chart = (
      <svg width={w} height={h} role="img" aria-label={`Side view of the flight path. Highest point ${fixed(Math.max(...pts.map((p) => p.y)), 1)} metres above the gun`}>
        <g className="axis">
          {Array.from({ length: Math.floor(far / xs) + 1 }, (_, i) => (
            <text key={i} x={X(i * xs)} y={h - 7} textAnchor={i ? 'middle' : 'start'}>{i ? n0(i * xs) : '0 m'}</text>
          ))}
          {Array.from({ length: Math.floor(hi / yStep) - Math.ceil(lo / yStep) + 1 }, (_, i) => (Math.ceil(lo / yStep) + i) * yStep).map((v) => (
            <g key={v}><line x1={l} x2={w - r} y1={Y(v)} y2={Y(v)} /><text x={l - 8} y={Y(v) + 4} textAnchor="end">{fixed(v, yStep < 1 ? 1 : 0)}</text></g>
          ))}
        </g>
        <path className="terrain" d={`${line(terrain)}L${X(far)} ${h - b}L${X(0)} ${h - b}Z`} />
        {blocks.map((q) => { const top = Y(Math.max(floor(q.a), floor(q.b)) + q.h); return <rect key={q.a} className="house" x={X(q.a)} width={Math.max(X(q.b + 1) - X(q.a), 1.5)} y={top} height={Math.max(Y(Math.min(floor(q.a), floor(q.b))) - top, 1)} /> })}
        <path className="path-ghost" d={line(pts.map((p) => [p.x, p.y]))} />
        <path className="path" d={line(flown.map((p) => [p.x, p.y]))} />
        <line className="target-post" x1={X(range)} x2={X(range)} y1={Y(dh - targetHeight / 2)} y2={Y(dh + targetHeight / 2)} />
        {live ? <circle className="tracer" cx={X(live.x)} cy={Y(live.y)} r="4" />
          : over.x <= far && <path className={shot.outcome === 'hit' ? 'strike hit' : 'strike'} d="M-4-4 4 4M4-4-4 4" transform={`translate(${X(over.x)} ${Math.min(Y(over.y), h - b)})`} />}
      </svg>
    )
  }
  return (
    <section className="profile" aria-labelledby="profile-title">
      <h2 id="profile-title">Side view of your shot <span>{unknown ? 'In metres from your gun. Buildings aren’t counted here' : 'In metres from your gun, height stretched'}</span></h2>
      <div className="profile-plot" ref={box}>{chart}</div>
    </section>
  )
}
