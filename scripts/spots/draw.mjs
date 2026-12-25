// Draws every tank map with the caps and all the ways, the way a player would sketch them with a marker.
//
//   node scripts/spots/draw.mjs <folder with full-size map pictures> <output folder> [--only id ...] [--part 1/4]
//
// One folder for each version of a map, one picture for each match type. Every team draws in its own colour: thick lines are
// the ways, rings the positions, thin arrows what you look at. Black rings are places to stop for five seconds.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { inflateRawSync, inflateSync, gunzipSync } from 'node:zlib'
import sharp from 'sharp'

const [full, out] = process.argv.slice(2), arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? [] : process.argv.slice(i + 1).filter((_, k, a) => !a.slice(0, k + 1).some((x) => x.startsWith('--'))) }
const only = arg('--only'), [part, parts] = (arg('--part')[0] ?? '1/1').split('/').map(Number)
const read = (f) => JSON.parse(readFileSync(`public/data/${f}.json`, 'utf8'))
const maps = new Map(read('maps').map((m) => [m.id, m])), layouts = read('layouts'), spots = read('spots'), routes = read('routes')
const others = existsSync('public/data/routes-matches.json') ? read('routes-matches') : {}
const LIFT = { avg_sweden: 2, avg_nuclear_incident: 1.55, avg_alaska_town: 1.45, avg_lazzaro_italy_new_city: 1.45, avg_vietnam_hills: 1.45, avg_soviet_suburban: 1.4 }
const PX = 2000, BLACK = '#0c0c0c', WHITE = '#fff', TEAM = ['', '#1a35ff', '#ff1414'], LOOK = ['', '#12a8f0', '#ff6a4d']
const keyOf = (s) => `${s.map}${s.layout ? `~${s.layout}` : ''}:${s.at.map((v) => Math.floor(v + 0.5)).join()}:${s.kind}`
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** The same picture comes out every time: the wobble depends only on the name. */
function hand(name) {
  let h = 2166136261
  for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x6d2b79f5 | 0; return ((h ^ (h >>> 13)) >>> 0) / 4294967296 }
}
/** Keeps the corners, so that the way becomes a few straight strokes. */
function corners(p, tol) {
  if (p.length < 3) return p
  const [a, b] = [p[0], p.at(-1)], n = Math.max(gap(a, b), 1e-6)
  let far = 0, at = 0
  p.forEach((q, i) => { const d = n < 1 ? gap(q, a) : Math.abs((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])) / n; if (d > far) { far = d; at = i } })
  return far <= tol ? [a, b] : [...corners(p.slice(0, at + 1), tol).slice(0, -1), ...corners(p.slice(at), tol)]
}
/** Straight strokes as an arm draws them: nearly straight, a little bow, corners slightly round. */
function stroke(pts, rand, wobble = 2.4) {
  const p = []
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]], n = gap(a, b)
    if (n < 1) continue
    const bow = (rand() - 0.5) * Math.min(n * 0.03, 9), [nx, ny] = [-(b[1] - a[1]) / n, (b[0] - a[0]) / n], steps = Math.max(Math.round(n / 34), 1)
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) { const t = k / steps, o = Math.sin(Math.PI * t) * bow + (rand() - 0.5) * wobble; p.push([a[0] + (b[0] - a[0]) * t + nx * o, a[1] + (b[1] - a[1]) * t + ny * o]) }
  }
  return smooth(p)
}
const f1 = (v) => v.toFixed(1)
function smooth(p) {
  if (p.length < 3) return p.length ? `M${p.map((q) => q.map(f1).join(' ')).join('L')}` : ''
  let d = `M${p[0].map(f1).join(' ')}`
  for (let i = 1; i < p.length - 1; i++) d += `Q${p[i].map(f1).join(' ')} ${f1((p[i][0] + p[i + 1][0]) / 2)} ${f1((p[i][1] + p[i + 1][1]) / 2)}`
  return `${d}L${p.at(-1).map(f1).join(' ')}`
}
/** A circle that runs a little past where it began. */
function ring([x, y], r, rand) {
  const from = rand() * 6.28, turn = 6.28 + 0.25 + rand() * 0.35, squash = 0.94 + rand() * 0.1, p = []
  for (let k = 0; k <= 26; k++) { const a = from + (turn * k) / 26, q = r * (1 + (k / 26 - 0.5) * 0.09 + (rand() - 0.5) * 0.025); p.push([x + Math.cos(a) * q, y + Math.sin(a) * q * squash]) }
  return smooth(p)
}
/** Ink on the map. A thin rim under it keeps every colour readable on every ground. */
const ink = (d, color, w, rim = 4, under = '#00000088') => `<path d="${d}" stroke="${under}" stroke-width="${w + rim}"/><path d="${d}" stroke="${color}" stroke-width="${w}"/>`


