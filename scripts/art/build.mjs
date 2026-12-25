// Builds public/art/{tanks,air,ships,shells}/*.webp and public/data/art.json from a War Thunder datamine checkout.
// Usage: node scripts/art/build.mjs <datamine folder> [tanks] [air] [ships] [shells] [--force]
// With no part named, all four are built. Pictures that exist already are kept unless --force is given.
//
// Files needed inside the folder:
//   tex.vromfs.bin_u/{tanks,aircrafts,ships}/*.png
//   atlases.vromfs.bin_u/gameuiskin/{*_tank,atgm,bullet_*_silver,air_to_air_missile}.png
//   aces.vromfs.bin_u/gamedata/units/tankmodels/*.blkx (names only)
//
// muzzle.mjs finds the barrel. muzzles.json holds the vehicles it cannot read, checked by eye:
// { "<card name>": [x px, y px, angle degrees] of the 512 x 256 card, or null when no main gun is visible }.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { arms, bounds, solidMask } from './muzzle.mjs'

const args = process.argv.slice(2)
const force = args.includes('--force')
const [src, ...named] = args.filter((a) => !a.startsWith('--'))
if (!src) throw new Error('usage: node scripts/art/build.mjs <datamine folder> [tanks] [air] [ships] [shells] [--force]')
const here = path.dirname(fileURLToPath(import.meta.url))
const pub = path.resolve(here, '../../public')
const artFile = path.join(pub, 'data/art.json')
const overrides = JSON.parse(fs.readFileSync(path.join(here, 'muzzles.json'), 'utf8'))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const round = (n) => Math.round(n * 1e4) / 1e4
sharp.concurrency(2)

/** Runs `job` over `items`, eight at a time, and returns the results in order. */
async function each(items, job) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < items.length) { const i = next++; out[i] = await job(items[i]) }
  }))
  return out
}

const names = (dir, ext) => fs.readdirSync(path.join(src, dir)).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length))

/** Vehicles without a card of their own that are the same machine as one that has it. */
const SAME_AS = {
  germ_a7v_event: 'germ_a7v',
  germ_beutepanzer_mk_iv_event: 'germ_beutepanzer_mk_iv',
  germ_garford_putilov_event: 'germ_garford_putilov',
  germ_sturmmorser_sturmtiger_event: 'germ_sturmmorser_sturmtiger',
  uk_garford_putilov_event: 'ussr_garford_putilov',
  uk_mark_v_event: 'uk_mark_v',
  uk_saint_chamond_event: 'fr_saint_chamond',
  us_amx_13_75: 'fr_amx_13_75',
  us_amx_13_90: 'fr_amx_13_90',
}

/** Pixels with almost full or almost no alpha are made exact, which saves a tenth of the size and shows no difference. */
async function load(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const alpha = new Uint8Array(info.width * info.height)
  for (let i = 0; i < alpha.length; i++) {
    const a = data[i * 4 + 3]
    alpha[i] = data[i * 4 + 3] = a >= 244 ? 255 : a <= 6 ? 0 : a
  }
  return { data, alpha, raw: { width: info.width, height: info.height, channels: 4 } }
}

/** Writes the pictures of one part, removes leftovers and returns { id: Art }. */
const WEBP = { quality: 72, alphaQuality: 70, effort: 6, smartSubsample: true }
async function pictures(part, dir, list, webp, extra = () => ({})) {
  const out = path.join(pub, 'art', part)
  fs.mkdirSync(out, { recursive: true })
  const entries = await each(list, async ({ id, file }) => {
    const png = path.join(src, dir, `${file}.png`)
    const target = path.join(out, `${id}.webp`)
    const { data, alpha, raw } = await load(png)
    if (force || !fs.existsSync(target)) {
      // sharp cannot write to the longest paths on Windows, Node can.
      fs.writeFileSync(target, await sharp(data, { raw }).webp({ ...WEBP, ...webp }).toBuffer())
    }
    const { width: w, height: h } = raw
    const [l, t, r, b] = bounds(solidMask(alpha), w, h)
    return [id, { file: `/art/${part}/${id}.webp`, box: [l / w, t / h, r / w, b / h].map(round), ...extra(file, alpha, w, h) }]
  })
  const keep = new Set(list.map(({ id }) => `${id}.webp`))
  for (const f of fs.readdirSync(out)) if (!keep.has(f)) fs.rmSync(path.join(out, f))
  const bytes = fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0)
  console.log(`${part}: ${entries.length} pictures, ${(bytes / 1e6).toFixed(2)} MB`)
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)))
}

