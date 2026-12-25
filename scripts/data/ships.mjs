// Builds public/data/ships.json from a War Thunder datamine checkout.
// Usage: node scripts/data/ships.mjs <datamine folder> [report.json]
//
// Files needed inside the folder:
//   aces.vromfs.bin_u/gamedata/units/ships/*.blkx and .../ships/weaponpresets/*.blkx
//   aces.vromfs.bin_u/gamedata/weapons/navalmodels_weapons/*.blkx
//   char.vromfs.bin_u/config/{shop,wpcost,unittags}.blkx
//   lang.vromfs.bin_u/lang/{units,units_weaponry}.csv
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const src = process.argv[2]
if (!src) throw new Error('usage: node scripts/data/ships.mjs <datamine folder> [report.json]')
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/data')
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(src, p), 'utf8'))
const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x])
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x)
const lowerKeys = (o) => new Map(Object.entries(o).map(([k, v]) => [k.toLowerCase(), v]))
const tenth = (x) => Math.round(x * 10) / 10

// ---------------------------------------------------------------- names (same cleaning as build.mjs)

const LOOKALIKE = Object.fromEntries([...'\u0410\u0412\u0421\u0415\u041d\u041a\u041c\u041e\u0420\u0422\u0425\u0430\u0435\u043e\u0440\u0441\u0443\u0445'].map((c, i) => [c, 'ABCEHKMOPTXaeopcyx'[i]]))
const latin = (s) => ([...s].every((c) => LOOKALIKE[c] || !/[\u0400-\u04ff]/.test(c)) ? s.replace(/[\u0400-\u04ff]/g, (c) => LOOKALIKE[c]) : s)
const clean = (s) => latin(s)
  .replace(/[\u2400-\u243f\u2500-\u25ff\ue000-\uf8ff\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u00ad\u0000-\u001f\u007f-\u009f]/g, '')
  .replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ').trim()
function readLang(file) {
  const m = new Map()
  for (const line of fs.readFileSync(path.join(src, 'lang.vromfs.bin_u/lang', file), 'utf8').split('\n')) {
    const x = line.match(/^"((?:[^"]|"")*)";"((?:[^"]|"")*)"/)
    if (x) m.set(x[1].toLowerCase(), clean(x[2].replaceAll('""', '"')))
  }
  return m
}

const unitNames = readLang('units.csv')
const weaponNames = readLang('units_weaponry.csv')
const shop = readJson('char.vromfs.bin_u/config/shop.blkx')
const wpcost = lowerKeys(readJson('char.vromfs.bin_u/config/wpcost.blkx'))
const unitTags = lowerKeys(readJson('char.vromfs.bin_u/config/unittags.blkx'))

function* shopUnits(node) {
  for (const [k, v] of Object.entries(node)) {
    if (!isObj(v) && !Array.isArray(v)) continue
    if (isObj(v) && 'rank' in v) yield [k, v]
    else yield* shopUnits(v)
  }
}

// ---------------------------------------------------------------- one ship

const CLASS = [
  ['type_submarine', 'submarine'], ['type_battleship', 'battleship'], ['type_battlecruiser', 'battleship'],
  ['type_heavy_cruiser', 'cruiser'], ['type_light_cruiser', 'cruiser'], ['type_frigate', 'frigate'],
  ['type_destroyer', 'destroyer'], ['type_barge', 'other'], ['type_boat', 'boat'],
]
const ROLE = { primary: 'main', secondary: 'secondary', machinegun: 'aa', rockets: 'secondary' }
const battleRating = (r) => Math.round((r / 3 + 1) * 10) / 10

const weaponCache = new Map()
function weaponOf(blk) {
  const id = blk.toLowerCase().replace(/\.blk$/, '').split('/').at(-1)
  if (!weaponCache.has(id)) {
    const raw = readJson(`aces.vromfs.bin_u/gamedata/weapons/navalmodels_weapons/${id}.blkx`)
    // The default round, or the first ammunition set when the file has no default.
    const round = [raw, ...Object.values(raw).filter(isObj)].flatMap((n) => [...list(n.bullet), ...list(n.rocket)]).find((b) => b?.caliber > 0)
    const name = weaponNames.get(`weapons/${id}`)
    if (!round || !name) throw new Error(`${id}: no ${round ? 'name' : 'calibre'}`)
    weaponCache.set(id, { id, name, calibre: tenth(round.caliber * 1000) })
  }
  return weaponCache.get(id)
}