/** A tank from the side, in the colour of its team. */
const TANK = 'M-30 3L-27-5-13-6-9-16H9L13-11 34-13V-8.5L14-6.5 27-4 31 4 26 13H-24Z'
const arrow = (from, to, color, w, rand) => {
  const n = Math.max(gap(from, to), 1), u = [(to[0] - from[0]) / n, (to[1] - from[1]) / n], head = Math.min(w * 4.6, n * 0.4)
  return ink([stroke([from, to], rand, 0.8), ...[2.55, -2.6].map((t) => { const [c, q] = [Math.cos(t), Math.sin(t)]; return stroke([to, [to[0] + (u[0] * c - u[1] * q) * head, to[1] + (u[0] * q + u[1] * c) * head]], rand, 0.5) })].join(''), color, w, 2)
}

function drawing(name, match, list, at, k) {
  const rand = hand(name), grid = [], looks = [], ways = [], marks = []
  // The game's own squares, with a bar as long as one of them.
  const step = Math.floor(Math.max(match.ne[0] - match.sw[0], match.ne[1] - match.sw[1]) / 7 / 25) * 25, [x0, y0] = at([match.sw[0], match.ne[1]]), [x1, y1] = at([match.ne[0], match.sw[1]]), size = step * k
  const text = (x, y, t, anchor = 'middle', px = 46) => `<text x="${f1(x)}" y="${f1(y)}" text-anchor="${anchor}" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="${px}" fill="#0b0b0b" stroke="#ffffff" stroke-opacity=".5" stroke-width="7" paint-order="stroke">${t}</text>`
  for (let x = x0 + size; x < x1 - 2; x += size) grid.push(`<path d="M${f1(x)} ${f1(y0)}V${f1(y1)}" stroke="#000" stroke-opacity=".5" stroke-width="3.5"/>`)
  for (let y = y0 + size; y < y1 - 2; y += size) grid.push(`<path d="M${f1(x0)} ${f1(y)}H${f1(x1)}" stroke="#000" stroke-opacity=".5" stroke-width="3.5"/>`)
  for (let i = 0; x0 + i * size < x1 - size * 0.3; i++) grid.push(text((x0 + i * size + Math.min(x0 + (i + 1) * size, x1)) / 2, y0 + 48, i + 1))
  for (let i = 0; y0 + i * size < y1 - size * 0.3; i++) grid.push(text(x0 + 30, (y0 + i * size + Math.min(y0 + (i + 1) * size, y1)) / 2 + 15, 'abcdefghijklmn'[i]))
  marks.push(`<path d="M${f1(x1 - 24 - size)} ${f1(y1 - 22)}H${f1(x1 - 24)}" stroke="#000" stroke-width="12" stroke-linecap="butt"/>`, text(x1 - 24, y1 - 40, `${step} m`, 'end'))
  match.zones.forEach((z, i) => {
    const [x, y] = at(z.at), r = z.r * k, rim = z.side ? TEAM[z.side] : WHITE, d = 37
    grid.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(r)}" fill="${rim}" fill-opacity=".14" stroke="${rim}" stroke-opacity=".9" stroke-width="4"/>`)
    marks.push(`<path d="M${f1(x)} ${f1(y - d)}L${f1(x + d)} ${f1(y)} ${f1(x)} ${f1(y + d)} ${f1(x - d)} ${f1(y)}Z" fill="#fff" stroke="${z.side ? TEAM[z.side] : '#000'}" stroke-width="${z.side ? 8 : 4}"/><text x="${f1(x)}" y="${f1(y + 14)}" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-weight="800" font-size="40" fill="#0b0b0b">${/^[A-Z]$/.test(z.name ?? '') ? z.name : 'ABC'[i]}</text>`)
  })
  for (const s of match.spawns) { const [x, y] = at(s.at); marks.push(`<path d="${TANK}" transform="translate(${f1(x)} ${f1(y)}) scale(1.35)" fill="${TEAM[s.side]}" stroke="#000" stroke-opacity=".7" stroke-width="3"/>`) }
  for (const { s, p } of list) {
    const spot = at(s.at), team = p.ways[0].side
    for (const q of p.sights) { const to = at(q), n = gap(spot, to), u = [(to[0] - spot[0]) / n, (to[1] - spot[1]) / n]; if (n > 60) looks.push(arrow([spot[0] + u[0] * 27, spot[1] + u[1] * 27], to, LOOK[team], 6, rand)) }
    for (const w of p.ways) {
      const way = corners(w.line.flatMap((l, i) => (i ? l.pts.slice(1) : l.pts)).map(at), 9)
      let i = way.length - 1
      const end = way[i]
      while (i > 0 && gap(way[i - 1], end) < 30) i--
      const a = way[Math.max(i - 1, 0)], n = Math.max(gap(a, end), 1)
      ways.push(ink(stroke([...way.slice(0, Math.max(i, 1)), [end[0] - ((end[0] - a[0]) / n) * 24, end[1] - ((end[1] - a[1]) / n) * 24]], rand, 5), TEAM[w.side], 11, 3))
      if (w.peek) marks.push(ink(ring(at(w.peek.at), 21, rand), BLACK, 8, 6, '#ffffffd0'))
    }
    marks.push(ink(ring(spot, 25, rand), TEAM[team], 9, 5, '#ffffffe0'))
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PX}" height="${PX}" fill="none" stroke-linecap="round" stroke-linejoin="round">${grid.join('')}${looks.join('')}${ways.join('')}${marks.join('')}</svg>`
}

