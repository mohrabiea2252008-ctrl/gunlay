/** Turns pixels into characters. Pure: the browser parts (font, canvas) live in stage.ts. */

export const GLYPHS = ` .'\`,:;-_~=+*^"|/\\ox%&#@`
/** Each cell is compared on SX by SY samples, so a character is chosen for its shape as well as its brightness. */
export const SX = 3
export const SY = 5
const N = SX * SY

export interface GlyphTable { /** GLYPHS.length rows of N ink values, 0 to 1 */ ink: Float32Array; mean: Float32Array }
export interface Grid {
  cols: number; rows: number
  /** Index into GLYPHS, 0 is empty */
  glyph: Uint8Array
  /** Brightness step, 0 dark to 3 bright */
  tone: Uint8Array
  /** 1 where the picture covers the cell and must hide what is behind it */
  solid: Uint8Array
}
export interface ConvertOptions {
  /** Stretch the picture's own dark and light ends to the full range. For photos and pictures, not for drawings made for this. */
  normalise?: boolean
  /** Local contrast, 0 to about 1.5 */
  detail?: number
  /** Dark characters on a light page */
  invert?: boolean
}

/** Scales raw ink so that the densest character counts as full brightness. */
export function makeTable(raw: Float32Array): GlyphTable {
  const count = raw.length / N
  const mean = new Float32Array(count)
  for (let g = 0; g < count; g++) {
    let s = 0
    for (let i = 0; i < N; i++) s += raw[g * N + i]!
    mean[g] = s / N
  }
  const top = Math.max(...mean) || 1
  return { ink: raw.map((v) => v / top), mean: mean.map((v) => v / top) }
}

/** `px` is RGBA, cols * SX wide and rows * SY high. */
export function toGrid(px: Uint8ClampedArray | Uint8Array, cols: number, rows: number, table: GlyphTable, opt: ConvertOptions = {}): Grid {
  const w = cols * SX, h = rows * SY, n = w * h
  const lum = new Float32Array(n), al = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    al[i] = px[i * 4 + 3]! / 255
    lum[i] = (0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!) / 255
  }
  if (opt.normalise) stretch(lum, al)
  const flat = blur(lum, al, w, h)
  const detail = opt.detail ?? 0.9
  for (let i = 0; i < n; i++) {
    let v = lum[i]! + detail * (lum[i]! - flat[i]!)
    v = v < 0 ? 0 : v > 1 ? 1 : v
    if (opt.invert) v = 1 - v
    // A floor keeps dark parts of a vehicle visible against the page.
    lum[i] = (0.13 + 0.87 * v) * al[i]!
  }
  const grid: Grid = { cols, rows, glyph: new Uint8Array(cols * rows), tone: new Uint8Array(cols * rows), solid: new Uint8Array(cols * rows) }
  const cell = new Float32Array(N)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      let m = 0, cover = 0
      for (let y = 0; y < SY; y++)
        for (let x = 0; x < SX; x++) {
          const i = (r * SY + y) * w + c * SX + x
          m += cell[y * SX + x] = lum[i]!
          cover += al[i]!
        }
      m /= N
      cover /= N
      const at = r * cols + c
      if (cover < 0.08) continue
      grid.solid[at] = cover > 0.45 ? 1 : 0
      grid.glyph[at] = bestGlyph(cell, m, table)
      const bright = m / cover
      grid.tone[at] = bright < 0.32 ? 0 : bright < 0.54 ? 1 : bright < 0.8 ? 2 : 3
    }
  return grid
}

/** Closest character by brightness first, then by where the ink sits. */
export function bestGlyph(cell: Float32Array, mean: number, table: GlyphTable): number {
  let best = 0, score = Infinity
  for (let g = 0; g < table.mean.length; g++) {
    const gm = table.mean[g]!, dm = mean - gm
    let d = 2.6 * dm * dm
    if (d >= score) continue
    let s = 0
    for (let i = 0; i < N; i++) {
      const e = cell[i]! - mean - (table.ink[g * N + i]! - gm) * 0.62
      s += e * e
    }
    d += s / N
    if (d < score) { score = d; best = g }
  }
  return best
}

function stretch(lum: Float32Array, al: Float32Array) {
  const bins = new Uint32Array(256)
  let total = 0
  for (let i = 0; i < lum.length; i++) if (al[i]! > 0.5) { bins[Math.min(255, Math.floor(lum[i]! * 255))]!++; total++ }
  if (!total) return
  const find = (q: number) => { let s = 0; for (let b = 0; b < 256; b++) { s += bins[b]!; if (s >= q * total) return b / 255 } return 1 }
  const lo = find(0.04), hi = find(0.97), span = Math.max(hi - lo, 0.05)
  const mid = Math.min(0.9, Math.max(0.1, (find(0.5) - lo) / span)), gamma = Math.log(0.46) / Math.log(mid)
  for (let i = 0; i < lum.length; i++) lum[i] = Math.min(1, Math.max(0, (lum[i]! - lo) / span)) ** gamma
}

/** Mean of the covered neighbours, about two cells wide. */
function blur(lum: Float32Array, al: Float32Array, w: number, h: number): Float32Array {
  const rx = SX, ry = SY
  const pass = (a: Float32Array, len: number, lines: number, step: number, line: number, r: number) => {
    const out = new Float32Array(a.length)
    for (let l = 0; l < lines; l++) {
      let s = 0
      const o = l * line
      for (let i = -r; i < len; i++) {
        if (i + r < len) s += a[o + (i + r) * step]!
        if (i - r - 1 >= 0) s -= a[o + (i - r - 1) * step]!
        if (i >= 0) out[o + i * step] = s
      }
    }
    return out
  }
  const both = (a: Float32Array) => pass(pass(a, w, h, 1, w, rx), h, w, w, 1, ry)
  const top = both(lum.map((v, i) => v * al[i]!)), under = both(al)
  return top.map((v, i) => v / Math.max(under[i]!, 1e-4))
}

export interface Shape { /** Fractions of the picture: left, top, right, bottom of everything that is drawn */ box: [number, number, number, number]; /** Left and right end of the hull, found from the lower third */ hull: [number, number]; /** Tip of the barrel */ muzzle: [number, number] }
/** Reads the outline of a side view that faces right. Works on any transparent picture, so every vehicle can take part. */
export function readShape(px: Uint8ClampedArray | Uint8Array, w: number, h: number): Shape {
  const on = (x: number, y: number) => px[(y * w + x) * 4 + 3]! > 100
  let l = w, r = -1, t = h, b = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (on(x, y)) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y) }
  if (r < 0) return { box: [0, 0, 1, 1], hull: [0.1, 0.8], muzzle: [0.95, 0.4] }
  const from = Math.round(b - (b - t) * 0.33)
  let hl = w, hr = -1
  for (let y = from; y <= b; y++) for (let x = l; x <= r; x++) if (on(x, y)) { hl = Math.min(hl, x); hr = Math.max(hr, x) }
  let sum = 0, n = 0
  for (let y = t; y <= b; y++) for (let x = Math.max(l, r - 2); x <= r; x++) if (on(x, y)) { sum += y; n++ }
  return { box: [l / w, t / h, (r + 1) / w, (b + 1) / h], hull: [hl / w, (hr + 1) / w], muzzle: [(r + 1) / w, (sum / n + 0.5) / h] }
}