/** Reload the shop card gives for an aced crew, s. Belt-fed guns: time to change the belt. */
function reloads(cost) {
  const m = new Map()
  for (const [k, v] of Object.entries(cost)) {
    const x = k.match(/^ship(?:Main|Aux|AntiAir)CaliberReloadTime_(.+)$/)
    if (x) m.set(x[1].toLowerCase(), v)
  }
  return m
}

/** Every mount in the file is one barrel. Barrels of the same gun in the same role are added up, whatever turret they sit in. */
function gunsOf(unit, cost) {
  const time = reloads(cost)
  const guns = []
  for (const m of list(unit.commonWeapons?.Weapon)) {
    if (m.dummy || !ROLE[m.triggerGroup]) continue
    const w = weaponOf(m.blk)
    const reload = time.get(w.id)
    const g = { name: w.name, count: 1, calibre: w.calibre, ...(reload > 0 && { reload: reload < 1 ? Math.round(reload * 100) / 100 : tenth(reload) }), role: ROLE[m.triggerGroup] }
    const same = guns.find((x) => x.name === g.name && x.role === g.role && x.calibre === g.calibre && x.reload === g.reload)
    if (same) same.count++
    else guns.push(g)
  }
  const order = ['main', 'secondary', 'aa']
  return guns.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || b.calibre - a.calibre)
}

const presetWeapons = (unit) => list(unit.weapon_presets?.preset).map((p) => list(readJson(`aces.vromfs.bin_u/${p.blk.toLowerCase()}x`).Weapon))
const hasDepthCharges = (unit) => [list(unit.commonWeapons?.Weapon), ...presetWeapons(unit)].flat().some((w) => !w.dummy && /depth_?charge/i.test(w.blk ?? ''))

