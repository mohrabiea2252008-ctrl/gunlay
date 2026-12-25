// Takes positions read off gameplay videos into public/data/spots/players-9.json.
//
//   node scripts/spots/footage.mjs <folder with one json per player>
//
// Each entry names the video and the second. Left out: a wrong map or version, a place outside the battle area, a video
// before 2022, a side that is not 1 or 2, a look at its own feet, and the same place seen twice.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const [folder] = process.argv.slice(2)
const layouts = JSON.parse(readFileSync('public/data/layouts.json', 'utf8'))
const KINDS = new Set(['hull-down', 'overwatch', 'ambush', 'flank', 'spawn-watch', 'brawl'])
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), out = [], bad = []
for (const file of readdirSync(folder).filter((f) => f.endsWith('.json')).sort()) for (const s of JSON.parse(readFileSync(`${folder}/${file}`, 'utf8'))) {
  const say = (why) => bad.push(`${file} ${s.map}${s.layout ? `~${s.layout}` : ''} ${s.at}: ${why}`)
  const list = layouts[s.map], keyed = list?.filter((v) => v.key).length > 1
  const v = list?.find((x) => (keyed ? x.key === s.layout : true))
  if (!v) { say('no such map or version'); continue }
  const inside = (p, room) => p[0] >= v.sw[0] - room && p[0] <= v.ne[0] + room && p[1] >= v.sw[1] - room && p[1] <= v.ne[1] + room
  if (!inside(s.at, 0)) { say('outside the battle area'); continue }
  if (!KINDS.has(s.kind) || !s.title || !s.note || !/^https:\/\/www\.youtube\.com\/watch\?v=/.test(s.source?.url ?? '')) { say('incomplete'); continue }
  if (!(s.source.date >= '2022')) { say(`date ${s.source.date}`); continue }
  // Two points fit many places, so a match on two only does not say where the tank stood.
  if (/two-point match/i.test(s.evidence ?? '')) { say('place not certain'); continue }
  if (/still rolling|tank rolling/i.test(s.evidence ?? '')) { say('only drove past'); continue }
  if (![1, 2].includes(s.side)) { say('no side'); continue }
  const near = out.find((o) => o.map === s.map && o.layout === (keyed ? s.layout : undefined) && gap(o.at, s.at) < 60)
  if (near) { say(`same place as ${near.title}`); if (near.side && near.side !== s.side) delete near.side; continue }
  const looks = s.looks && inside(s.looks, 200) && gap(s.looks, s.at) > 60 ? s.looks.map(Math.round) : undefined
  out.push({ map: s.map, ...(keyed ? { layout: s.layout } : {}), at: s.at.map(Math.round), precision: 30, kind: s.kind, title: s.title.replace(/\.$/, ''), note: s.note, ...(looks ? { looks } : {}), side: s.side, origin: 'player', seen: true, source: s.source })
}
writeFileSync('public/data/spots/players-9.json', `[\n${out.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`)
console.log(`${out.length} positions from video, ${bad.length} left out`); for (const b of bad) console.log(' ', b)