const inflate = (b) => { for (const f of [gunzipSync, inflateSync, inflateRawSync]) try { return f(b) } catch { /* the next one */ } }
/** The houses again at full sharpness: a small battle area is only 700 px of the game's own picture. */
async function houses(m, sw, side) {
  const file = `public/buildings/${m.id}.bin`
  if (!existsSync(file)) return null
  const raw = inflate(readFileSync(file)), w = Math.ceil((m.ne[0] - m.sw[0]) / 2), h = Math.ceil((m.ne[1] - m.sw[1]) / 2), n = Math.round(side / 2)
  const c0 = Math.round((sw[0] - m.sw[0]) / 2), r0 = Math.round((sw[1] - m.sw[1]) / 2), mask = Buffer.alloc(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const c = c0 + x, r = r0 + (n - 1 - y); if (c >= 0 && r >= 0 && c < w && r < h && raw[r * w + c] * 0.5 >= 2.5) mask[y * n + x] = 255 }
  const grown = await sharp(mask, { raw: { width: n, height: n, channels: 1 } }).resize(PX, PX, { kernel: 'cubic' }).blur(1.6).extractChannel(0).raw().toBuffer()
  // From soft to sharp: the edge gets one pixel wide. The rim is lighter than the roof.
  const rgba = Buffer.alloc(PX * PX * 4), sharpen = (v, at) => Math.min(Math.max((v - at) * 5 + 128, 0), 255)
  for (let i = 0; i < PX * PX; i++) { const v = grown[i]; if (v < 60) continue; const all = sharpen(v, 110), roof = sharpen(v, 175) / 255; rgba[i * 4] = 206 - 136 * roof; rgba[i * 4 + 1] = 200 - 136 * roof; rgba[i * 4 + 2] = 188 - 128 * roof; rgba[i * 4 + 3] = all * 0.8 }
  return sharp(rgba, { raw: { width: PX, height: PX, channels: 4 } }).png({ compressionLevel: 1 }).toBuffer()
}

