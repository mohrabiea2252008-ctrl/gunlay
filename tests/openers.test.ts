import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { unpackHeight } from '../src/data/load'
import { fire, solve } from '../src/engine'
import type { BattleMap, Shell } from '../src/types'

type Point = [number, number]

/** The shot each map opens with has to be one that lands. Run with WRITE=1 to look for the shots again after the maps change. */
const read = (f: string) => JSON.parse(readFileSync(f, 'utf8'))
const file = 'src/data/openers.json'
const maps: BattleMap[] = read('public/data/maps.json')
const heights = read('public/data/heights.json')
const spots: { map: string; at: Point; looks?: Point }[] = read('public/data/spots.json')
const shell: Shell = Object.values(read('public/data/weapons.json') as Record<string, { id: string; shells: Shell[] }>).find((w) => w.id === '88mm_kwk36_user_cannon')!.shells[0]!

async function ground(m: BattleMap) {
  const H = heights[m.id]
  const raw = readFileSync(`public${H.file}`)
  const a = await unpackHeight(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, H)
  const bin = `public/buildings/${m.id}.bin`
  const solid = existsSync(bin) ? inflateSync(readFileSync(bin)) : null
  const [w, h] = [Math.ceil((m.ne[0] - m.sw[0]) / 2), Math.ceil((m.ne[1] - m.sw[1]) / 2)]
  const cell = (x: number, z: number) => { const [c, r] = [Math.floor((x - m.sw[0]) / 2), Math.floor((z - m.sw[1]) / 2)]; return solid && c >= 0 && r >= 0 && c < w && r < h ? r * w + c : -1 }
  const house = (x: number, z: number) => { const i = cell(x, z); return i < 0 ? 0 : solid![i]! / 2 }
  const near = (v: number, lo: number, hi: number, n: number) => Math.min(Math.max(Math.round((v - lo) / (hi - lo) * (n - 1)), 0), n - 1)
  const land = (x: number, z: number) => { const i = cell(x, z); return H.min + a[near(z, H.sw[1], H.ne[1], H.h) * H.w + near(x, H.sw[0], H.ne[0], H.w)]! * 0.02 + (i < 0 ? 0 : solid![w * h + i]!) }
  return { house, land }
}

type Ground = Awaited<ReturnType<typeof ground>>
/** How far the round clears everything on its way, or null when it does not arrive. */
function clears({ house, land }: Ground, from: Point, to: Point): number | null {
  const range = Math.hypot(to[0] - from[0], to[1] - from[1])
  if (house(...from) || house(...to)) return null
  const [ux, uz] = [(to[0] - from[0]) / range, (to[1] - from[1]) / range]
  const base = land(...from) + 2
  const dh = land(...to) + 1.2 - base
  const s = solve(shell, { range, dh, pitch: [-8, 16] })
  if (s.status !== 'ok' || !s.low) return null
  const over = (x: number) => land(from[0] + ux * x, from[1] + uz * x) + house(from[0] + ux * x, from[1] + uz * x) - base
  const r = fire(shell, { gunElevationDeg: s.low.elevationDeg, range, dh, targetHeight: 2.4, terrain: over })
  if (r.outcome !== 'hit') return null
  return Math.min(...r.trajectory.points.filter((q) => q.x > 15 && q.x < range - 15).map((q) => q.y - over(q.x)), 9)
}

it.runIf(process.env.WRITE)('finds a shot for every map', async () => {
  const out: Record<string, [Point, Point]> = {}
  for (const m of maps) {
    if (!heights[m.id]) continue
    const g = await ground(m)
    const whole = (q: Point) => q.map(Math.round) as Point
    const here = spots.filter((s) => s.map === m.id).map((s) => ({ at: whole(s.at), looks: s.looks && whole(s.looks) }))
    let best = 0
    for (const s of here) for (const to of [...(s.looks ? [s.looks] : []), ...here.map((o) => o.at)]) {
      const d = Math.hypot(to[0] - s.at[0], to[1] - s.at[1])
      if (d < 250 || d > 1600) continue
      const gap = clears(g, s.at, to)
      if (gap === null || gap < 0.6) continue
      const score = 2 - Math.abs(d - 800) / 800 + gap / 9
      if (score > best) { best = score; out[m.id] = [s.at, to] }
    }
  }
  // Maps where no known position has a clear line: try places spread over the middle of the map.
  for (const [cells, nearest, spare] of [[12, 200, 0.6], [24, 80, 0.2]] as const) for (const m of maps) {
    if (out[m.id] || !heights[m.id]) continue
    const g = await ground(m)
    const [w, h] = [m.ne[0] - m.sw[0], m.ne[1] - m.sw[1]]
    const pts: Point[] = []
    for (let i = cells / 4; i <= cells * 0.75; i++) for (let j = cells / 4; j <= cells * 0.75; j++) pts.push([Math.round(m.sw[0] + w * i / cells), Math.round(m.sw[1] + h * j / cells)])
    let best = 0
    for (const a of pts) for (const b of pts) {
      const d = Math.hypot(a[0] - b[0], a[1] - b[1])
      if (d < nearest || d > 1600) continue
      const gap = clears(g, a, b)
      if (gap === null || gap < spare) continue
      const score = 2 - Math.abs(d - 800) / 800 + gap / 9
      if (score > best) { best = score; out[m.id] = [a, b] }
    }
  }
  for (const id in out) if (clears(await ground(maps.find((m) => m.id === id)!), ...out[id]!) === null) delete out[id]
  writeFileSync(file, `{\n${Object.entries(out).map(([k, v]) => `  "${k}": ${JSON.stringify(v)}`).join(',\n')}\n}\n`)
}, 60000)

it('opens every map with a shot that lands', async () => {
  const open: Record<string, [Point, Point]> = read(file)
  expect(open.avg_poland).toBeDefined()
  for (const [id, [from, to]] of Object.entries(open)) expect(clears(await ground(maps.find((m) => m.id === id)!), from, to), id).not.toBeNull()
}, 30000)
