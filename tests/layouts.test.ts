import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

type Point = [number, number]
interface Version { key: string | null; name: string; sw: Point; ne: Point; zones: { name: string; at: Point }[]; thumb?: string }
const read = (f: string) => JSON.parse(readFileSync(`public/data/${f}`, 'utf8'))
const layouts: Record<string, Version[]> = read('layouts.json')
const spots: { map: string; layout?: string; at: Point; title: string; note: string }[] = read('spots.json')
const inside = (v: Version, p: Point, room = 60) => p[0] >= v.sw[0] - room && p[0] <= v.ne[0] + room && p[1] >= v.sw[1] - room && p[1] <= v.ne[1] + room

describe('maps with more than one version', () => {
  const many = Object.entries(layouts).filter(([, v]) => v.length > 1)
  it('have a big and a small one with their own ground', () => {
    expect(many.length).toBeGreaterThan(20)
    for (const [id, list] of many) {
      expect(new Set(list.map((v) => v.key)).size, id).toBe(list.length)
      const size = (k: string) => { const v = list.find((x) => x.key?.startsWith(k)); return v && v.ne[0] - v.sw[0] }
      if (size('big')) expect(size('big')!, id).toBeGreaterThan(size('small')!)
      for (const v of list) if (v.thumb) expect(existsSync(`public${v.thumb}`), v.thumb).toBe(true)
    }
  })
  it('keep their positions apart', () => {
    for (const s of spots) {
      const list = layouts[s.map] ?? []
      if (list.length < 2) { expect(s.layout, s.title).toBeUndefined(); continue }
      const v = list.find((x) => x.key === s.layout)
      expect(v, `${s.map} ${s.title}`).toBeDefined()
      expect(inside(v!, s.at), `${s.map}~${s.layout} ${s.title}`).toBe(true)
    }
  })
  it('do not repeat the version in the note', () => {
    expect(spots.filter((s) => /\b(small|large|town|fields) (layout|version)\b/i.test(`${s.title} ${s.note}`)).map((s) => s.note)).toEqual([])
  })
})
