// Joins the reviewers' verdicts into public/data/spots/review.json, which merge.mjs applies.
//
//   node scripts/spots/review.mjs <folder with part*.json and verdict*.json>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
const dir = process.argv[2], read = (f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'))
const maps = JSON.parse(readFileSync('public/data/maps.json', 'utf8')), layouts = JSON.parse(readFileSync('public/data/layouts.json', 'utf8'))
const out = {}, count = {}, wrong = []
for (const f of readdirSync(dir).filter((x) => /^part\d+\.json$/.test(x)).sort()) {
  const name = f.replace('part', 'verdict'), said = new Map((existsSync(`${dir}/${name}`) ? read(name) : []).map((v) => [v.key, v]))
  for (const p of read(f)) {
    const v = said.get(p.key)
    if (!v) { count.missing = (count.missing ?? 0) + 1; continue }
    said.delete(p.key)
    const [id, key] = p.key.split(':')[0].split('~'), lay = (layouts[id] ?? []).find((x) => (x.key ?? undefined) === key), r = { verdict: v.verdict, why: v.why }
    if (!['real', 'fix', 'drop', 'open'].includes(v.verdict) || !v.why) { wrong.push(`${p.key}: no clear verdict`); continue }
    if (v.verdict === 'fix') for (const k of ['at', 'side', 'looks', 'title', 'note', 'source']) if (v[k] !== undefined && !(k !== 'side' && v[k] === null)) r[k] = v[k]
    for (const k of ['at', 'looks']) if (r[k] && lay && !(r[k][0] >= lay.sw[0] - 20 && r[k][0] <= lay.ne[0] + 20 && r[k][1] >= lay.sw[1] - 20 && r[k][1] <= lay.ne[1] + 20)) { wrong.push(`${p.key}: ${k} ${r[k]} is outside the battle area`); delete r[k] }
    if (r.source && !/^https:\/\//.test(r.source.url ?? '')) { wrong.push(`${p.key}: source has no address`); delete r.source }
    if (!maps.some((m) => m.id === id)) wrong.push(`${p.key}: no such map`)
    out[p.key] = r; const k = `${p.basis} ${v.verdict}`; count[k] = (count[k] ?? 0) + 1
  }
  for (const k of said.keys()) wrong.push(`${name}: ${k} is not in the list`)
}
if (!process.argv.includes('--look')) writeFileSync('public/data/spots/review.json', `${JSON.stringify(out, null, 1)}\n`)
console.log(count); for (const w of wrong) console.log(' ', w)
