import type { Art, Pose } from './art'
import { GLYPHS, SX, SY, makeTable, toGrid, type GlyphTable, type Grid } from './convert'
import { RAD, clamp, hash, type Pt } from './math'

/** Scenes are composed on a page 100 wide and 42 high, x right and y down. The visible area may reach past it. */
export const PAGE_W = 100
export const PAGE_H = 42

export type Team = 'me' | 'foe' | 'world'
export type Ink = Team | 'accent' | 'smoke'
const FIRST: Record<Ink, number> = { me: 0, foe: 4, world: 8, smoke: 12, accent: 16 }
const INKS = 20
const FONT = '"B612 Mono", ui-monospace, monospace'
const G = (c: string) => Math.max(0, GLYPHS.indexOf(c))
const SMOKE = [' ', '.', ':', '-', '=', '+', '*', 'o', '%', '#'].map(G)
const TICKS = ['-', '\\', '|', '/'].map(G)
/** Character that lies along a direction on screen. */
const along = (dx: number, dy: number) => TICKS[((Math.round((Math.atan2(dy, dx) / Math.PI) * 4) % 4) + 4) % 4]!

/** What stands on one cell of ground, see `stampOf`. 0 is bare. */
export type Ground = (u: number, v: number, du: number, dv: number, col: number, row: number) => number
/** A character and its tone, packed for `Ground`. */
export const stampOf = (c: string, tone: number) => (G(c) << 2) | tone
const ZOOM = Math.log(1.12), TILE_C = 32, TILE_R = 16

export interface Actor {
  art: Art
  /** Page position of the drawing's origin */
  x: number; y: number
  /** Page units per metre */
  m: number
  team: Team
  /** Mirrored, facing left */
  flip?: boolean
  pose?: Pose
  /** Small tilt of the whole picture, degrees, nose up positive */
  pitch?: number
  /** 0 invisible to 1, for something out of sight */
  fade?: number
}
interface Sprite { canvas: HTMLCanvasElement; ox: number; oy: number }

export class Stage {
  /** Visible area in page units */
  x0 = 0; y0 = 0; x1 = PAGE_W; y1 = PAGE_H
  cols = 0; rows = 0
  private s = 1; private ox = 0; private oy = 0
  private cw = 1; private ch = 1; private dpr = 1; private fontPx = 10
  private table!: GlyphTable
  private atlas!: HTMLCanvasElement
  /** The same characters on the page colour, so dense smoke and hits replace what is under them. */
  private solidAtlas!: HTMLCanvasElement
  private rgb: [number, number, number][] = []
  private bg = '#161714'
  private invert = false
  private sprites = new Map<string, Sprite>()
  private layers = new Map<string, HTMLCanvasElement>()
  private tiles = new Map<string, HTMLCanvasElement | null>()
  private smokeField = new Float32Array(0)
  private smokeBox: [number, number, number, number] | null = null
  private veils: CanvasPattern[] = []
  private g: CanvasRenderingContext2D
  private scratch = document.createElement('canvas')
  private sg = this.scratch.getContext('2d', { willReadFrequently: true })!

  constructor(readonly canvas: HTMLCanvasElement) { this.g = canvas.getContext('2d', { alpha: false })! }

  /** Call when the box, the pixel ratio or the colours change. */
  resize(w: number, h: number, dpr: number) {
    this.dpr = dpr
    this.canvas.width = Math.max(1, Math.round(w * dpr)); this.canvas.height = Math.max(1, Math.round(h * dpr))
    this.colours()
    const g = this.sg
    g.font = `100px ${FONT}`
    const adv = g.measureText('0').width / 100
    this.cw = Math.max(2, Math.round(clamp(w / 236, 3.7, 7) * dpr))
    this.fontPx = this.cw / adv
    this.ch = Math.round(this.fontPx * 1.04)
    this.cols = Math.ceil(this.canvas.width / this.cw); this.rows = Math.ceil(this.canvas.height / this.ch)
    this.s = Math.min(this.canvas.width / PAGE_W, this.canvas.height / PAGE_H)
    this.ox = (this.canvas.width - PAGE_W * this.s) / 2; this.oy = (this.canvas.height - PAGE_H * this.s) / 2
    this.x0 = -this.ox / this.s; this.x1 = PAGE_W - this.x0; this.y0 = -this.oy / this.s; this.y1 = PAGE_H - this.y0
    this.smokeField = new Float32Array(this.cols * this.rows); this.smokeBox = null
    this.sprites.clear(); this.layers.clear(); this.tiles.clear()
    this.buildAtlas()
    this.buildVeils()
  }

