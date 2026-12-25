/**
 * The change between two vehicles. The old picture breaks into characters, the characters travel to where
 * the new vehicle needs them, and the new picture resolves out of them. Every character carries the colour
 * of the piece of picture it stands for, so both vehicles stay readable on the way.
 */

const CW = 6.5
const CH = 10
/** Colours per picture. Each gets its own row in a prepared sheet of characters, which keeps drawing cheap. */
const TONES = 12
const GLYPHS = '01#%+=:/'
/** Characters by how much of the paint should show through: solid, middle, open. */
const DENSE = [2, 3, 2, 3]
const MID = [0, 1, 0, 1]
const OPEN = [4, 5, 6, 7]

const LEAVE = 150
const TRAVEL = 330
const SETTLE = 130
/** The change runs through the vehicle from front to back. */
const WAVE = 190
/** Room around the picture for characters on the move. Matches the canvas in the style sheet. */
export const PAD = 80
export const MORPH_MS = LEAVE + TRAVEL + SETTLE + WAVE

interface Cell { x: number; y: number; tone: number; glyph: number }
export interface Picture { img: HTMLImageElement; cells: Cell[]; sheet: HTMLCanvasElement; w: number; h: number }
interface Mote { ax: number; ay: number; bx: number; by: number; delay: number; from: Cell | null; to: Cell; bend: number; seed: number }

const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }
const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (u: number) => u * u * u * (u * (u * 6 - 15) + 10)

/** Reads a picture as coloured characters at the size it is drawn. */
export function readPicture(img: HTMLImageElement, w: number, h: number, dpr: number): Picture {
  const cols = Math.max(Math.round(w / CW), 1)
  const rows = Math.max(Math.round(h / CH), 1)
  const c = document.createElement('canvas')
  c.width = cols
  c.height = rows
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, cols, rows)
  const px = g.getImageData(0, 0, cols, rows).data
  const found: { i: number; l: number }[] = []
  for (let i = 0; i < cols * rows; i++) {
    if (px[i * 4 + 3]! < 90) continue
    found.push({ i, l: 0.3 * px[i * 4]! + 0.59 * px[i * 4 + 1]! + 0.11 * px[i * 4 + 2]! })
  }
  // Equal shares of the picture per tone, each drawn in its own average colour.
  const order = [...found].sort((a, b) => a.l - b.l)
  const tone = new Map<number, number>()
  const sums = Array.from({ length: TONES }, () => [0, 0, 0, 0])
  order.forEach(({ i }, n) => {
    const t = Math.min(Math.floor((n / order.length) * TONES), TONES - 1)
    tone.set(i, t)
    const s = sums[t]!
    s[0]! += px[i * 4]!; s[1]! += px[i * 4 + 1]!; s[2]! += px[i * 4 + 2]!; s[3]! += 1
  })
  const sheet = document.createElement('canvas')
  sheet.width = Math.ceil(GLYPHS.length * CW * dpr) + GLYPHS.length
  sheet.height = Math.ceil(TONES * CH * dpr)
  const s = sheet.getContext('2d')!
  s.scale(dpr, dpr)
  s.font = `700 ${CH + 1}px "B612 Mono", ui-monospace, monospace`
  s.textAlign = 'center'
  s.textBaseline = 'middle'
  sums.forEach((v, t) => {
    const k = v[3] || 1
    s.fillStyle = `rgb(${v[0]! / k} ${v[1]! / k} ${v[2]! / k})`
    for (let q = 0; q < GLYPHS.length; q++) s.fillText(GLYPHS[q]!, (q + 0.5) * CW, (t + 0.55) * CH)
  })
  const cells = found
    .map(({ i }) => {
      const t = tone.get(i)!
      const set = t < TONES * 0.45 ? DENSE : t < TONES * 0.8 ? MID : OPEN
      return { x: ((i % cols) / cols) * w, y: (Math.floor(i / cols) / rows) * h, tone: t, glyph: set[Math.floor(hash(i) * 4)]! }
    })
    // Column by column from the front, so characters travel short, ordered ways.
    .sort((a, b) => b.x - a.x || a.y - b.y)
  return { img, cells, sheet, w, h }
}

export interface Morph { stop: () => void; done: Promise<boolean> }

