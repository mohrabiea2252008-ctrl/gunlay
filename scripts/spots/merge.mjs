// Joins public/data/spots/*.json into public/data/spots.json.
//
//   node scripts/spots/merge.mjs [plans.json]
//
// Every position belongs to one version of its map (layouts.json). What players describe comes first. Computed positions only
// fill the gaps: they must see a zone or a spawn exit from where they stand, be reachable without driving in the open for long,
// have ground to back off to, and only the best few of each side are kept. plans.json is routes.json for all the computed ones.
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
const dir = 'public/data/spots'
const read = (f) => JSON.parse(readFileSync(f, 'utf8'))
const maps = new Map(read('public/data/maps.json').map((m) => [m.id, m]))
const layouts = read('public/data/layouts.json')
const plans = read(process.argv[2] ?? `${dir}/plans.json`)
const files = readdirSync(dir).filter((f) => /^(players-\d+|terrain)\.json$/.test(f)).sort()
// Places players told us to change, and grid squares whose middle is a rock: place.py works out where a tank can stand.
const ground = read(`${dir}/ground.json`)
const all = files.flatMap((f) => read(`${dir}/${f}`)).filter((s) => !/wardevops|thunderspots/i.test(s.source?.url ?? ''))
// The winter maps are the same ground with the same zones, so what players say about the summer one holds there too.
for (const winter of maps.keys()) {
  const summer = winter.replace(/_snow$/, ''), a = layouts[winter], b = layouts[summer]
  if (winter === summer || !a || !b || a.length !== b.length || !a.every((v, i) => v.zones.every((z, j) => b[i].zones[j] && Math.hypot(z.at[0] - b[i].zones[j].at[0], z.at[1] - b[i].zones[j].at[1]) < 60))) continue
  all.push(...all.filter((s) => s.map === summer && s.origin === 'player').map((s) => ({ ...s, map: winter })))
}
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const within = (v, p, room = 0) => p[0] >= v.sw[0] - room && p[0] <= v.ne[0] + room && p[1] >= v.sw[1] - room && p[1] <= v.ne[1] + room
const nearest = (v, p) => v.zones.map((z) => ({ name: z.name, d: gap(z.at, p) })).sort((a, b) => a.d - b.d)[0] ?? { name: '', d: 0 }
const capital = (t) => t && t[0].toUpperCase() + t.slice(1)
/** The page already says which version of the map this is, so the note does not repeat it. */
const VERSION = /^(?:On|In) (?:the )?(?:(?:small|smaller|large|larger|town|park|rail yard|Polar Base|fields)(?: town| fields)? (?:layout|version|map)|Fields of Normandy|Sands of Sinai)(?: \([^)]*\))?(?: at high battle ratings)?, /
const SWAPS = [
  [/You catch tanks on their likely way to (\w+) at about (\d+) m\. The enemy spawn cannot see you\./, 'Tanks driving to $1 pass about $2 m from here, and the enemy spawn can’t see you.'],
  [/You catch tanks on their likely way to (\w+) at about (\d+) m\./, 'Tanks driving to $1 pass about $2 m from here.'],
  [/You cover the likely way out of the enemy spawn towards (\w+) from about (\d+) m\./, 'You’re looking at the way out of the enemy spawn towards $1, about $2 m away.'],
  [/^You see (about \d+%|all) of/, 'You can see $1 of'], [/The ground hides the lowest ([\d.]+) m of your tank\./, 'The ground covers the bottom $1 m of your tank.'],
  [/^(?:Fields of Normandy|Sands of Sinai|Large) layout(?: with 3 km sides)?, (southern|northern|western|eastern) (?:team|side)\. /, (_, t) => `Best for the ${t} team. `],
  [/^(?:Fields of Normandy|Sands of Sinai|Large) layout(?: with 3 km sides)?\. /, ''],
  ['From the southern team on Sands of Sinai, this square has', 'If you start in the south, this square has'],
  ['With a long-range gun on the Sands of Sinai layout, use', 'With a long-range gun, use'], ['On the large version (European Province) the windmills', 'The windmills'], ['Stay as the anchor if your team dies early on the points.', 'If your team dies early on the points, stay and hold this side.'],
  [' The exact line round the station is our reading of the tip.', ''], [' The tip was written for the summer map, which has the same points.', ''],
  ['The tip predates the 2025 rework, but the raised ground is still on the map.', 'The map was reworked in 2025, but the raised ground is still there.'],
  ['The page describes the map before its 2026 rework.', 'The map was reworked in 2026, so it may look a bit different now.'],
  ['The tip gives only this area, so pick your own bank and exit.', 'Pick your own bank and your own way out.'],
  [' The exact place inside the square is yours to find.', ' Drive round the square a bit to find the best place.'],
  ['This was the best area for the south in the replays counted.', 'This is where the southern team scored best.'], [/ in the replays counted/g, ''],
  ['In one count of 111 replays this was the best first position for the north, at about 800 points per first life.', 'Over 111 replays this was the best first position for the north, at about 800 points per first life.'],
  ['The follow-up once your team holds B and C.', 'Go here once your team holds B and C.'],
  ['A second-phase spot when your team is ahead.', 'Go here later in the match, when your team is ahead.'],
  ['It opens a second angle on them. The west edge is yours to watch, because team-mates tend to forget it.', 'You get a second angle on them. Watch the west edge too, because team-mates tend to forget it.'],
  ['A gamble to reach, at about even odds.', 'Getting there is a gamble. You make it about half the time.'],
  ['Three directions to watch: ahead for flankers, right for tanks leaving C, left for tanks leaving B.', 'You have to watch three sides here: ahead for flankers, right for tanks leaving C and left for tanks leaving B.'],
  ['A support position. You stop', 'From here you stop'], ['Easy shooting, but open ground to your front makes it poor for attacking.', 'It’s easy to shoot from, but the ground in front is open, so don’t push from here.'],
]
const SHORT = [[/\b([Dd])o not\b/g, '$1on’t'], [/\b([Dd])oes not\b/g, '$1oesn’t'], [/\b([Cc])annot\b/g, '$1an’t'], [/\b([Ii])s not\b/g, '$1sn’t'], [/\b([Aa])re not\b/g, '$1ren’t'], [/\b([Ww])ill not\b/g, '$1on’t'],
  [/\b([Ii])t is(?= [a-z])/g, '$1t’s'], [/\b([Yy])ou are(?= [a-z])/g, '$1ou’re'], [/\b([Tt])here is(?= [a-z])/g, '$1here’s']]
