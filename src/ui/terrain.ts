import type { Cover, Scenario, XY } from '../sim/types'

/** The ground of a scenario from above. World up is right on the picture, so a point [x, y] is drawn at (y, x). Metres throughout. */
export interface Terrain { ground: (g: CanvasRenderingContext2D, k: number) => void; crowns: (g: CanvasRenderingContext2D, k: number) => void; /** Trees may cover something standing here */ wooded: (at: XY) => boolean }

const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let r = Math.imul(seed ^ (seed >>> 15), 1 | seed); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296 }
const outline = (at: XY[], dx = 0, dy = 0) => { const p = new Path2D(); at.forEach(([x, y], i) => (i ? p.lineTo(y + dx, x + dy) : p.moveTo(y + dx, x + dy))); p.closePath(); return p }
const box = (c: Cover) => { const u = c.at.map((q) => q[1]), v = c.at.map((q) => q[0]); return { l: Math.min(...u), r: Math.max(...u), t: Math.min(...v), b: Math.max(...v) } }
/** Light comes from the top left. */
const SUN = [0.55, 0.8] as const

/** Smooth noise, about -1 to 1, that changes over `size` metres. */
function noise(seed: number) {
  const at = (x: number, y: number) => { let q = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed; q = Math.imul(q ^ (q >>> 13), 1274126177); return ((q ^ (q >>> 16)) >>> 0) / 2147483648 - 1 }
  return (x: number, y: number, size: number) => {
    x /= size; y /= size
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
    const p = at(i, j), q = at(i + 1, j), r = at(i, j + 1), s = at(i + 1, j + 1)
    return p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b
  }
}

const RIM = 60
/** The land itself: gentle folds and the ridges as real rises, lit from the top left. Drawn once, about 350,000 points. */
function relief(scenario: Scenario, town: boolean): HTMLCanvasElement {
  const [h, w] = scenario.size, cell = Math.max(0.5, Math.sqrt(((w + 2 * RIM) * (h + 2 * RIM)) / 350000)), cols = Math.ceil((w + 2 * RIM) / cell), rows = Math.ceil((h + 2 * RIM) / cell)
  const n = noise(scenario.title.length * 7919 + w), ridges = scenario.cover.filter((c) => c.kind === 'ridge').map(box)
  const rise = new Float32Array(cols * rows), high = new Float32Array(cols * rows)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x = i * cell - RIM, y = j * cell - RIM, o = j * cols + i
    let up = n(x, y, 70) * 2.4 + n(x, y, 27) * 0.9 + n(x, y, 9) * 0.22
    if (town) up *= 0.3
    for (const b of ridges) {
      // The crest stays where the fight has it. Only the foot wanders.
      const mid = (b.l + b.r) / 2 + n(y, 7, 34) * 1.6, half = (b.r - b.l) / 2 + 15 + n(x > mid ? 900 : 0, y, 22) * 5, d = Math.abs(x - mid) / half, past = Math.max(b.t + 10 - y, y - b.b + 10, 0) / 26, q = Math.hypot(d, past)
      if (q < 1) { const e = (1 - q * q) ** 2 * (0.9 + n(x, y, 18) * 0.1); up += e * 9.5; high[o] = Math.max(high[o]!, e) }
    }
    rise[o] = up
  }
  const el = document.createElement('canvas'); el.width = cols; el.height = rows
  const g = el.getContext('2d')!, img = g.createImageData(cols, rows)
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const o = j * cols + i, x = i * cell - RIM, y = j * cell - RIM
    const sx = (rise[j * cols + Math.min(i + 1, cols - 1)]! - rise[j * cols + Math.max(i - 1, 0)]!) / (2 * cell), sy = (rise[Math.min(j + 1, rows - 1) * cols + i]! - rise[Math.max(j - 1, 0) * cols + i]!) / (2 * cell)
    const light = 1 + Math.max(-0.52, Math.min(0.62, (sx * SUN[0] + sy * SUN[1]) * 1.25)) + n(x, y, 1.7) * 0.035
    // Dry grass on the rises and in patches, darker growth in the hollows.
    const dry = Math.max(0, Math.min(1, 0.42 + n(x + 500, y, 48) * 0.42 + n(x, y + 900, 13) * 0.2 + high[o]! * 0.45))
    const mix = (a: number, b: number) => (a + (b - a) * dry) * light
    img.data.set(town ? [mix(50, 64), mix(51, 61), mix(42, 52), 255] : [mix(46, 86), mix(55, 80), mix(35, 51), 255], o * 4)
  }
  g.putImageData(img, 0, 0)
  return el
}