  private colours() {
    const css = getComputedStyle(this.canvas), probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
    const read = (name: string, fallback: string): [number, number, number] => {
      probe.fillStyle = fallback; probe.fillStyle = css.getPropertyValue(name).trim() || fallback
      probe.clearRect(0, 0, 1, 1); probe.fillRect(0, 0, 1, 1)
      const d = probe.getImageData(0, 0, 1, 1).data
      return [d[0]!, d[1]!, d[2]!]
    }
    const bg = read('--ascii-bg', '#161714')
    this.bg = `rgb(${bg.join()})`
    this.invert = (bg[0] * 0.3 + bg[1] * 0.59 + bg[2] * 0.11) > 128
    this.rgb = []
    const add = (c: [number, number, number], steps: number[]) => { for (const u of steps) this.rgb.push([0, 1, 2].map((i) => Math.round(bg[i]! + (c[i]! - bg[i]!) * u)) as [number, number, number]) }
    add(read('--ascii-me', '#eeece2'), [0.34, 0.54, 0.78, 1])
    add(read('--ascii-foe', '#9fb0ac'), [0.36, 0.56, 0.8, 1])
    add(read('--ascii-world', '#87897d'), [0.42, 0.56, 0.7, 0.84])
    add(read('--ascii-smoke', '#b9b9ad'), [0.4, 0.58, 0.78, 1])
    add(read('--ascii-accent', '#f0874a'), [0.55, 0.75, 1, 1])
  }

  private buildAtlas() {
    const { cw, ch } = this, n = GLYPHS.length
    this.atlas = document.createElement('canvas'); this.atlas.width = cw * n; this.atlas.height = ch * INKS
    const a = this.atlas.getContext('2d')!
    a.font = `${this.fontPx}px ${FONT}`; a.textBaseline = 'alphabetic'
    for (let c = 0; c < INKS; c++) { a.fillStyle = `rgb(${this.rgb[c]!.join()})`; for (let i = 1; i < n; i++) this.stamp(a, i, i * cw, c * ch) }
    this.solidAtlas = document.createElement('canvas'); this.solidAtlas.width = this.atlas.width; this.solidAtlas.height = this.atlas.height
    const o = this.solidAtlas.getContext('2d')!; o.fillStyle = this.bg; o.fillRect(0, 0, cw * n, ch * INKS); o.drawImage(this.atlas, 0, 0)
    // Measure where the ink of each character sits, from the font itself.
    const k = 8, W = SX * k, H = SY * k, c = this.scratch, g = this.sg
    c.width = W * n; c.height = H
    g.setTransform(W / cw, 0, 0, H / ch, 0, 0); g.font = a.font; g.fillStyle = '#fff'
    for (let i = 1; i < n; i++) this.stamp(g, i, i * cw, 0)
    g.setTransform(1, 0, 0, 1, 0, 0)
    const d = g.getImageData(0, 0, W * n, H).data, raw = new Float32Array(n * SX * SY)
    for (let y = 0; y < H; y++) for (let x = 0; x < W * n; x++) raw[Math.floor(x / W) * SX * SY + Math.floor(y / k) * SX + Math.floor((x % W) / k)]! += d[(y * W * n + x) * 4 + 3]! / 255 / k / k
    this.table = makeTable(raw)
  }
  private stamp(g: CanvasRenderingContext2D, i: number, x: number, y: number) {
    g.save(); g.beginPath(); g.rect(x, y, this.cw, this.ch); g.clip(); g.fillText(GLYPHS[i]!, x, y + this.ch * 0.79); g.restore()
  }

