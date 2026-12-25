// Turns the hand-made picks (aircraft.txt, tanks.txt, ships.txt) into public/art/photos/*.webp and public/data/photos.json.
// Usage: node scripts/photos/publish.mjs <work folder with m2/*.json metadata> [seconds]
//
// One photo per line:
//   key | Commons file title | what it shows | focus x,y | calm side | zoom | id pattern
// Focus is the centre of the vehicle in the original picture, 0 to 1. Zoom 1 keeps the full width.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const work = process.argv[2]
const limit = (Number(process.argv[3]) || 100) * 1000
const started = Date.now()
const UA = { 'User-Agent': 'photo-credit-tool/1.0' }
// Width and largest file per kind. The whole folder must stay under 10 MB.
const SIZE = { aircraft: [960, 540, 26 * 1024], tanks: [800, 450, 26 * 1024], ships: [960, 600, 26 * 1024] }
// Ships are long: up to this much wider than the frame is kept whole, and the photo fades into its own sky and sea colours above and below.
const LONG = { ships: 1.4 }
const out = path.join(root, 'public/art/photos')
const jsonFile = path.join(root, 'public/data/photos.json')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))

fs.mkdirSync(out, { recursive: true })
fs.mkdirSync(path.join(work, 'full'), { recursive: true })

const meta = new Map()
for (const f of fs.readdirSync(path.join(work, 'm2'))) for (const m of read(path.join(work, 'm2', f))) meta.set(m.t, m)

let over = false
async function download(url) {
  if (over) return 'time'
  for (let i = 0; i < 5; i++) {
    if (Date.now() - started > limit) return 'time'
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) })
      if (r.status === 429 || r.status >= 500) {
        const wait = Number(r.headers.get('retry-after')) || 5 * (i + 1)
        console.log('asked to wait', wait, 's')
        // A long wait: no more downloads in this run, the next one goes on from here.
        if (wait * 1000 > limit - (Date.now() - started)) { over = true; return 'time' }
        await sleep(wait * 1000)
        continue
      }
      if (!r.ok) return null
      return Buffer.from(await r.arrayBuffer())
    } catch {
      await sleep(2000)
    }
  }
  return null
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const licenceUrl = (m) => (m.licUrl || (/public domain|^pd/i.test(m.lic) ? 'https://en.wikipedia.org/wiki/Public_domain' : '')).replace(/^http:/, 'https:')

const result = { photos: {}, aircraft: {}, tanks: {}, ships: {} }
const bytes = { aircraft: 0, tanks: 0, ships: 0 }
let pending = 0

