import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { sceneById } from '../src/ascii'
import type { Guide } from '../src/types2'
const read = <T,>(f: string): T => JSON.parse(readFileSync(f, 'utf8'))
const guides = read<Guide[]>('src/content/voices.json')
const notes = read<Record<string, { notes: { for: string; text: string[] }[]; source: { url: string; site: string; date: string } }>>('public/data/map-notes.json')
const ids = { ground: read<{ id: string }[]>('public/data/maps.json'), air: read<{ id: string }[]>('public/data/air-maps.json'), naval: read<{ id: string }[]>('public/data/naval-maps.json') }
it('keeps every player guide whole', () => {
  const others = ['start', 'tanks', 'air', 'air-pros', 'ships', 'pros', 'bvr', 'atgm'].flatMap((f) => read<Guide[]>(`src/content/${f}.json`)).map((g) => g.id)
  for (const g of ['start', 'tanks', 'air', 'air-pros', 'ships', 'pros', 'bvr', 'atgm'].flatMap((f) => read<Guide[]>(`src/content/${f}.json`))) for (const s of g.sections) if (s.scene) expect(sceneById(s.scene), `${g.id} ${s.scene}`).toBeTruthy()
  for (const g of guides) {
    expect(others, g.id).not.toContain(g.id)
    expect(g.sections.every((x) => x.body.join('').length > 0), g.id).toBe(true)
    for (const s of g.sections) if (s.scene) expect(sceneById(s.scene), `${g.id} ${s.scene}`).toBeTruthy()
  }
})
it('puts player notes on maps that exist', () => {
  for (const [key, n] of Object.entries(notes)) {
    const [kind, id] = key.split(':') as [keyof typeof ids, string]
    expect(ids[kind].some((m) => m.id === id), key).toBe(true)
    expect(n.source.url).toMatch(/^https:/)
    expect(JSON.stringify(n.notes)).not.toMatch(/[!\u2014]/)
  }
})
