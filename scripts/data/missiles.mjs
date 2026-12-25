// Builds public/data/missiles.json and src/bvr/facts.json from a War Thunder datamine checkout.
// Usage: node scripts/data/missiles.mjs <datamine folder>
//
// Files needed inside the folder:
//   aces.vromfs.bin_u/gamedata/flightmodels/*.blkx, flightmodels/weaponpresets/*.blkx
//   aces.vromfs.bin_u/gamedata/weapons/{rocketguns,containers}/*.blkx, gamedata/sensors/*.blkx
//   char.vromfs.bin_u/config/shop.blkx, lang.vromfs.bin_u/lang/units_weaponry.csv
//
// missiles.json: every guided air-to-air missile a shop aircraft or helicopter can carry, under the name aircraft.json uses.
// facts.json: what the BVR planner needs beyond the shared types: launch tables, seeker details, radar per aircraft, missiles carried.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const src = process.argv[2]
if (!src) throw new Error('usage: node scripts/data/missiles.mjs <datamine folder>')
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const game = path.join(src, 'aces.vromfs.bin_u')
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x])
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const round = (x, d = 1) => Number(x.toFixed(d))
const cache = new Map()
/** Reads a game file by the path other files use for it. Undefined when it does not exist. */
function blk(p) {
  const key = p.toLowerCase().replace(/^\//, '').replace(/\.blk$/, '.blkx')
  if (!cache.has(key)) {
    const f = path.join(game, key)
    cache.set(key, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : undefined)
  }
  return cache.get(key)
}

// ---------------------------------------------------------------- names (same source and cleaning as build.mjs)

const LOOKALIKE = Object.fromEntries([...'АВСЕНКМОРТХаеорсух'].map((c, i) => [c, 'ABCEHKMOPTXaeopcyx'[i]]))
const latin = (s) => ([...s].every((c) => LOOKALIKE[c] || !/[\u0400-\u04ff]/.test(c)) ? s.replace(/[\u0400-\u04ff]/g, (c) => LOOKALIKE[c]) : s)
const clean = (s) => latin(s)
  .replace(/[\u2400-\u243f\u2500-\u25ff\ue000-\uf8ff\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u00ad\u0000-\u001f\u007f-\u009f]/g, '')
  .replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
const names = new Map()
for (const line of fs.readFileSync(path.join(src, 'lang.vromfs.bin_u/lang/units_weaponry.csv'), 'utf8').split('\n')) {
  const m = line.match(/^"((?:[^"]|"")*)";"((?:[^"]|"")*)"/)
  if (m) names.set(m[1].toLowerCase(), clean(m[2].replaceAll('""', '"')))
}
/** Must give the same text as weaponName in aircraft.mjs: the full name without "air-to-air missiles". tests/bvr.test.ts checks that both files agree. */
const missileName = (id) => {
  const full = names.get(`weapons/${id}`) || names.get(`weapons/${id.replace(/_default$/, '')}`) || names.get(`weapons/${id}/short`)
  return full?.replace(/( air-to-air)? missiles?/i, '')
}

// ---------------------------------------------------------------- missiles

function guidanceOf(r) {
  const g = r.guidance ?? {}
  if (g.radarSeeker) return g.radarSeeker.targetSignatureType === 'radarIntercept' ? undefined : g.radarSeeker.semiActive ? 'sarh' : 'arh'
  // The game's own rule for "all aspect" in weaponryInfo.nut: hot-engine band aside, 1 km or more from any side.
  if (g.opticalSeeker) return (g.opticalSeeker.rangeBand1 ?? 0) >= 1000 ? 'ir-all' : 'ir'
  return r.guidanceType || r.operated ? 'other' : undefined
}
/** The missile inside a launcher or rack file, or undefined. */
function missileIn(file, depth = 0) {
  const j = blk(file)
  if (!j || depth > 3) return
  const r = j.rocket
  if (isObj(r) && /^aam/.test(String(r.bulletType)) && guidanceOf(r)) return { id: path.posix.basename(file).toLowerCase().replace('.blk', ''), r, each: 1 }
  if (j.container && j.blk) {
    const inner = missileIn(list(j.blk)[0], depth + 1)
    return inner && { ...inner, each: j.bullets ?? list(j.emitter).length ?? 1 }
  }
}

/** Launch table entry for a shooter at Mach 0.9 and a target coming head on at Mach 0.9: [outer limit, inner "dogfight" limit], km. */
function table(r, altitude) {
  for (const t of Object.values(r.guidance ?? {})) {
    if (isObj(t) && t.altitude === altitude && t.rangeMax && t.rangeMaxDogfight) return [round(t.rangeMax[1] / 1000), round(t.rangeMaxDogfight[1] / 1000)]
  }
}
/** The game states Mach only. Speed of sound at sea level, m/s. */
const MACH = 340.3

function describe(name, r) {
  const g = r.guidance ?? {}
  const kind = guidanceOf(r)
  const s = g.radarSeeker
  const burn = ['timeFire', 'timeFire1', 'timeFire2'].reduce((n, k) => n + (r[k] || 0), 0)
  const stages = Object.keys(r).filter((k) => /^propulsion\d/.test(k)).reduce((n, k) => n + Object.values(r[k]).reduce((t, x) => t + (x?.time ?? 0), 0), 0)
  const datalink = !!(g.datalink ?? g.inertialGuidance?.datalink)
  const m = {
    name, guidance: kind,
    speed: r.machMax ? Math.round(r.machMax * MACH) : undefined,
    rangeKm: r.rangeMax ? r.rangeMax / 1000 : undefined,
    g: r.loadFactorMax || undefined,
    burn: burn || stages ? round(burn || stages) : undefined,
    activeKm: kind === 'arh' ? round(Math.min(g.lockDistance ?? Infinity, s.receiver.range) / 1000) : undefined,
    datalink: datalink || undefined,
  }
  const o = g.opticalSeeker
  const fact = {
    low: table(r, 1000), mid: table(r, 5000), high: table(r, 10000),
    loft: g.selfHomingAutopilot?.loftEnabled || undefined,
    inertial: !!(g.inertialNavigation || g.inertialGuidance) || undefined,
    // Without a speed gate the seeker cannot pick a target out of ground returns.
    doppler: s ? !!s.dopplerSpeed?.presents : undefined,
    // Height under which reflections off the ground spoil the seeker, m
    multipath: s?.multipathEffect?.flat()[2] || undefined,
    seekerKm: s ? s.receiver.range / 1000 : undefined,
    // Heat seekers: lock range from behind and from the front, km
    heatKm: o ? [(o.rangeBand0 ?? 0) / 1000, (o.rangeBand1 ?? 0) / 1000] : undefined,
    irccm: o ? !!(o.gateWidth && o.gateWidth < o.fov) || !!o.bandMaskToReject || undefined : undefined,
  }
  m.use = use(m, fact)
  return { m, fact }
}

/** One plain sentence from the numbers. */
function use(m, f) {
  const reach = f.mid
  const inner = reach && Math.round(reach[1])
  if (m.guidance === 'arh') {
    const how = m.datalink ? 'Your radar updates it on the way, then' : 'It flies to where the target should be, then'
    const size = !inner ? '' : inner >= 25 ? ` One of the longest reaches in the game: at 5,000 m height it works inside about ${inner} km against a jet that flies towards you.`
      : ` At 5,000 m height it works inside about ${inner} km against a jet that flies towards you.`
    return `${how} its own radar takes over about ${m.activeKm} km from the target, so you can turn away.${size}${m.g >= 45 ? ` It pulls ${m.g} g, so it is also strong close in.` : m.g <= 25 ? ` It pulls only ${m.g} g, so it suits targets that do not see it coming.` : ''}`
  }
  if (m.guidance === 'sarh') {
    const low = f.doppler ? '' : ' It loses a target that has ground behind it, so fire upwards.'
    const size = !inner ? '' : ` At 5,000 m height it works inside about ${inner} km against a jet that flies towards you.`
    return `It follows your radar, so keep the lock until it hits.${size}${m.datalink ? ' Your radar can correct its course on the way, so losing the lock for a moment matters less.' : ''}${low}${m.g <= 15 ? ` At ${m.g} g it misses anything that turns hard.` : ''}`
  }
  if (m.guidance === 'ir-all' || m.guidance === 'ir') {
    const [rear, front] = f.heatKm
    const aspect = m.guidance === 'ir-all'
      ? `Locks an engine from behind at about ${round(rear)} km and from the front at about ${round(front)} km.`
      : `Needs to see the hot exhaust, so fire it from behind. It locks at about ${round(rear)} km.`
    const pull = m.g >= 40 ? ` At ${m.g} g it is hard to out-turn.` : m.g <= 15 ? ` At ${m.g} g it only hits targets flying straight.` : ` It pulls ${m.g} g.`
    return `${aspect}${pull}${f.irccm ? ' Its seeker resists flares.' : ''}`
  }
  return 'You steer it yourself onto the target, so use it only on bombers and other targets that fly straight.'
}

// ---------------------------------------------------------------- aircraft

const shop = JSON.parse(fs.readFileSync(path.join(src, 'char.vromfs.bin_u/config/shop.blkx'), 'utf8'))
function* shopUnits(node) {
  for (const [k, v] of Object.entries(node)) {
    if (!isObj(v) && !Array.isArray(v)) continue
    if (isObj(v) && 'rank' in v) yield k
    else yield* shopUnits(v)
  }
}
const units = new Set()
for (const c of Object.values(shop)) for (const b of ['aviation', 'helicopters']) if (c[b]) for (const id of shopUnits(c[b])) units.add(id)

/** Missiles of one weapon list, as name -> count. */
function countWeapons(weapons, add) {
  for (const w of weapons) {
    if (!w?.blk) continue
    const hit = missileIn(w.blk)
    if (hit) add(hit, hit.each * (w.bullets && !blk(w.blk)?.container ? w.bullets : 1))
  }
}
const found = new Map() // name -> Map(file id -> rocket)
const unnamed = new Set()
function loadout(unit) {
  const load = {}
  const see = (hit, n, into) => {
    const name = missileName(hit.id)
    if (!name) return void unnamed.add(hit.id)
    if (!found.has(name)) found.set(name, new Map())
    found.get(name).set(hit.id, hit.r)
    into[name] = (into[name] ?? 0) + n
  }
  const merge = (into) => { for (const [k, n] of Object.entries(into)) load[k] = Math.max(load[k] ?? 0, n) }
  const slots = {}
  for (const s of list(unit.WeaponSlots?.WeaponSlot)) {
    const best = {}
    for (const p of list(s.WeaponPreset)) {
      const one = {}
      countWeapons(list(p.Weapon), (h, n) => see(h, n, one))
      for (const [k, n] of Object.entries(one)) best[k] = Math.max(best[k] ?? 0, n)
    }
    for (const [k, n] of Object.entries(best)) slots[k] = (slots[k] ?? 0) + n
  }
  merge(slots)
  if (!Object.keys(slots).length) for (const p of list(unit.weapon_presets?.preset)) {
    const one = {}
    countWeapons(list(blk(p.blk)?.Weapon), (h, n) => see(h, n, one))
    merge(one)
  }
  const common = {}
  countWeapons(list(unit.commonWeapons?.Weapon), (h, n) => see(h, n, common))
  merge(common)
  return load
}

/** Searches a radar's mode names, which the game shows on the scope. PD finds targets against the ground from any side, "PD HDN" only ones that close head on, MTI is an older moving-target filter. */
function radarOf(unit) {
  let best
  let irst = false
  let rwr = false
  // Some radars come in a pod on a weapon slot.
  const pods = list(unit.WeaponSlots?.WeaponSlot).flatMap((s) => list(s.WeaponPreset)).flatMap((w) => list(w.sensors?.sensor)).map((s) => ({ ...s, pod: true }))
  for (const s of [...list(unit.sensors?.sensor), ...pods]) {
    const j = blk(s.blk)
    if (!j || (s.pod && best && !best.pod)) continue
    if (j.type === 'rwr') rwr = true
    if (j.type !== 'radar') continue
    const modes = [...JSON.stringify(j).matchAll(/"setModeName":\{"name":"([^"]+)"/g)].map((x) => x[1]).filter((n) => !/GTM|SEA|ground_|standby/.test(n))
    if (modes.some((n) => /IRST/.test(n))) irst = true
    const km = Math.max(0, ...Object.entries(j.transivers ?? {}).filter(([k]) => !/irst/i.test(k)).map(([, t]) => t.range ?? 0)) / 1000
    const air = modes.filter((n) => !/IRST/.test(n))
    if (!km || !air.some((n) => /search|track|acquisition|ACM/i.test(n))) continue
    const look = air.some((n) => /^(PD|TWS) (search|track|acquisition)/.test(n)) ? 'all' : air.some((n) => /HDN/.test(n)) ? 'head-on' : air.some((n) => /MTI/.test(n)) ? 'mti' : 'none'
    const radar = { name: j.name, km: round(km), look, tws: air.some((n) => /TWS/.test(n)), ...(s.pod && { pod: true }) }
    if (!best || radar.km > best.km) best = radar
  }
  return { ...(best && { radar: best }), ...(irst && { irst }), rwr }
}

const aircraft = {}
const missing = []
for (const id of units) {
  const unit = blk(`gamedata/flightmodels/${id}.blk`)
  if (!unit) { missing.push(id); continue }
  const load = loadout(unit)
  if (Object.keys(load).length) aircraft[id] = { load, ...radarOf(unit) }
}

// ---------------------------------------------------------------- output

const missiles = {}
const facts = {}
/** Several files can share a name: stock copies, ejector rails, versions for one aircraft. The plain file has the shortest id. */
for (const name of [...found.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
  const [, r] = [...found.get(name)].sort((a, b) => a[0].length - b[0].length || a[0].localeCompare(b[0]))[0]
  const { m, fact } = describe(name, r)
  missiles[name] = m
  facts[name] = fact
}
const radarGuided = (n) => ['sarh', 'arh'].includes(missiles[n].guidance)
for (const id of Object.keys(aircraft)) if (!Object.keys(aircraft[id].load).some(radarGuided)) delete aircraft[id]

fs.writeFileSync(path.join(root, 'public/data/missiles.json'), JSON.stringify(missiles, null, 1))
fs.mkdirSync(path.join(root, 'src/bvr'), { recursive: true })
fs.writeFileSync(path.join(root, 'src/bvr/facts.json'), JSON.stringify({ missiles: facts, aircraft }))
const kinds = {}
for (const m of Object.values(missiles)) kinds[m.guidance] = (kinds[m.guidance] ?? 0) + 1
console.log({ units: units.size, missiles: Object.keys(missiles).length, kinds, withRadarMissile: Object.keys(aircraft).length, missing: missing.length, unnamed: [...unnamed] })