  /** Transitions: cells of the page drop out in a fixed random order. */
  private buildVeils() {
    const N = 40
    this.veils = Array.from({ length: 12 }, (_, l) => {
      const c = document.createElement('canvas'); c.width = N * this.cw; c.height = N * this.ch
      const g = c.getContext('2d')!; g.fillStyle = this.bg
      for (let i = 0; i < N * N; i++) if (hash(i + 77) < (l + 1) / 12) g.fillRect((i % N) * this.cw, Math.floor(i / N) * this.ch, this.cw, this.ch)
      return this.g.createPattern(c, 'repeat')!
    })
  }

  // ---- Converting

  private grid(cols: number, rows: number, draw: (g: CanvasRenderingContext2D) => void, picture: boolean, detail?: number, bold = false): Grid {
    const c = this.scratch, g = this.sg
    c.width = cols * SX; c.height = rows * SY
    g.imageSmoothingQuality = 'high'
    draw(g)
    return toGrid(g.getImageData(0, 0, c.width, c.height).data, cols, rows, this.table, { normalise: picture, detail: detail ?? (picture ? 1.3 : 0.9), invert: this.invert && !bold })
  }
  private print(grid: Grid, inkOf: number, hide: boolean): HTMLCanvasElement {
    const { cw, ch } = this, c = document.createElement('canvas'); c.width = grid.cols * cw; c.height = grid.rows * ch
    const g = c.getContext('2d')!; g.fillStyle = this.bg
    for (let i = 0; i < grid.glyph.length; i++) {
      const x = (i % grid.cols) * cw, y = Math.floor(i / grid.cols) * ch
      if (hide && grid.solid[i]) g.fillRect(x, y, cw, ch)
      if (grid.glyph[i]) g.drawImage(this.atlas, grid.glyph[i]! * cw, (inkOf + grid.tone[i]!) * ch, cw, ch, x, y, cw, ch)
    }
    return c
  }

  private spriteOf(a: Actor): Sprite {
    const p = a.pose ?? {}, q = (v: number | undefined, step: number) => Math.round((v ?? 0) / step)
    const still = a.art.picture
    // Poses are rounded to steps too small to notice, so each one is converted once and never flickers.
    const gun = still ? 0 : q(p.gun, 1), rec = still ? 0 : q(p.recoil, 0.2), rot = q(p.rot, 1.5), tur = q(p.turret, 1.5), sq = q((p.squeeze ?? 1) - 1, 0.02)
    const heli = a.art.id === 'helicopter', roll = still ? 0 : heli ? ((q(p.roll, 0.26) % 12) + 12) % 12 : ((q(p.roll, 0.08) % 4) + 4) % 4
    const key = `${a.art.id}|${a.team}|${a.flip ? 1 : 0}|${a.m.toFixed(3)}|${gun}|${rec}|${rot}|${tur}|${sq}|${roll}`
    const hit = this.sprites.get(key)
    if (hit) return hit
    const R = a.art.radius, k = a.m * this.s
    let [l, t, r, b] = R !== undefined && rot !== 0 ? [-R, R, R, -R] : a.art.box
    if (gun > 0) t += 1.2
    if (gun > 12) t += (a.art.muzzle?.[0] ?? 0) * Math.sin(gun * RAD)
    if (a.flip) [l, r] = [-r, -l]
    const ox = Math.ceil((-l * k) / this.cw) + 1, oy = Math.ceil((t * k) / this.ch) + 1
    const cols = ox + Math.ceil((r * k) / this.cw) + 1, rows = oy + Math.ceil((-b * k) / this.ch) + 1
    const grid = this.grid(cols, rows, (g) => {
      g.setTransform((SX * k) / this.cw, 0, 0, (-SY * k) / this.ch, ox * SX, oy * SY)
      if (a.flip) g.scale(-1, 1)
      if (sq) g.scale(1 + sq * 0.02, 1)
      if (rot) g.rotate(-rot * 1.5 * RAD * (a.flip ? -1 : 1))
      a.art.draw(g, { gun, recoil: rec * 0.2, roll: heli ? roll * 0.26 : roll * 0.08, rot: rot * 1.5, turret: tur * 1.5 })
      g.setTransform(1, 0, 0, 1, 0, 0)
    }, !!a.art.picture, undefined, a.art.bold)
    const sprite = { canvas: this.print(grid, FIRST[a.team], true), ox: ox * this.cw, oy: oy * this.ch }
    if (this.sprites.size > 500) this.sprites.delete(this.sprites.keys().next().value!)
    this.sprites.set(key, sprite)
    return sprite
  }