export function terrainOf(scenario: Scenario): Terrain {
  const [h, w] = scenario.size, rnd = dice(scenario.title.length * 977 + w)
  const town = scenario.cover.filter((c) => c.kind === 'building').length >= 4

  const land = relief(scenario, town)
  const tufts = new Path2D()
  for (let i = 0; i < Math.min(2600, (w * h) / 55); i++) { const x = rnd() * w, y = rnd() * h; tufts.moveTo(x, y); tufts.lineTo(x + 0.5 + rnd() * 0.7, y - 0.5 - rnd() * 0.8) }

  const roads = (scenario.roads ?? []).map(({ wide, line }) => {
    const p = new Path2D(), q = line.map(([x, y]): XY => [y, x])
    p.moveTo(...q[0]!)
    if (town) q.slice(1).forEach((s) => p.lineTo(...s))
    else for (let i = 1; i < q.length; i++) { const a = q[i]!, b = q[i + 1]; if (b) p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); else p.lineTo(...a) }
    return { p, wide }
  })

  const crowns = scenario.cover.filter((c) => c.kind === 'trees').map((c) => {
    const { l, r, t, b } = box(c), list: { x: number; y: number; r: number; tone: number }[] = []
    const step = 4.6
    for (let x = l + 1; x <= r - 0.5; x += step) for (let y = t + 1; y <= b - 0.5; y += step) list.push({ x: x + (rnd() - 0.5) * 2.4, y: y + (rnd() - 0.5) * 2.4, r: 2.5 + rnd() * 1.5, tone: rnd() })
    return list.sort((p, q) => p.r - q.r)
  }).flat()

  const houses = scenario.cover.filter((c) => c.kind === 'building').flatMap((c) => {
    // A long block is a row of houses, each with its own roof.
    const { l, r, t, b } = box(c), W = r - l, H = b - t, along = W >= H, n = Math.max(1, Math.round((along ? W : H) / 21))
    return Array.from({ length: n }, (_, i) => {
      const at = along ? { l: l + (W * i) / n, r: l + (W * (i + 1)) / n, t, b } : { l, r, t: t + (H * i) / n, b: t + (H * (i + 1)) / n }
      return { ...at, across: along ? rnd() < 0.3 : rnd() < 0.7, tone: rnd(), stack: [rnd(), rnd()] as const }
    })
  })

  const woods = scenario.cover.filter((c) => c.kind === 'trees').map(box)
  return {
    wooded: ([x, y]) => woods.some((b) => y > b.l - 6 && y < b.r + 6 && x > b.t - 6 && x < b.b + 6),
    ground(g, k) {
      const px = 1 / k
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
      g.drawImage(land, -RIM, -RIM, w + 2 * RIM, h + 2 * RIM)
      if (k > 1.1) { g.strokeStyle = 'oklch(0.52 0.045 112 / 0.42)'; g.lineWidth = 0.22; g.stroke(tufts) }

      g.lineJoin = 'round'; g.lineCap = 'round'
      for (const { p, wide } of roads) { g.strokeStyle = 'oklch(0.25 0.014 95)'; g.lineWidth = wide + 1.6; g.stroke(p) }
      for (const { p, wide } of roads) { g.strokeStyle = town ? 'oklch(0.36 0.008 95)' : 'oklch(0.42 0.034 88)'; g.lineWidth = wide; g.stroke(p) }
      if (!town) for (const { p, wide } of roads) { g.strokeStyle = 'oklch(0.47 0.034 88 / 0.7)'; g.lineWidth = wide * 0.32; g.stroke(p) }
      g.lineCap = 'butt'

      for (const c of scenario.cover) {
        const { l, r, t, b } = box(c)
        if (c.kind === 'rock') {
          g.fillStyle = 'oklch(0.17 0.015 110 / 0.55)'; g.fill(outline(c.at, 3 * SUN[0], 3 * SUN[1]))
          const p = outline(c.at), [cu, cv] = [(l + r) / 2, (t + b) / 2]
          g.fillStyle = 'oklch(0.5 0.012 100)'; g.fill(p)
          c.at.forEach(([x, y], i) => {
            const [x2, y2] = c.at[(i + 1) % c.at.length]!, light = -(((y + y2) / 2 - cu) * SUN[0] + ((x + x2) / 2 - cv) * SUN[1]) / Math.max(r - l, 1)
            g.beginPath(); g.moveTo(y, x); g.lineTo(y2, x2); g.lineTo(cu + (y2 - cu) * 0.42, cv + (x2 - cv) * 0.42); g.lineTo(cu + (y - cu) * 0.42, cv + (x - cv) * 0.42); g.closePath()
            g.fillStyle = `oklch(${0.46 + light * 0.3} 0.013 98)`; g.fill()
          })
        }
      }

      for (const c of scenario.cover) if (c.kind === 'building') { g.fillStyle = 'oklch(0.15 0.012 95 / 0.6)'; g.fill(outline(c.at, 6 * SUN[0], 6 * SUN[1])) }
      for (const q of houses) {
        const W = q.r - q.l, H = q.b - q.t, warm = q.tone < 0.5
        const roof = (light: number) => `oklch(${light + q.tone * 0.05} ${warm ? 0.055 : 0.018} ${warm ? 42 : 80})`
        g.fillStyle = roof(0.47); g.fillRect(q.l, q.t, W, H)
        g.fillStyle = roof(0.36)
        if (q.across) g.fillRect(q.l + W / 2, q.t, W / 2, H); else g.fillRect(q.l, q.t + H / 2, W, H / 2)
        // Tiles, only where there is room to see them.
        if (k > 2.4) {
          g.beginPath()
          if (q.across) for (let y = q.t + 2; y < q.b; y += 2) { g.moveTo(q.l, y); g.lineTo(q.r, y) } else for (let x = q.l + 2; x < q.r; x += 2) { g.moveTo(x, q.t); g.lineTo(x, q.b) }
          g.strokeStyle = 'oklch(0.2 0.02 60 / 0.28)'; g.lineWidth = 0.25; g.stroke()
        }
        g.beginPath(); if (q.across) { g.moveTo(q.l + W / 2, q.t); g.lineTo(q.l + W / 2, q.b) } else { g.moveTo(q.l, q.t + H / 2); g.lineTo(q.r, q.t + H / 2) }
        g.strokeStyle = roof(0.62); g.lineWidth = Math.max(0.6, px); g.stroke()
        g.strokeStyle = 'oklch(0.2 0.02 60 / 0.7)'; g.lineWidth = Math.max(0.35, px); g.strokeRect(q.l, q.t, W, H)
        const [cx, cy] = [q.l + W * (0.2 + 0.2 * q.stack[0]), q.t + H * (0.2 + 0.2 * q.stack[1])]
        g.fillStyle = 'oklch(0.2 0.01 60 / 0.6)'; g.fillRect(cx + 0.8, cy + 1, 2.2, 2.2); g.fillStyle = 'oklch(0.58 0.03 45)'; g.fillRect(cx, cy, 2, 2)
      }
      // Past the edge nobody fights.
      g.beginPath(); g.rect(-4000, -4000, 8000 + w, 8000 + h); g.rect(0, 0, w, h); g.fillStyle = 'oklch(0.165 0.012 110 / 0.78)'; g.fill('evenodd')
      g.strokeStyle = 'oklch(0.96 0.01 110 / 0.25)'; g.lineWidth = px; g.strokeRect(0, 0, w, h)
    },
    crowns(g) {
      g.fillStyle = 'oklch(0.17 0.02 120 / 0.5)'; g.beginPath()
      for (const c of crowns) { g.moveTo(c.x + c.r + 2 * SUN[0], c.y + 2 * SUN[1]); g.arc(c.x + 2 * SUN[0], c.y + 2 * SUN[1], c.r, 0, 7) }
      g.fill()
      for (const c of crowns) {
        g.beginPath(); g.arc(c.x, c.y, c.r, 0, 7); g.fillStyle = `oklch(${0.35 + c.tone * 0.06} 0.058 ${128 - c.tone * 14})`; g.fill()
        g.beginPath(); g.arc(c.x - c.r * 0.28, c.y - c.r * 0.34, c.r * 0.55, 0, 7); g.fillStyle = `oklch(${0.43 + c.tone * 0.07} 0.062 ${124 - c.tone * 12})`; g.fill()
      }
    },
  }
}