/** Runs the change on `canvas`. `from` is null on the first visit, when the vehicle forms out of nothing. */
export function morph(canvas: HTMLCanvasElement, from: Picture | null, to: Picture, dpr: number, shift: [number, number] = [0, 0]): Morph {
  const { w, h } = to
  const pad = PAD
  // The old picture may be another size and stand elsewhere. Everything is drawn in the new picture's place.
  const [ox, oy] = shift
  canvas.width = Math.round((w + pad * 2) * dpr)
  canvas.height = Math.round((h + pad * 2) * dpr)
  const g = canvas.getContext('2d')!
  const count = Math.max(from?.cells.length ?? 0, to.cells.length)
  const motes: Mote[] = Array.from({ length: count }, (_, n) => {
    const b = to.cells[Math.floor((n / count) * to.cells.length)]!
    const a = from?.cells[Math.floor((n / count) * from.cells.length)] ?? null
    const r = hash(n + 1)
    return {
      ax: a ? a.x + ox : b.x + (r - 0.5) * 60, ay: a ? a.y + oy : b.y - 20 - hash(n + 9) * 60, bx: b.x, by: b.y,
      delay: (1 - (a ?? b).x / w) * (WAVE - 40) + r * 40, from: a, to: b, bend: (hash(n + 5) - 0.5) * 34, seed: n,
    }
  })
  let raf = 0
  let finish: (whole: boolean) => void = () => {}
  const done = new Promise<boolean>((ok) => { finish = ok })
  const t0 = performance.now()

  const tile = (p: Picture, c: Cell, alpha: number, dx = 0, dy = 0) => {
    const [kx, ky] = [p.img.naturalWidth / p.w, p.img.naturalHeight / p.h]
    g.globalAlpha = alpha
    // Half a pixel over on each side, so neighbouring pieces show no seams.
    g.drawImage(p.img, c.x * kx, c.y * ky, (CW + 0.6) * kx, (CH + 0.6) * ky, c.x + dx, c.y + dy, CW + 0.6, CH + 0.6)
  }
  const letter = (p: Picture, glyph: number, tone: number, x: number, y: number, alpha: number) => {
    g.globalAlpha = alpha
    g.drawImage(p.sheet, glyph * CW * dpr, tone * CH * dpr, CW * dpr, CH * dpr, x, y, CW, CH)
  }

  const frame = (now: number) => {
    const t = now - t0
    g.setTransform(dpr, 0, 0, dpr, pad * dpr, pad * dpr)
    g.clearRect(-pad, -pad, w + pad * 2, h + pad * 2)
    for (const m of motes) {
      const u = t - m.delay
      if (from && m.from && u < LEAVE) {
        const k = clamp(u / LEAVE)
        if (k < 1) tile(from, m.from, 1 - k, ox, oy)
        if (k > 0.05) letter(from, m.from.glyph, m.from.tone, m.ax, m.ay, k)
        continue
      }
      const v = clamp((u - (from ? LEAVE : 0)) / TRAVEL)
      if (!from && u < 0) continue
      const e = smooth(v)
      if (v < 1) {
        const arc = Math.sin(e * Math.PI)
        const x = m.ax + (m.bx - m.ax) * e
        const y = m.ay + (m.by - m.ay) * e + arc * m.bend
        // On the way every character counts in ones and noughts, a new one about every 45 ms.
        const bit = hash(m.seed + Math.floor(u / 45)) > 0.5 ? 1 : 0
        const early = from && v < 0.5
        letter(early ? from : to, bit, early ? m.from!.tone : m.to.tone, x, y, from ? 1 : Math.min(v * 2.5, 1))
        continue
      }
      const s = clamp((u - (from ? LEAVE : 0) - TRAVEL) / SETTLE)
      if (s < 1) letter(to, m.to.glyph, m.to.tone, m.bx, m.by, 1 - s)
      if (s > 0) tile(to, m.to, s)
    }
    g.globalAlpha = 1
    if (t < MORPH_MS + 20) raf = requestAnimationFrame(frame)
    else { raf = 0; finish(true) }
  }
  frame(t0)
  raf = requestAnimationFrame(frame)
  return { done, stop: () => { if (raf) cancelAnimationFrame(raf); raf = 0; finish(false) } }
}