  // ---- Drawing, back to front

  private X = (x: number) => this.ox + x * this.s
  private Y = (y: number) => this.oy + y * this.s

  begin() { this.g.setTransform(1, 0, 0, 1, 0, 0); this.g.fillStyle = this.bg; this.g.fillRect(0, 0, this.canvas.width, this.canvas.height) }

  /** Scenery: painted once with ordinary shapes in page units, then kept as characters. `hide` covers what is behind. */
  layer(key: string, paint: (g: CanvasRenderingContext2D, stage: Stage) => void, opt: { hide?: boolean; ink?: Ink; dy?: number; detail?: number } = {}) {
    let c = this.layers.get(key)
    if (!c) {
      const grid = this.grid(this.cols, this.rows, (g) => {
        g.setTransform((this.s * SX) / this.cw, 0, 0, (this.s * SY) / this.ch, (this.ox * SX) / this.cw, (this.oy * SY) / this.ch)
        paint(g, this)
        g.setTransform(1, 0, 0, 1, 0, 0)
      }, false, opt.detail ?? 0.6)
      c = this.print(grid, FIRST[opt.ink ?? 'world'], opt.hide ?? false)
      this.layers.set(key, c)
    }
    this.g.drawImage(c, 0, Math.round((opt.dy ?? 0) * this.s))
  }