let count = 0, turn = 0
for (const [id, versions] of Object.entries(layouts)) {
  const m = maps.get(id)
  if (!m || (only.length && !only.includes(id)) || !existsSync(`${full}/${id}.webp`) || turn++ % parts !== part - 1) continue
  const picture = sharp(`${full}/${id}.webp`), { width } = await picture.metadata(), grain = width / (m.ne[0] - m.sw[0])
  for (const v of versions) {
    const matches = [v, ...(v.matches ?? [])], folder = `${out}/${v.name ?? m.name}`, seen = {}
    mkdirSync(folder, { recursive: true })
    for (const [n, match] of matches.entries()) {
      // A square round the battle area, moved inside the picture.
      const side = Math.min(Math.max(match.ne[0] - match.sw[0], match.ne[1] - match.sw[1]) * 1.02, m.ne[0] - m.sw[0], m.ne[1] - m.sw[1])
      const sw = [0, 1].map((i) => Math.min(Math.max((match.sw[i] + match.ne[i] - side) / 2, m.sw[i]), m.ne[i] - side)), k = PX / side
      const at = ([x, y]) => [(x - sw[0]) * k, (sw[1] + side - y) * k]
      const px = Math.min(Math.round(side * grain), width), left = Math.min(Math.round((sw[0] - m.sw[0]) * grain), width - px), top = Math.min(Math.round((m.ne[1] - sw[1] - side) * grain), width - px)
      const list = spots.filter((s) => s.map === id && (!s.layout || s.layout === v.key) && s.at.every((c, i) => c >= match.sw[i] && c <= match.ne[i])).flatMap((s) => {
        const p = (n ? others[`${keyOf(s)}#${n}`] : null) ?? routes[keyOf(s)]
        if (!p) return []
        const ways = n ? p.ways.filter((w) => match.spawns.some((a) => a.side === w.side && gap(a.at, w.line[0].pts[0]) < 150)) : p.ways
        return ways.length ? [{ s, p: { ...p, ways } }] : []
      })
      const caps = match.zones.length, name = `${caps} cap${caps > 1 ? 's' : ''}`, nth = (seen[name] = (seen[name] ?? 0) + 1), many = matches.filter((x) => x.zones.length === caps).length > 1
      const edge = [at([match.sw[0], match.ne[1]]), at([match.ne[0], match.sw[1]])], dim = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PX}" height="${PX}"><path fill="#000" fill-opacity=".42" fill-rule="evenodd" d="M0 0H${PX}V${PX}H0ZM${edge[0].map(f1).join(' ')}H${f1(edge[1][0])}V${f1(edge[1][1])}H${f1(edge[0][0])}Z"/></svg>`)
      const roofs = await houses(m, sw, side)
      const base = await picture.clone().extract({ left, top, width: px, height: px }).resize(PX, PX, { kernel: 'lanczos3' }).sharpen({ sigma: Math.min(Math.max(PX / px / 1.6, 0.6), 2.2) }).modulate({ brightness: LIFT[id] ?? 1.04, saturation: 1.08 }).toColourspace('srgb').png({ compressionLevel: 1 }).toBuffer()
      await sharp(base).composite([...(roofs ? [{ input: roofs }] : []), { input: dim }, { input: Buffer.from(drawing(`${id}${v.key}${n}`, match, list, at, k)) }]).jpeg({ quality: 84, mozjpeg: true }).toFile(`${folder}/${name}${many ? ` (${nth})` : ''}.jpg`)
      count++
    }
  }
}
console.log(count, 'pictures')
