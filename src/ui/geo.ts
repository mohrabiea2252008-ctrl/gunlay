import type { BattleMap } from '../types'

export type Point = [number, number]

export const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** Clockwise from north, 0 to 360. */
export const bearing = (a: Point, b: Point) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360

const WINDS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']
export const wind = (deg: number) => WINDS[Math.round(deg / 22.5) % 16] as string

/** A to Z, then AA, AB and so on. Infantry maps have about 80 rows. */
export const letter = (i: number): string => (i < 26 ? '' : letter(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))

/** Grid square such as D4: letters run down from the north edge, numbers run across. */
export function gridRef(map: BattleMap, [x, z]: Point): string | null {
  const { zero, step, size } = map.grid
  const col = Math.floor((x - zero[0]) / step[0])
  const row = Math.floor((zero[1] - z) / step[1])
  const cols = Math.ceil(size[0] / step[0] - 0.05)
  const rows = Math.ceil(size[1] / step[1] - 0.05)
  return col < 0 || row < 0 || col >= cols || row >= rows ? null : `${letter(row)}${col + 1}`
}

/** The squares the game shows in a battle: about seven across, to the next 25 m down, from the top left corner of the battle area. */
export function battleGrid({ sw, ne }: { sw: readonly number[]; ne: readonly number[] }): BattleMap['grid'] {
  const w = ne[0]! - sw[0]!, h = ne[1]! - sw[1]!, step = Math.max(Math.floor(Math.max(w, h) / 175 + 1e-6) * 25, 25)
  return { zero: [sw[0]!, ne[1]!], step: [step, step], size: [w, h] }
}

export const clampToMap = (map: BattleMap, [x, z]: Point): Point => [
  Math.min(Math.max(x, map.sw[0]), map.ne[0]),
  Math.min(Math.max(z, map.sw[1]), map.ne[1]),
]

const int = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0, useGrouping: 'min2' })
export const m = (v: number) => `${int.format(Math.round(v))} m`
export const n0 = (v: number) => int.format(Math.round(v))
/** Real minus sign, and no "-0.00". */
export const fixed = (v: number, d: number) => {
  const s = Math.abs(v).toFixed(d)
  return v < 0 && Number(s) !== 0 ? `\u2212${s}` : s
}
export const signed = (v: number, d: number) => (v > 0 && Number(v.toFixed(d)) !== 0 ? `+${v.toFixed(d)}` : fixed(v, d))

/** Six game textures are too dark to read on a screen beside the game. Lifts them towards the average map. */
const LIFT: Record<string, number> = {
  avg_sweden: 2, avg_nuclear_incident: 1.55, avg_alaska_town: 1.45, avg_lazzaro_italy_new_city: 1.45, avg_vietnam_hills: 1.45, avg_soviet_suburban: 1.4,
}
export const lift = (id: string) => (LIFT[id] ? `brightness(${LIFT[id]})` : undefined)