/** Counts taken from someone's own statistics stay with them. */
const COUNTED = /\breplays\b|averaged about \d|per cent of the team|points per first life/
const plain = (t) => [...SWAPS, ...SHORT].reduce((s, [a, b]) => s.replace(a, b), capital(t.replace(VERSION, '').split(/(?<=[.!?]) (?=[A-Z])/).filter((x) => !COUNTED.test(x)).join(' ')))
const heading = (t) => t.replace(/ on the (?:large|small|fields|town|park|big) (?:layout|map|version)$/, '')

/** The versions a position belongs to. */
function versions(s) {
  const list = layouts[s.map] ?? []
  if (list.length < 2) return [undefined]
  if (s.layout) return list.filter((v) => v.mission === s.layout || v.key === s.layout).map((v) => v.key)
  const text = `${s.title} ${s.note}`
  const named = list.find((v) => v.game && text.includes(v.game))
  if (named) return [named.key]
  const size = /\b(?:small|smaller)\b[^.]*\b(?:version|map|layout)\b/i.test(text) ? 'small' : /\b(?:large|larger|big|bigger|full)\b[^.]*\b(?:version|map|layout)\b/i.test(text) ? 'big' : ''
  const letters = [...text.matchAll(/\b([ABC])\b/g)].map((m) => m[1])
  const fits = list.filter((v) => within(v, s.at) && (!size || v.key.startsWith(size)) && (!letters.length || letters.includes(nearest(v, s.at).name)))
  const use = fits.length ? fits : [...list].filter((v) => within(v, s.at, 60)).sort((a, b) => nearest(a, s.at).d - nearest(b, s.at).d).slice(0, 1)
  return use.map((v) => v.key)
}

/** Whether a look goes to this side's own spawn, or straight back towards it. */
function homeward(v, side, at, p) {
  const own = v.spawns.filter((x) => x.side === side).map((x) => x.at), foe = v.spawns.filter((x) => x.side !== side).map((x) => x.at)
  if (!own.length || !foe.length) return false
  const near = Math.min(...own.map((a) => gap(a, p)))
  if (near < 300 && near < Math.min(...foe.map((a) => gap(a, p)))) return true
  const turn = (a) => { const d = Math.abs(Math.atan2(a[1] - at[1], a[0] - at[0]) - Math.atan2(p[1] - at[1], p[0] - at[0])) * 180 / Math.PI; return d > 180 ? 360 - d : d }
  return Math.min(...own.map(turn)) < 30 && Math.min(...foe.map(turn)) > 60 && Math.min(...v.zones.map((z) => gap(z.at, p))) > 150
}

