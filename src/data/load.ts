import type { BattleMap, HeightField, Vehicle, Weapon } from '../types'
import type { Art } from '../types2'

export interface GameData {
  vehicles: Vehicle[]
  weapons: Record<string, Weapon>
  maps: BattleMap[]
  art: { tanks: Record<string, Art>; air: Record<string, Art>; ships: Record<string, Art> }
  /** Shell pictures by kind. */
  shellArt: Record<string, string>
}

async function json<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`${path} returned ${res.status}`)
  return res.json() as Promise<T>
}

export async function loadGameData(): Promise<GameData> {
  const [vehicles, weapons, maps, heights, art] = await Promise.all([
    json<Vehicle[]>('/data/vehicles.json'),
    json<Weapon[] | Record<string, Weapon>>('/data/weapons.json'),
    json<BattleMap[]>('/data/maps.json'),
    json<Record<string, HeightField>>('/data/heights.json').catch(() => ({}) as Record<string, HeightField>),
    json<GameData['art'] & { shells: Record<string, string> }>('/data/art.json').catch(() => ({ tanks: {}, air: {}, ships: {}, shells: {} })),
  ])
  return {
    vehicles,
    art,
    shellArt: art.shells,
    weapons: Array.isArray(weapons) ? Object.fromEntries(weapons.map((w) => [w.id, w])) : weapons,
    maps: maps.map((m) => (heights[m.id] ? { ...m, height: heights[m.id] } : m)),
  }
}

export type HeightAt = (x: number, z: number) => number

async function inflate(file: ArrayBuffer): Promise<Uint8Array> {
  const stream = new Blob([file]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Metres per step in the terrain files, as in scripts/height/codec.py. */
const HEIGHT_STEP = 0.02

/**
 * Reads a terrain file (format: scripts/height/codec.py) into steps above `min`, rows from the south. The file is
 * unpacked here because hosts serve it as plain bytes.
 */
export async function unpackHeight(file: ArrayBuffer, f: Pick<HeightField, 'file' | 'w' | 'h'>): Promise<Uint16Array> {
  const raw = await inflate(file)
  const n = f.w * f.h
  if (raw.length !== n * 2) throw new Error(`${f.file} has the wrong size`)
  const a = new Uint16Array(n)
  for (let i = 0; i < n; i++) {
    const folded = raw[i]! | (raw[n + i]! << 8)
    const west = i % f.w ? a[i - 1]! : 0
    const south = i >= f.w ? a[i - f.w]! : 0
    const corner = i % f.w && i >= f.w ? a[i - f.w - 1]! : 0
    a[i] = west + south - corner + ((folded >>> 1) ^ -(folded & 1)) // wraps at 65536, as packed
  }
  return a
}

/** Loads a map's terrain and returns a bilinear sampler in world metres. */
export async function loadHeight(f: HeightField): Promise<HeightAt> {
  const res = await fetch(f.file)
  if (!res.ok) throw new Error(`${f.file} returned ${res.status}`)
  const a = await unpackHeight(await res.arrayBuffer(), f)
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, 0), hi)
  return (x, z) => {
    const u = clamp(((x - f.sw[0]) / (f.ne[0] - f.sw[0])) * (f.w - 1), f.w - 1)
    const v = clamp(((z - f.sw[1]) / (f.ne[1] - f.sw[1])) * (f.h - 1), f.h - 1)
    const c = Math.min(Math.floor(u), f.w - 2)
    const r = Math.min(Math.floor(v), f.h - 2)
    const du = u - c
    const dv = v - r
    const s = (rr: number, cc: number) => a[rr * f.w + cc] ?? 0
    const south = s(r, c) * (1 - du) + s(r, c + 1) * du
    const north = s(r + 1, c) * (1 - du) + s(r + 1, c + 1) * du
    return f.min + (south * (1 - dv) + north * dv) * HEIGHT_STEP
  }
}

/** Width of a cell and metres per step in the building files, as in scripts/buildings/build.py. */
const CELL = 2
const STEP = { building: 0.5, rock: 1 }

const standing = new Map<string, Promise<Uint8Array>>()

async function loadStanding(map: BattleMap, kind: keyof typeof STEP): Promise<HeightAt> {
  const path = `/buildings/${map.id}.bin`
  let file = standing.get(path)
  if (!file) {
    file = fetch(path).then(async (res) => {
      if (!res.ok) throw new Error(`${path} returned ${res.status}`)
      return inflate(await res.arrayBuffer())
    })
    standing.set(path, file)
    file.catch(() => standing.delete(path)) // a later visit may try again
  }
  const w = Math.ceil((map.ne[0] - map.sw[0]) / CELL)
  const h = Math.ceil((map.ne[1] - map.sw[1]) / CELL)
  const raw = await file
  if (raw.length !== 2 * w * h) throw new Error(`${path} has the wrong size`)
  const plane = kind === 'building' ? raw.subarray(0, w * h) : raw.subarray(w * h)
  return (x, z) => {
    const c = Math.floor((x - map.sw[0]) / CELL)
    const r = Math.floor((z - map.sw[1]) / CELL)
    return c >= 0 && r >= 0 && c < w && r < h ? plane[r * w + c]! * STEP[kind] : 0
  }
}

/**
 * Metres that a house, ruin, wall, container or other man-made thing rises above the ground at a point, 0 where there is none.
 * Bridges and anything below 2 m count as none. Rejects when the map has no file.
 */
export const loadBuildings = (map: BattleMap): Promise<HeightAt> => loadStanding(map, 'building')

/** The same for rocks, cliffs and mountains that stand on the terrain and are not part of it. */
export const loadRocks = (map: BattleMap): Promise<HeightAt> => loadStanding(map, 'rock')