  /**
   * Ground under a moving camera. `u` and `v` are metres right and down, (cu, cv) is the middle of the picture and `k` page units per metre.
   * Characters belong to the ground, so they travel with it. They are printed at stepped scales and blended from one to the next.
   */
  ground(key: string, cu: number, cv: number, k: number, cellAt: Ground) {
    const f = Math.log(k) / ZOOM, n = Math.round(f), off = f - n, w = clamp((Math.abs(off) - 0.35) / 0.3)
    this.sheet(key, cu, cv, k, n, 1 - w, cellAt)
    // The next scale is printed a few tiles at a time before it shows, so no single frame has to do it all.
    if (w > 0) this.sheet(key, cu, cv, k, n + Math.sign(off), w, cellAt)
    else if (off) this.sheet(key, cu, cv, k, n + Math.sign(off), 0, cellAt, 2)
    this.g.globalAlpha = 1
  }
  private sheet(key: string, cu: number, cv: number, k: number, level: number, alpha: number, cellAt: Ground, budget = Infinity) {
    const { cw, ch, g } = this, print = Math.exp(level * ZOOM) * this.s, du = cw / print, dv = ch / print, px = k * this.s, W = TILE_C * du, H = TILE_R * dv
    const mx = this.canvas.width / 2, my = this.canvas.height / 2, X = (i: number) => Math.round(mx + (i * W - cu) * px), Y = (j: number) => Math.round(my + (j * H - cv) * px)
    const i0 = Math.floor((cu - mx / px) / W), i1 = Math.floor((cu + mx / px) / W), j0 = Math.floor((cv - my / px) / H), j1 = Math.floor((cv + my / px) / H)
    g.globalAlpha = alpha
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const id = `${key}|${level}|${i}|${j}`
      let tile = this.tiles.get(id)
      if (tile === undefined) { if (budget-- <= 0) return; tile = this.printTile(i, j, du, dv, cellAt) }
      else this.tiles.delete(id)
      this.tiles.set(id, tile) // newest last
      if (tile && alpha) g.drawImage(tile, X(i), Y(j), X(i + 1) - X(i), Y(j + 1) - Y(j))
    }
    while (this.tiles.size > 220) this.tiles.delete(this.tiles.keys().next().value!)
  }
  private printTile(i: number, j: number, du: number, dv: number, cellAt: Ground): HTMLCanvasElement | null {
    const { cw, ch } = this
    let c: HTMLCanvasElement | null = null, g: CanvasRenderingContext2D | null = null
    for (let r = 0; r < TILE_R; r++) for (let q = 0; q < TILE_C; q++) {
      const cell = cellAt((i * TILE_C + q + 0.5) * du, (j * TILE_R + r + 0.5) * dv, du, dv, i * TILE_C + q, j * TILE_R + r)
      if (!cell) continue
      if (!g) { c = document.createElement('canvas'); c.width = TILE_C * cw; c.height = TILE_R * ch; g = c.getContext('2d')! }
      g.drawImage(this.atlas, (cell >> 2) * cw, (FIRST.world + (cell & 3)) * ch, cw, ch, q * cw, r * ch, cw, ch)
    }
    return c
  }

  actor(a: Actor) {
    if (a.fade !== undefined && a.fade < 1) { this.g.globalAlpha = clamp(a.fade); this.actor({ ...a, fade: 1 }); this.g.globalAlpha = 1; return }
    const s = this.spriteOf(a), x = Math.round(this.X(a.x)), y = Math.round(this.Y(a.y)), g = this.g, tilt = (a.pitch ?? 0) * (a.flip ? 1 : -1)
    if (Math.abs(tilt) < 0.12) { g.drawImage(s.canvas, x - s.ox, y - s.oy); return }
    g.setTransform(Math.cos(tilt * RAD), Math.sin(tilt * RAD), -Math.sin(tilt * RAD), Math.cos(tilt * RAD), x, y)
    g.drawImage(s.canvas, -s.ox, -s.oy)
    g.setTransform(1, 0, 0, 1, 0, 0)
  }

  /** Page position of a point given in the actor's own metres. */
  at(a: Actor, [mx, my]: Pt): Pt {
    const f = a.flip ? -1 : 1, rot = ((a.pose?.rot ?? 0) - (a.pitch ?? 0) * f) * RAD
    const x = mx * (a.pose?.squeeze ?? 1) * f * a.m, y = -my * a.m
    return [a.x + x * Math.cos(rot) - y * Math.sin(rot), a.y + x * Math.sin(rot) + y * Math.cos(rot)]
  }
  /** Tip of the barrel, wherever gun and turret point. */
  muzzle(a: Actor): Pt {
    const m = a.art.muzzle ?? [0, 0], p = a.art.pivot
    if (!p) return this.at(a, m)
    const len = m[0] - p[0]
    if (a.pose?.turret !== undefined) { // from above: the turret has its own direction
      const [cx, cy] = this.at(a, p), d = a.pose.turret * RAD
      return [cx + Math.cos(d) * len * a.m, cy + Math.sin(d) * len * a.m]
    }
    const e = (a.pose?.gun ?? 0) * RAD
    return this.at(a, [p[0] + Math.cos(e) * len, p[1] + Math.sin(e) * len])
  }

  private put(col: number, row: number, glyph: number, ink: number) {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows || !glyph) return
    const { cw, ch } = this
    this.g.drawImage(this.table.mean[glyph]! > 0.42 ? this.solidAtlas : this.atlas, glyph * cw, ink * ch, cw, ch, col * cw, row * ch, cw, ch)
  }
  /** Size of one character in page units */
  get cell(): Pt { return [this.cw / this.s, this.ch / this.s] }
  /** One character on the page grid. Tone 0 to 3. */
  dot(x: number, y: number, c: string | number, ink: Ink = 'smoke', tone = 3) {
    this.put(Math.floor(this.X(x) / this.cw), Math.floor(this.Y(y) / this.ch), typeof c === 'number' ? c : G(c), FIRST[ink] + tone)
  }
  /** One character exactly where it is asked for, off the grid. For marks that belong to the ground while the camera moves. */
  mote(x: number, y: number, c: string, ink: Ink = 'world', tone = 0) {
    const X = Math.round(this.X(x)), Y = Math.round(this.Y(y)), { cw, ch } = this
    if (X < -cw || Y < -ch || X > this.canvas.width + cw || Y > this.canvas.height + ch) return
    this.g.drawImage(this.atlas, G(c) * cw, (FIRST[ink] + tone) * ch, cw, ch, X - (cw >> 1), Y - (ch >> 1), cw, ch)
  }
  /** Characters laid along a line. `every` skips cells for a dotted line, `shift` makes it run. */
  line(x0: number, y0: number, x1: number, y1: number, ink: Ink, opt: { tone?: number; every?: number; shift?: number; c?: string; thick?: boolean } = {}) {
    const ax = this.X(x0) / this.cw, ay = this.Y(y0) / this.ch, bx = this.X(x1) / this.cw, by = this.Y(y1) / this.ch
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)))), g = opt.c ? G(opt.c) : along(x1 - x0, y1 - y0), every = opt.every ?? 1, shift = Math.floor(opt.shift ?? 0)
    for (let i = 0; i <= n; i++) {
      if (every > 1 && (((i + shift) % every) + every) % every) continue
      const c = Math.floor(ax + ((bx - ax) * i) / n), r = Math.floor(ay + ((by - ay) * i) / n)
      this.put(c, r, g, FIRST[ink] + (opt.tone ?? 3))
      if (opt.thick) { const flat = Math.abs(bx - ax) > Math.abs(by - ay); this.put(flat ? c : c + 1, flat ? r + 1 : r, g, FIRST[ink] + (opt.tone ?? 3)) }
    }
  }
  arc(x: number, y: number, r: number, from: number, to: number, ink: Ink, opt: { tone?: number; every?: number; c?: string } = {}) {
    const n = Math.ceil((Math.abs(to - from) * RAD * r * this.s) / this.cw / (opt.every ?? 1)) || 1
    for (let i = 0; i <= n; i++) { const a = (from + ((to - from) * i) / n) * RAD; this.dot(x + Math.cos(a) * r, y + Math.sin(a) * r, opt.c ?? '.', ink, opt.tone ?? 2) }
  }

  /** A round in flight: bright head and a trail that thins out. `u` runs 0 to 1. */
  round(x0: number, y0: number, x1: number, y1: number, u: number, ink: Ink, trail = 16) {
    if (u <= 0 || u >= 1) return
    const d = Math.hypot(x1 - x0, y1 - y0) || 1, dx = (x1 - x0) / d, dy = (y1 - y0) / d, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u, back = Math.min(trail, d * u)
    this.line(x - dx * back, y - dy * back, x - dx * back * 0.6, y - dy * back * 0.6, ink, { tone: 0, every: 2 })
    this.line(x - dx * back * 0.6, y - dy * back * 0.6, x - dx * back * 0.25, y - dy * back * 0.25, ink, { tone: 1 })
    this.line(x - dx * Math.min(back, 3.6), y - dy * Math.min(back, 3.6), x, y, ink, { c: '#', thick: true })
    this.dot(x + dx * 0.6, y + dy * 0.6, '@', ink)
  }

  /** Adds smoke. Nothing is drawn until `flushSmoke`, so puffs melt together. */
  puff(x: number, y: number, r: number, d: number) {
    if (d <= 0.01 || r <= 0) return
    const cx = this.X(x) / this.cw, cy = this.Y(y) / this.ch, rx = (r * this.s) / this.cw, ry = (r * this.s) / this.ch
    const l = Math.max(0, Math.floor(cx - rx)), t = Math.max(0, Math.floor(cy - ry)), rr = Math.min(this.cols - 1, Math.ceil(cx + rx)), b = Math.min(this.rows - 1, Math.ceil(cy + ry))
    if (l > rr || t > b) return
    for (let row = t; row <= b; row++) for (let c = l; c <= rr; c++) {
      const q = ((c + 0.5 - cx) / rx) ** 2 + ((row + 0.5 - cy) / ry) ** 2
      if (q < 1) this.smokeField[row * this.cols + c]! += d * (1 - q)
    }
    const o = this.smokeBox
    this.smokeBox = o ? [Math.min(o[0], l), Math.min(o[1], t), Math.max(o[2], rr), Math.max(o[3], b)] : [l, t, rr, b]
  }
  flushSmoke(ink: Ink = 'smoke') {
    if (!this.smokeBox) return
    const [l, t, r, b] = this.smokeBox
    for (let row = t; row <= b; row++) for (let c = l; c <= r; c++) {
      const i = row * this.cols + c, v = this.smokeField[i]!
      if (!v) continue
      this.smokeField[i] = 0
      const n = clamp(v * (0.62 + hash(i) * 0.62)), k = Math.floor(n * 9.99)
      if (k) this.put(c, row, SMOKE[k]!, FIRST[ink] + Math.min(3, Math.floor(n * 4)))
    }
    this.smokeBox = null
  }

  /** Gun firing: a short tongue of flame, then smoke that drifts off. */
  blast(x: number, y: number, dirDeg: number, age: number, size = 1, ink: Ink = 'smoke') {
    if (age < 0 || age > 1.8) return
    const dx = Math.cos(dirDeg * RAD), dy = Math.sin(dirDeg * RAD)
    if (age < 0.13) {
      const L = 6.5 * size * (0.6 + age * 4)
      for (let i = -3; i <= 3; i++) { const a = dirDeg + i * 11, l = L * (1 - Math.abs(i) * 0.2); this.line(x, y, x + Math.cos(a * RAD) * l, y + Math.sin(a * RAD) * l, ink, { c: Math.abs(i) < 2 ? '#' : '*' }) }
    }
    const u = age / 1.8
    for (let i = 0; i < 7; i++) {
      const h = hash(i * 31 + 5), h2 = hash(i * 17 + 9), go = (1 - Math.exp(-age * 5)) * (2 + h * 6) * size
      this.puff(x + dx * go + (h2 - 0.5) * 2.4 * size - u * 2, y + dy * go + (h - 0.5) * 2 * size - u * u * 5, (0.9 + 2.6 * Math.sqrt(u) * (0.6 + h2 * 0.6)) * size, 0.62 * (1 - u) ** 1.6)
    }
  }

  /** Bits thrown from a hit, following the given direction. */
  sparks(x: number, y: number, dirDeg: number, spread: number, age: number, n = 16, ink: Ink = 'accent', reach = 11) {
    if (age < 0 || age > 0.75) return
    const u = age / 0.75
    for (let i = 0; i < n; i++) {
      const a = (dirDeg + (hash(i * 13 + 1) - 0.5) * spread) * RAD, d = reach * (0.35 + hash(i * 7 + 2) * 0.65) * (1 - Math.exp(-u * 3.5))
      if (u > 0.45 + hash(i * 3) * 0.55) continue
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d + u * u * 5
      this.dot(px, py, u < 0.3 ? along(Math.cos(a), Math.sin(a)) : u < 0.6 ? '*' : '.', ink, u < 0.55 ? 3 : 1)
    }
  }

  /** Explosion with a flash, a ring of fragments and lasting smoke. */
  boom(x: number, y: number, age: number, size = 1, ink: Ink = 'accent', last = 3) {
    if (age < 0 || age > last) return
    if (age < 0.45) {
      const u = age / 0.45, r = size * 7 * (0.25 + 0.75 * (1 - (1 - u) ** 3)), hole = r * clamp(u * 1.35 - 0.35)
      const sx = this.cw / this.s, sy = this.ch / this.s
      for (let py = y - r; py <= y + r; py += sy) for (let px = x - r; px <= x + r; px += sx) {
        const cell = Math.floor(this.X(px) / this.cw) * 3 + Math.floor(this.Y(py) / this.ch) * 1013, q = Math.hypot(px - x, py - y) * (0.8 + hash(cell) * 0.45)
        if (q < r && q > hole) this.dot(px, py, q > r * 0.8 ? '*' : q > r * 0.55 ? '%' : '@', ink, u < 0.5 ? 3 : 1)
      }
    }
    this.sparks(x, y, -90, 300, age, 22, ink, 13 * size)
    const u = age / last
    for (let i = 0; i < 9; i++) {
      const h = hash(i * 11 + 3), h2 = hash(i * 23 + 7), go = 1 - Math.exp(-age * 3)
      this.puff(x + (h - 0.5) * 9 * size * go, y + (h2 - 0.6) * 5 * size * go - age * (1.5 + h * 3) * size, size * (1.6 + 3.4 * go), 0.6 * (1 - u) ** 1.3)
    }
  }
  /** Smoke rising from something burning. */
  burn(x: number, y: number, age: number, size = 1) {
    if (age <= 0) return
    for (let i = 0; i < 10; i++) {
      const life = 2.2, a = age - i * 0.22
      if (a < 0) continue
      const u = (a % life) / life, h = hash(i * 5 + Math.floor(a / life) * 97)
      this.puff(x + (h - 0.5) * 2 * size + u * u * 6 * size, y - u * 15 * size, (1.1 + u * 3.4) * size, 0.75 * (1 - u) * clamp(u * 8))
    }
  }
  /** Dust from something heavy that moves or lands. */
  dust(x: number, y: number, age: number, size = 1) {
    if (age < 0 || age > 1.3) return
    const u = age / 1.3
    for (let i = 0; i < 8; i++) { const h = hash(i * 29 + 1); this.puff(x + (i - 3.5) * 2.1 * size * (0.4 + outward(u)), y - h * 1.6 * size - u * 2.4, (0.8 + u * 2.2) * size, 0.42 * (1 - u) ** 1.5) }
  }

  /** Marks what to look at. Closes in as `u` goes 0 to 1. */
  mark(x: number, y: number, r: number, t: number, u = 1, ink: Ink = 'accent') {
    const R = r * (1 + (1 - clamp(u)) * 2.2) * (1 + 0.06 * Math.sin(t * 7))
    for (const [a, c] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const px = x + a * R, py = y + c * R
      this.line(px, py, px - a * R * 0.55, py, ink, { c: '#' }); this.line(px, py, px, py - c * R * 0.55, ink, { c: '#' })
    }
    this.dot(x, y, '+', ink)
  }

  /** Height of one label in page units */
  get row() { return (clamp(this.canvas.width / this.dpr / 68, 10.5, 17) * 1.5 * this.dpr) / this.s }
  /** Short words inside the picture. Longer lines belong in the caption track. */
  label(text: string, x: number, y: number, opt: { ink?: Ink; align?: CanvasTextAlign; size?: number; tone?: number } = {}) {
    const g = this.g, css = this.canvas.width / this.dpr, px = clamp(css / 68, 10.5, 17) * (opt.size ?? 1) * this.dpr
    g.font = `${px}px ${FONT}`; g.textBaseline = 'middle'; g.textAlign = 'left'
    const w = g.measureText(text).width, pad = px * 0.4, align = opt.align ?? 'center'
    let left = this.X(x) - (align === 'center' ? w / 2 : align === 'right' ? w : 0)
    left = clamp(left, pad, Math.max(pad, this.canvas.width - w - pad))
    g.fillStyle = this.bg; g.fillRect(Math.round(left - pad), Math.round(this.Y(y) - px * 0.75), Math.round(w + pad * 2), Math.round(px * 1.5))
    g.fillStyle = `rgb(${this.rgb[FIRST[opt.ink ?? 'smoke'] + (opt.tone ?? 3)]!.join()})`
    g.fillText(text, Math.round(left), Math.round(this.Y(y)))
  }
  /** [#####-----] */
  bar(name: string, x: number, y: number, u: number, opt: { ink?: Ink; align?: CanvasTextAlign; cells?: number } = {}) {
    const n = opt.cells ?? 12, on = Math.round(clamp(u) * n)
    this.label(`${name} [${'#'.repeat(on)}${'-'.repeat(n - on)}]`, x, y, { align: opt.align ?? 'left', ink: opt.ink ?? 'smoke' })
  }

  /** 0 clear, 1 empty page. */
  veil(u: number) {
    const l = Math.round(clamp(u) * 12)
    if (!l) return
    this.g.fillStyle = this.veils[l - 1]!; this.g.fillRect(0, 0, this.canvas.width, this.canvas.height)
  }
}
const outward = (u: number) => 1 - (1 - u) ** 3