/** Off the ground a tank can drive on, so routes.py finds no way there. */
const UNREACHED = new Set(['avg_japan:2355,1950', 'avg_korea_lake:1725,524', 'avg_ireland:1010,573', 'avg_sector_montmedy:-3720,2350', 'avg_sector_montmedy_snow:-3720,2350'])
/** The video a note comes from. Once its places are read off the minimap, the older notes from it that only name a grid square go. */
const video = (s) => /[?&]v=([\w-]{11})/.exec(s.source?.url ?? '')?.[1]
const watched = new Set(all.filter((s) => s.seen).map((s) => `${s.map}:${video(s)}`))
const dropped = new Map(), drop = (why) => dropped.set(why, (dropped.get(why) ?? 0) + 1)
const kept = []
for (const raw of all.filter((s) => s.origin === 'player').sort((a, b) => Number(!!b.drawn) - Number(!!a.drawn) || Number(!!b.checked) - Number(!!a.checked) || Number(!!b.marked) - Number(!!a.marked) || Number(!!b.seen) - Number(!!a.seen) || Number(!!(b.flank ?? b.beat)) - Number(!!(a.flank ?? a.beat)))) {
  const m = maps.get(raw.map)
  if (!m || !within(m, raw.at)) { drop('outside the map'); continue }
  if (UNREACHED.has(`${raw.map}:${Math.round(raw.at[0])},${Math.round(raw.at[1])}`)) { drop('no way there'); continue }
  if (!raw.drawn && !raw.marked && !/^https:\/\//.test(raw.source?.url ?? '')) { drop('no source'); continue }
  // The maps were rebuilt since: a note from before 2022 may describe ground that is gone.
  if ((raw.source?.date ?? '9') < '2022') { drop('before 2022'); continue }
  const { layout: _, fixed, marked, ...s } = raw, at = versions(raw)
  if (!s.side) delete s.side
  if (!s.seen && !fixed && !marked && s.precision > 60 && watched.has(`${s.map}:${video(s)}`)) { drop('read off the video instead'); continue }
  if (!raw.drawn) {
    const to = ground[`${s.map}:${Math.round(s.at[0])},${Math.round(s.at[1])}`]
    if (to === null) { drop('no way there'); continue }
    if (to) s.at = to
  }
  if (!at.length) { drop('in no version of the map'); continue }
  for (const layout of at) {
    const o = { ...s, ...(layout ? { layout } : {}) }, v = (layouts[s.map] ?? []).find((x) => (x.key ?? undefined) === layout)
    if (!s.drawn && s.looks && v) {
      // Nobody guards his own spawn. A position both teams could have belongs to the one that looks away from home.
      const bad = [1, 2].filter((side) => homeward(v, side, s.at, s.looks))
      if (s.side && bad.includes(s.side)) { if (s.kind === 'spawn-watch') o.side = 3 - s.side; else delete o.looks } else if (!s.side && bad.length === 1) o.side = 3 - bad[0]
    }
    if (!s.drawn && kept.some((k) => k.map === s.map && k.layout === layout && gap(k.at, s.at) < (k.seen && !s.seen && s.precision > 60 ? 130 : !k.side || !o.side || k.side === o.side ? 90 : 60))) { drop('said twice'); continue }
    kept.push(o)
  }
}

const WORTH = { 'hull-down': 0.5, overwatch: 0.35, ambush: 0.3, flank: 0.3, 'spawn-watch': 0.1, brawl: 0 }
const groups = new Map()
for (const s of all.filter((q) => q.origin === 'terrain')) {
  const [, mission, rest] = /^In ([^,]+), (.+)$/s.exec(s.note) ?? []
  const layout = mission && (layouts[s.map] ?? []).find((v) => v.mission === mission)?.key
  const p = plans[`${s.map}${layout && plans[`${s.map}~${layout}:${Math.round(s.at[0])},${Math.round(s.at[1])}:${s.kind}`] ? `~${layout}` : ''}:${Math.round(s.at[0])},${Math.round(s.at[1])}:${s.kind}`]
  if (!p) { drop('no way there'); continue }
  const w = p.ways.find((q) => q.side === s.side) ?? p.ways[0]
  const share = w.open / Math.max(w.m, 1)
  if (!p.covers.length && !p.exits.length) { drop('sees no zone and no spawn exit'); continue }
  if (share > 0.45) { drop('the way there is open'); continue }
  if (!p.back || p.back.m > 60) { drop('nowhere to back off'); continue }
  if (p.range < 120 || p.range > 1700) { drop('too close or too far'); continue }
  const score = (p.covers.length ? 0 : -1) + (p.covers.length ? 0.6 + Math.min(p.covers.length - 1, 1) * 0.35 : 0) + WORTH[s.kind] - share * 1.2 - p.counter.length * 0.12 - w.m / 6000 - p.back.m / 150 - Math.abs(p.range - 600) / 2500
  const id = `${s.map}~${layout ?? ''}~${s.side}`
  if (!groups.has(id)) groups.set(id, [])
  groups.get(id).push({ s: { ...s, note: rest ? capital(rest) : s.note, ...(layout ? { layout } : {}) }, score })
}
for (const list of groups.values()) {
  const { map, layout, side } = list[0].s
  const told = kept.filter((k) => k.map === map && k.layout === layout && k.origin === 'player')
  // What players use is worth more than what we can work out, so computed ones only stand in where a side has next to nothing.
  const room = 2 - told.filter((k) => !k.side || k.side === side).length
  const mine = []
  for (const { s, score } of list.sort((a, b) => b.score - a.score)) {
    if (ground[`${s.map}:${Math.round(s.at[0])},${Math.round(s.at[1])}`] !== undefined) { drop('no way there'); continue }
    // One that only watches a spawn exit is there to fill a side with nothing better.
    if (mine.length >= room || (score < -0.4 && mine.length >= 2)) { drop('better ones kept'); continue }
    if (mine.filter((k) => k.kind === s.kind).length >= 2 || kept.some((k) => k.map === map && k.layout === layout && gap(k.at, s.at) < 170)) { drop('same place as another'); continue }
    mine.push(s); kept.push(s)
  }
}
// review.json: someone looked at the source of every position again. Only what held up stays, with the corrections.
if (existsSync(`${dir}/review.json`)) {
  const review = read(`${dir}/review.json`), spot = (s, map) => `${map}${s.layout ? `~${s.layout}` : ''}:${s.at.map((v) => Math.floor(v + 0.5)).join()}:${s.kind}`
  const checked = kept.splice(0).sort((a, b) => Number(!!b.drawn) - Number(!!a.drawn) || Number(!!b.checked) - Number(!!a.checked))
  for (const s of checked) {
    // `checked`: found after the review, with its source opened, a way there and the gun pointing the right way.
    if (s.drawn || s.checked) { delete s.checked; kept.push(s); continue }
    const r = review[spot(s, s.map)] ?? review[spot(s, s.map.replace(/_snow$/, ''))]
    if (r?.verdict !== 'real' && r?.verdict !== 'fix') { drop(r ? `review: ${r.verdict}` : 'not reviewed'); continue }
    const { verdict: _, why: __, ...change } = r, o = { ...s, ...change }
    if (change.at) { const to = ground[`${s.map}:${change.at.map((v) => Math.round(v)).join()}`]; if (to === null) { drop('no way there'); continue } if (to) o.at = to; o.precision = Math.min(o.precision, 25) }
    if (o.side === null) delete o.side
    if (kept.some((k) => k.map === o.map && k.layout === o.layout && gap(k.at, o.at) < (!k.side || !o.side || k.side === o.side ? 60 : 40))) { drop('said twice'); continue }
    kept.push(o)
  }
}
kept.sort((a, b) => a.map.localeCompare(b.map) || (a.layout ?? '').localeCompare(b.layout ?? '') || Number(!!b.drawn) - Number(!!a.drawn) || Number(!!b.seen) - Number(!!a.seen) || Number(b.origin === 'player') - Number(a.origin === 'player'))
writeFileSync('public/data/spots.json.tmp', JSON.stringify(kept.map((s) => ({ ...s, title: heading(s.title), note: plain(s.note), ...(s.flank ? { flank: plain(s.flank) } : {}), ...(s.beat ? { beat: plain(s.beat) } : {}) })))); renameSync('public/data/spots.json.tmp', 'public/data/spots.json')
const count = {}
for (const s of kept) count[`${s.map}~${s.layout ?? ''}`] = (count[`${s.map}~${s.layout ?? ''}`] ?? 0) + 1
console.log(`${kept.length} positions on ${new Set(kept.map((s) => s.map)).size} maps in ${Object.keys(count).length} versions; ${kept.filter((s) => s.origin === 'player').length} from players`)
console.log('left out:', Object.fromEntries(dropped)); console.log(Object.entries(count).map(([k, n]) => `${k.replace(/^\w\w\wg?_/, '')} ${n}`).join(', '))
