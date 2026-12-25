import { useEffect, useState } from 'react'
import type { Guide } from '../types2'
import { lessonFor } from '../content/lesson'
import { useJson } from '../data/more'
import type { Vehicle } from '../types'
import type { Armour, TankStats } from '../types2'
import { Scene } from './Scene'

/** Every guide file that exists in src/content. Each loads on its own, so one missing file never hides the rest. */
const files = import.meta.glob<{ default: unknown }>('../content/*.json')
const has = (...starts: string[]) => (g: Guide) => starts.some((x) => g.id.startsWith(x))
const special = has('bvr-', 'atgm-', 'pros-', 'air-pros-')
const GROUPS: { id: string; title: string; of: (g: Guide) => boolean }[] = [
  { id: 'start', title: 'Start here', of: (g) => g.branch === 'start' },
  { id: 'tanks', title: 'Tanks', of: (g) => g.branch === 'tanks' && !special(g) },
  { id: 'atgm', title: 'Guided missiles', of: has('atgm-') },
  { id: 'pros', title: 'Playing to win', of: has('pros-') },
  { id: 'air', title: 'Aircraft and helicopters', of: (g) => g.branch === 'air' && !special(g) },
  { id: 'air-pros', title: 'Air combat, advanced', of: has('air-pros-') },
  { id: 'bvr', title: 'Beyond visual range', of: has('bvr-') },
  { id: 'ships', title: 'Ships', of: (g) => g.branch === 'ships' },
]
let kept: Promise<Guide[]> | undefined
const isGuide = (g: unknown): g is Guide => !!g && Array.isArray((g as Guide).sections) && typeof (g as Guide).title === 'string'
const loadGuides = () => (kept ??= Promise.all(Object.values(files).map((f) => f().then((m) => (Array.isArray(m.default) ? m.default.filter(isGuide) : []), () => []))).then((x) => { const all = x.flat(); return GROUPS.flatMap((q) => all.filter(q.of)) }))

/** The opening picture is the lesson for the tank you have chosen, not a fixed one. */
export function Guides({ id, vehicle, onOpen }: { id: string | undefined; vehicle: Vehicle; onOpen: (id?: string) => void }) {
  const [all, setAll] = useState<Guide[] | null>(null)
  const stats = useJson<Record<string, TankStats>>('/data/tank-stats.json')?.[vehicle.id]
  const armour = useJson<Record<string, Armour>>('/data/armour.json')
  const lesson = stats && armour !== undefined ? lessonFor(vehicle, stats, armour?.[vehicle.id]) : null
  useEffect(() => { loadGuides().then(setAll) }, [])
  useEffect(() => { scrollTo(0, 0) }, [id])
  if (!all) return <main className="soon"><p>Opening the guides</p></main>
  const guide = all.find((g) => g.id === id)
  if (guide) return <Reading guide={guide} next={all[(all.indexOf(guide) + 1) % all.length]!} onOpen={onOpen} />
  return (
    <main className="guides">
      <header className="guides-lead">
        <div><h1 className="name">Guides</h1></div>
        {lesson && <div><Scene id={lesson.scene} title={lesson.title} /><p className="under"><strong>For your {vehicle.name}: {lesson.title.toLowerCase()}.</strong> {lesson.why}</p></div>}
      </header>
      <nav className="guides-jump" aria-label="Subjects">{GROUPS.filter((q) => all.some(q.of)).map((q) => <button key={q.id} type="button" className="quiet" onClick={() => document.getElementById(`g-${q.id}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}>{q.title}</button>)}</nav>
      {GROUPS.map(({ id: key, title, of }) => {
        const list = all.filter(of)
        return list.length > 0 && (
          <section key={key} id={`g-${key}`}>
            <div><h2>{title}</h2></div>
            <ul>{list.map((g) => <li key={g.id}><a href={`#/guides/${g.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); onOpen(g.id) }}><strong>{g.title}</strong><span>{g.summary}</span><small>{g.minutes} min</small></a></li>)}</ul>
          </section>
        )
      })}
    </main>
  )
}

function Reading({ guide: g, next, onOpen }: { guide: Guide; next: Guide; onOpen: (id?: string) => void }) {
  return (
    <main className="reading">
      <button type="button" className="quiet" onClick={() => onOpen()}>All guides</button>
      <h1 className="name long">{g.title}</h1>
      {g.sections.map((s) => (
        <section key={s.title} data-scene={s.scene ? '' : undefined}>
          <div>
            <h2>{s.title}</h2>
            {s.body.map((p) => <p key={p}>{p}</p>)}
            {s.steps && <ol className="steps">{s.steps.map((x) => <li key={x}>{x}</li>)}</ol>}
            {s.avoid && <p className="avoid">{s.avoid}</p>}
          </div>
          {s.scene && <Scene id={s.scene} />}
        </section>
      ))}
      <footer>
        <button type="button" className="primary" onClick={() => onOpen(next.id)}>Next: {next.title}</button>
      </footer>
    </main>
  )
}