for (const [kind, data] of [['aircraft', 'aircraft.json'], ['tanks', 'vehicles.json'], ['ships', 'ships.json']]) {
  const [W, H, MAX_BYTES] = SIZE[kind]
  const picks = path.join(here, kind + '.txt')
  if (!fs.existsSync(picks)) continue
  const source = read(path.join(root, 'public/data', data))
  const ids = (Array.isArray(source) ? source : source.vehicles).map((a) => a.id)
  for (const line of fs.readFileSync(picks, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue
    const [key, title, shows, focus, sky, zoomText, ...rest] = line.split('|').map((s) => s.trim())
    const pattern = rest.join('|')
    const m = meta.get(title)
    if (!m) {
      console.log('no metadata:', key, title)
      continue
    }
    const [fx, fy] = focus.split(',').map(Number)
    const zoom = Number(zoomText) || 1
    // The largest 16:9 frame in the original, made smaller by zoom, centred on the vehicle.
    const cw = Math.min(m.w, ((m.h * W) / H) * (LONG[kind] ?? 1)) / zoom
    const ch = Math.min((cw * H) / W, m.h)
    const x = clamp(fx * m.w - cw / 2, 0, m.w - cw)
    const y = clamp(fy * m.h - ch / 2, 0, m.h - ch)
    const stamp = [m.t, fx, fy, zoom, W, MAX_BYTES, ...(LONG[kind] ? ['fade2'] : [])].join('|')
    const file = path.join(out, key + '.webp')
    const stampFile = path.join(work, 'full', key + '.txt')
    if (!fs.existsSync(file) || !fs.existsSync(stampFile) || fs.readFileSync(stampFile, 'utf8') !== stamp) {
      // Ask Commons for the smallest standard size that still gives the full width after the crop.
      const need = (W * m.w) / cw
      const step = [960, 1280, 1920, 3840].find((s) => s >= need && s < m.w)
      const url = step ? m.thumb.replace(/\/\d+px-/, `/${step}px-`) : m.url
      const raw = path.join(work, 'full', `${key}-${step || 'full'}-${m.w}x${m.h}-${m.t.length}.jpg`)
      const buf = fs.existsSync(raw) ? fs.readFileSync(raw) : await download(url)
      if (buf === 'time' || !buf) {
        if (!buf) console.log('download failed:', key, url)
        pending++
        continue
      }
      if (!fs.existsSync(raw)) {
        fs.writeFileSync(raw, buf)
        await sleep(2500)
      }
      const info = await sharp(buf).metadata()
      const s = info.width / m.w
      const left = Math.round(x * s)
      const top = Math.round(y * s)
      const area = { left, top, width: Math.min(info.width - left, Math.round(cw * s)), height: Math.min(info.height - top, Math.round(ch * s)) }
      const tall = Math.min(H, Math.round((W * ch) / cw)), up = Math.floor((H - tall) / 2)
      let frame = await sharp(buf).extract(area).resize(W, tall, { fit: 'cover' }).toColourspace('srgb').png().toBuffer()
      if (tall < H) {
        const strip = Math.round(tall * 0.08), soft = Math.round(tall * 0.2)
        const side = async (from) => sharp(await sharp(frame).extract({ left: 0, top: from, width: W, height: strip }).resize(4, 1, { fit: 'fill' }).png().toBuffer()).resize(W, Math.ceil(H / 2), { fit: 'fill', kernel: 'cubic' }).png().toBuffer()
        const fade = Buffer.from(`<svg width="${W}" height="${tall}"><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${soft / tall}" stop-color="#fff"/><stop offset="${1 - soft / tall}" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><rect width="${W}" height="${tall}" fill="url(#g)"/></svg>`)
        const photo = await sharp(frame).ensureAlpha().composite([{ input: fade, blend: 'dest-in' }]).png().toBuffer()
        frame = await sharp({ create: { width: W, height: H, channels: 3, background: '#777' } }).composite([{ input: await side(0), left: 0, top: 0 }, { input: await side(tall - strip), left: 0, top: H - Math.ceil(H / 2) }, { input: photo, left: 0, top: up }]).png().toBuffer()
      }
      let webp
      for (let q = 74; q >= 32; q -= 6) {
        webp = await sharp(frame).webp({ quality: q, effort: 6 }).toBuffer()
        if (webp.length <= MAX_BYTES) break
      }
      fs.writeFileSync(file, webp)
      fs.writeFileSync(stampFile, stamp)
    }
    const { channels } = await sharp(file).stats()
    const rgb = channels.length < 3 ? [channels[0], channels[0], channels[0]] : channels.slice(0, 3)
    bytes[kind] += fs.statSync(file).size
    result.photos[key] = {
      file: `/art/photos/${key}.webp`,
      w: W,
      h: H,
      focus: [+((fx * m.w - x) / cw).toFixed(2), +(0.5 + ((fy * m.h - y) / ch - 0.5) * Math.min(1, (ch * W) / (cw * H))).toFixed(2)],
      tone: '#' + rgb.map((c) => Math.round(c.mean).toString(16).padStart(2, '0')).join(''),
      sky,
      shows,
      title: m.t.replace(/^File:/, '').replace(/\.jpe?g$/i, ''),
      author: m.author || 'Unknown author',
      licence: m.lic,
      licenceUrl: licenceUrl(m),
      source: m.page,
      changes: ch * W < cw * H * 0.99 ? 'cropped and resized, sky and sea extended at the edges' : 'cropped and resized',
    }
    const re = new RegExp(pattern)
    let n = 0
    for (const id of ids)
      if (re.test(id)) {
        if (result[kind][id]) console.log('id mapped twice:', id, result[kind][id], key)
        result[kind][id] = key
        n++
      }
    if (!n) console.log('no ids for', key, pattern)
  }
}

fs.writeFileSync(jsonFile + '.tmp', JSON.stringify(result))
fs.renameSync(jsonFile + '.tmp', jsonFile)
console.log(
  `${Object.keys(result.photos).length} photos, ${Object.keys(result.aircraft).length} aircraft ids, ${Object.keys(result.tanks).length} tank ids, ${Object.keys(result.ships).length} ship ids,`,
  `${(bytes.aircraft / 1e6).toFixed(1)} MB aircraft, ${(bytes.tanks / 1e6).toFixed(1)} MB tanks, ${(bytes.ships / 1e6).toFixed(1)} MB ships, ${pending} still to fetch`,
)