/** Torpedoes on board with the largest torpedo load, reloads included. */
function torpedoesOf(unit) {
  const load = (weapons) => weapons.filter((w) => /\/torpedoes\//i.test(w.blk ?? '')).reduce((n, w) => n + (w.bullets ?? 1), 0)
  return load(list(unit.commonWeapons?.Weapon)) + Math.max(0, ...presetWeapons(unit).map(load))
}

const ships = []
const extra = new Map()
const excluded = {}
for (const [country, tree] of Object.entries(shop)) {
  for (const branch of ['ships', 'boats']) {
    for (const [rawId, entry] of shopUnits(tree[branch] ?? {})) {
      const id = rawId.toLowerCase()
      const cost = wpcost.get(id)
      const { tags = {}, Shop: card = {} } = unitTags.get(id) ?? {}
      const why = !cost ? 'no economy entry' : cost.isPresentInShop === false ? 'event copy' : /_(race|event|tutorial)$/.test(id) ? 'minigame, event or tutorial copy' : ''
      if (why) { (excluded[why] ??= []).push(id); continue }
      const unit = readJson(`aces.vromfs.bin_u/gamedata/units/ships/${id}.blkx`)
      const s = {
        id,
        name: unitNames.get(`${id}_shop`) || unitNames.get(`${id}_1`) || unitNames.get(`${id}_0`) || id,
        nation: country.replace('country_', ''),
        br: { ab: battleRating(cost.economicRankArcade), rb: battleRating(cost.economicRankHistorical), sb: battleRating(cost.economicRankSimulation) },
      }
      if (cost.costGold > 0 || cost.gift || entry.gift || entry.marketplaceItemdefId) s.premium = true
      s.cls = CLASS.find(([t]) => tags[t])?.[1] ?? 'other'
      if (cost.crewTotalCount > 0) s.crew = cost.crewTotalCount
      if (card.displacement > 0) s.massT = card.displacement < 1e5 ? tenth(card.displacement / 1000) : Math.round(card.displacement / 1000)
      if (card.maxSpeed > 0) s.speed = Math.round(card.maxSpeed * 3.6)
      // The game labels the three numbers "traverse / side / deck" and cuts off decimals.
      const [, belt, deck] = card.armorThicknessCitadel ?? []
      if (belt >= 1) s.belt = Math.floor(belt)
      if (deck >= 1) s.deck = Math.floor(deck)
      s.guns = gunsOf(unit, cost)
      const torpedoes = torpedoesOf(unit)
      if (torpedoes) s.torpedoes = torpedoes
      ships.push(s)
      const main = list(unit.commonWeapons?.Weapon).filter((m) => m.triggerGroup === 'primary' && m.speedYaw > 0)
      const up = list(unit.commonWeapons?.Weapon).filter((m) => m.triggerGroup === 'primary' && m.limits?.pitch).map((m) => Math.max(...m.limits.pitch))
      extra.set(id, {
        turretFront: card.armorThicknessTurretMainCaliber?.[0],
        traverse: main.length ? Math.min(...main.map((m) => m.speedYaw)) : undefined,
        elevation: up.length ? Math.max(...up) : undefined,
        rounds: Math.max(...list(unit.commonWeapons?.Weapon).filter((m) => m.triggerGroup === 'primary').map((m) => m.bullets ?? 0)) || undefined,
        depthCharges: hasDepthCharges(unit),
      })
    }
  }
}

// Short names repeat inside a tree. Use the long name for those, as build.mjs does.
for (const group of Map.groupBy(ships, (s) => `${s.nation}|${s.name}`).values()) {
  if (group.length < 2) continue
  const long = group.map((s) => unitNames.get(`${s.id}_0`))
  if (new Set(long).size === group.length && long.every(Boolean)) group.forEach((s, i) => (s.name = long[i]))
  else group.slice(1).forEach((s, i) => (s.name += s.premium ? ' (premium)' : ` (${i + 2})`))
}

// ---------------------------------------------------------------- strengths and weaknesses

/*
 * Many ships have no belt or deck value in their card, large ones too. That is missing data and never read as "no armour".
 * Each measure is compared with every other ship within 1.0 realistic battle rating that has the measure, 'typical' being their median.
 * A ship is ranked by the share of them it beats, ties counted half. Better than typical is a possible strength, worse a possible weakness.
 * Measures that beat (or trail) four fifths of the field count, furthest from the middle first: three, and a fourth from nine tenths.
 * With fewer than two, the list is filled in this order: the next measures at least 5 % off typical, plain facts (has torpedoes, has no belt), the rest.
 */
const mainGun = (s) => s.guns.find((g) => g.role === 'main')
const sum = (gs) => gs.reduce((a, g) => a + g.count, 0)
const n = (x) => (x >= 1000 ? Math.round(x).toLocaleString('en-GB') : String(x >= 20 ? Math.round(x) : tenth(x)))
/** "60 km/h (typical 52)" */
const than = (v, m, unit = '') => `${n(v)}${unit} (typical ${n(m)})`
const torps = (v) => `${n(v)} torpedo${v === 1 ? '' : 'es'}`
const MEASURES = [
  { key: 'speed', of: (s) => s.speed, good: (v, m) => `Fast: ${than(v, m, ' km/h')}`, bad: (v, m) => `Slow: ${than(v, m, ' km/h')}` },
  { key: 'crew', of: (s) => s.crew, good: (v, m) => `Large crew: ${than(v, m)}`, bad: (v, m) => `Small crew: ${than(v, m)}` },
  { key: 'belt', of: (s) => s.belt, good: (v, m) => m < 1 ? `Belt armour of ${n(v)} mm` : `Thick belt armour: ${than(v, m, ' mm')}`, bad: (v, m) => (v ? `Thin belt armour: ${than(v, m, ' mm')}` : 'No belt armour') },
  { key: 'deck', of: (s) => s.deck, good: (v, m) => m < 1 ? `Deck armour of ${n(v)} mm` : `Thick deck armour: ${than(v, m, ' mm')}`, bad: (v, m) => (v ? `Thin deck armour: ${than(v, m, ' mm')}` : 'No deck armour') },
  { key: 'turret', of: (s) => extra.get(s.id).turretFront, good: (v, m) => `Thick main turret front: ${than(v, m, ' mm')}`, bad: (v, m) => `Thin main turret front: ${than(v, m, ' mm')}` },
  { key: 'traverse', of: (s) => extra.get(s.id).traverse, good: (v, m) => `Main guns turn quickly: ${than(v, m, '°/s')}`, bad: (v, m) => `Main guns turn slowly: ${than(v, m, '°/s')}` },
  { key: 'elevation', of: (s) => extra.get(s.id).elevation, good: (v, m) => `High gun elevation: ${than(v, m, '°')}`, bad: (v, m) => `Low gun elevation: ${than(v, m, '°')}` },
  { key: 'calibre', of: (s) => mainGun(s).calibre, good: (v, m) => `Large main guns: ${than(v, m, ' mm')}`, bad: (v, m) => `Small main guns: ${than(v, m, ' mm')}` },
  { key: 'count', of: (s) => sum(s.guns.filter((g) => g.role === 'main' && g.calibre === mainGun(s).calibre)), good: (v, m) => `Many main gun barrels: ${than(v, m)}`, bad: (v, m) => `Few main gun barrels: ${than(v, m)}` },
  { key: 'reload', less: true, of: (s) => mainGun(s).reload, good: (v, m) => `Quick main gun reload: ${than(v, m, ' s')}`, bad: (v, m) => `Slow main gun reload: ${than(v, m, ' s')}` },
  { key: 'rounds', of: (s) => extra.get(s.id).rounds, good: (v, m) => `Many rounds per main gun: ${than(v, m)}`, bad: (v, m) => `Few rounds per main gun: ${than(v, m)}` },
  { key: 'light', of: (s) => sum(s.guns.filter((g) => g.calibre <= 40)), good: (v, m) => `Many guns up to 40 mm: ${than(v, m)}`, bad: (v, m) => (v ? `Few guns up to 40 mm: ${than(v, m)}` : 'No guns up to 40 mm') },
  { key: 'torpedoes', of: (s) => s.torpedoes ?? 0, good: (v, m) => (m ? `Many torpedoes: ${than(v, m)}` : `Carries ${torps(v)}`), bad: (v, m) => (v ? `Few torpedoes: ${than(v, m)}` : 'No torpedoes'), plainGood: (v) => v > 0 && `Carries ${torps(v)}`, plainBad: (v) => !v && 'No torpedoes' },
  { key: 'depth charges', of: (s) => (extra.get(s.id).depthCharges ? 1 : 0), good: () => 'Carries depth charges', bad: () => 'No depth charges', plainGood: (v) => v && 'Carries depth charges', plainBad: (v) => !v && 'No depth charges' },
]
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }

function judge(s) {
  const near = ships.filter((x) => x !== s && Math.abs(x.br.rb - s.br.rb) < 1.05)
  const found = []
  for (const m of MEASURES) {
    const v = m.of(s)
    const field = near.map(m.of).filter((x) => x !== undefined)
    if (v === undefined || field.length < 10) continue
    const mid = median(field)
    const sign = m.less ? -1 : 1
    const beaten = field.reduce((a, x) => a + (x === v ? 0.5 : (v - x) * sign > 0 ? 1 : 0), 0) / field.length
    // A value that reads the same as the typical one says nothing by itself.
    const level = v === mid || n(v) === n(mid)
    found.push({ m, v, mid, beaten, off: level ? 0 : Math.abs(v - mid) / Math.max(v, mid), good: (v - mid) * sign > 0 })
  }
  const pick = (good) => {
    const edge = (f) => (good ? f.beaten : 1 - f.beaten)
    const rows = found.filter((f) => f.off && f.good === good).sort((a, b) => edge(b) - edge(a))
    const say = (f) => (good ? f.m.good : f.m.bad)(f.v, f.mid)
    const lines = new Set(rows.filter((f) => f.off >= 0.05 && edge(f) >= 0.8).filter((f, i) => i < 3 || (i === 3 && edge(f) >= 0.9)).map(say))
    const spare = [
      ...rows.filter((f) => f.off >= 0.05).map(say),
      ...found.map((f) => (good ? f.m.plainGood : f.m.plainBad)?.(f.v)).filter((x) => x && !(rows.some((f) => say(f).includes(x)))),
      ...rows.map(say),
    ]
    for (const line of spare) if (lines.size < 2) lines.add(line)
    return [...lines]
  }
  return { strengths: pick(true), weaknesses: pick(false) }
}
for (const s of ships) Object.assign(s, judge(s))
ships.sort((a, b) => (a.id < b.id ? -1 : 1))

// ---------------------------------------------------------------- write

const file = path.join(out, 'ships.json')
fs.writeFileSync(`${file}.tmp`, JSON.stringify(ships))
fs.renameSync(`${file}.tmp`, file)

const tally = (f) => Object.fromEntries([...Map.groupBy(ships, f)].map(([k, v]) => [k, v.length]))
const report = {
  ships: ships.length, bytes: fs.statSync(file).size, nations: tally((s) => s.nation), classes: tally((s) => s.cls), excluded,
  without: Object.fromEntries(['crew', 'massT', 'speed', 'belt', 'deck', 'torpedoes'].map((k) => [k, ships.filter((s) => s[k] === undefined).length])),
  gunsWithoutReload: ships.flatMap((s) => s.guns.filter((g) => !g.reload).map((g) => `${s.id}: ${g.name}`)),
  shortLists: ships.filter((s) => s.strengths.length < 2 || s.weaknesses.length < 2).map((s) => `${s.id} ${s.strengths.length}/${s.weaknesses.length}`),
}
if (process.argv[3]) fs.writeFileSync(process.argv[3], JSON.stringify(report, null, 1))
console.log(report)