const tally = { found: 0, override: 0, none: 0 }
/** Tip of the main gun and its direction, as fractions of the card. */
function muzzle(file, alpha, w, h) {
  let at = overrides[file.toLowerCase()]
  if (at === undefined) {
    const best = arms(alpha, w, h).arms[0]
    if (best) at = [best.x, best.y, best.angle]
    tally[best ? 'found' : 'none']++
  } else tally[at ? 'override' : 'none']++
  return { muzzle: at ? { x: round(at[0] / w), y: round(at[1] / h), angle: Math.round(at[2] * 10) / 10 } : null }
}

function tankList() {
  const dir = 'tex.vromfs.bin_u/tanks'
  const known = new Map(readJson(path.join(pub, 'data/vehicles.json')).map((v) => [v.id.toLowerCase(), v.id]))
  const models = new Set(names('aces.vromfs.bin_u/gamedata/units/tankmodels', '.blkx').map((n) => n.toLowerCase()))
  const list = names(dir, '.png')
    .filter((f) => known.has(f.toLowerCase()) || models.has(f.toLowerCase()))
    .map((file) => ({ file, id: known.get(file.toLowerCase()) ?? file.toLowerCase() }))
  for (const [id, file] of Object.entries(SAME_AS)) if (known.has(id)) list.push({ id, file })
  const have = new Set(list.map(({ id }) => id))
  const missing = [...known.values()].filter((id) => !have.has(id))
  if (missing.length) console.warn(`no picture for: ${missing.join(', ')}`)
  return list
}

const lowerCase = (dir) => names(dir, '.png').filter((f) => f !== 'image_in_progress').map((file) => ({ file, id: file.toLowerCase() }))

/**
 * Picture for each ShellKind in src/types.ts. Two are choices, not the game's own match:
 * heat_tank is a drawing of the blast, so HEAT uses the shaped-charge grenade, and OTHER (mostly ball rounds) uses a plain cartridge.
 * SAM is no ShellKind: it is there for shells of kind OTHER with rawType sam_tank.
 */
const SHELLS = {
  APFSDS: 'apdsfs_tank', APDS: 'apds_tank', APCR: 'apcr_tank', AP: 'ap_tank', APHE: 'aphe_tank',
  HEAT: 'heat_grenade_tank', HEATFS: 'heat_fs_tank', HESH: 'hesh_tank', HE: 'he_frag_tank', SHRAPNEL: 'shrapnel_tank',
  SMOKE: 'smoke_tank', ATGM: 'atgm', ROCKET: 'rocket_tank', BELT: 'bullet_cannon_silver', OTHER: 'bullet_gun_silver',
  SAM: 'air_to_air_missile',
}
/** The missile icon points down and to the right; every other round stands tip up already. */
const TURN = { SAM: -128 }

/** Small icons, so they are stored without loss. File names keep the case of the kind. */
async function shells() {
  const out = path.join(pub, 'art/shells')
  fs.mkdirSync(out, { recursive: true })
  const map = {}
  for (const [kind, icon] of Object.entries(SHELLS)) {
    const png = path.join(src, 'atlases.vromfs.bin_u/gameuiskin', `${icon}.png`)
    const upright = await sharp(png).ensureAlpha().rotate(TURN[kind] ?? 0, { background: '#0000' }).png().toBuffer()
    const { data, info } = await sharp(upright).raw().toBuffer({ resolveWithObject: true })
    const seen = new Uint8Array(info.width * info.height).map((_, i) => (data[i * 4 + 3] > 24 ? 1 : 0))
    const [left, top, right, bottom] = bounds(seen, info.width, info.height)
    const picture = sharp(upright).extract({ left, top, width: right - left, height: bottom - top })
    fs.writeFileSync(path.join(out, `${kind}.webp`), await picture.webp({ lossless: true, effort: 6 }).toBuffer())
    map[kind] = `/art/shells/${kind}.webp`
  }
  console.log(`shells: ${Object.keys(map).length} pictures`)
  return map
}

const build = {
  tanks: () => pictures('tanks', 'tex.vromfs.bin_u/tanks', tankList(), {}, muzzle),
  air: () => pictures('air', 'tex.vromfs.bin_u/aircrafts', lowerCase('tex.vromfs.bin_u/aircrafts'), {}),
  ships: () => pictures('ships', 'tex.vromfs.bin_u/ships', lowerCase('tex.vromfs.bin_u/ships'), {}),
  shells,
}

const art = { tanks: {}, air: {}, ships: {}, shells: {}, ...(fs.existsSync(artFile) ? readJson(artFile) : {}) }
for (const part of named.length ? named : Object.keys(build)) {
  art[part] = await build[part]()
  if (part === 'tanks') console.log(`muzzles: ${tally.found} found, ${tally.override} set by hand, ${tally.none} none`)
}
// The site reads this file while it is being built, so it is swapped in whole.
fs.writeFileSync(`${artFile}.tmp`, JSON.stringify(art))
fs.renameSync(`${artFile}.tmp`, artFile)
console.log(`art.json: ${(fs.statSync(artFile).size / 1e3).toFixed(0)} kB`)
