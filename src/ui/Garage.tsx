import { Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useSize } from './useSize'
import { paintOf } from './paint'

export interface Entry { id: string; name: string; nation: string; br: number; cls: string; img: string; rare?: boolean }

export const NATIONS: Record<string, string> = {
  usa: 'USA', germany: 'Germany', ussr: 'USSR', britain: 'Great Britain', japan: 'Japan',
  china: 'China', italy: 'Italy', france: 'France', sweden: 'Sweden', israel: 'Israel',
}
/** Lower case, no accents or punctuation, so "pzkpfw iv" finds "Pz.Kpfw. IV". */
export const plain = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const CELL = 156
const HEAD = 40

/** Every vehicle with its picture, by battle rating. Only what is on screen exists in the page. */
export function Garage({ entries, current, classes, onPick }: { entries: Entry[]; current: string; classes: Record<string, string>; onPick: (e: Entry) => void }) {
  const [q, setQ] = useState('')
  const [nation, setNation] = useState(() => entries.find((e) => e.id === current)?.nation ?? '')
  const [cls, setCls] = useState('')
  const [active, setActive] = useState(-1)
  const [top, setTop] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const [w, h] = useSize(list)
  const index = useMemo(() => entries.map((e) => ({ e, key: `${plain(e.name)} ${plain(e.id)}` })), [entries])

  const found = useMemo(() => {
    const words = q.split(/\s+/).map(plain).filter(Boolean)
    const joined = plain(q)
    // Typing a name searches every nation, so a rare vehicle is found without knowing whose it is.
    return index
      .filter(({ e, key }) => (joined || !nation || e.nation === nation) && (!cls || e.cls === cls) && (!joined || key.includes(joined) || words.every((x) => key.includes(x))))
      .map(({ e }) => e)
      .sort((a, b) => (joined ? Number(plain(b.name).startsWith(joined)) - Number(plain(a.name).startsWith(joined)) : 0) || a.br - b.br || a.name.localeCompare(b.name))
  }, [index, q, nation, cls])

  const cols = Math.max(Math.floor(w / 196), 2)
  const { rows, height, spot } = useMemo(() => {
    const out: { y: number; h: number; br?: number; items?: { e: Entry; n: number }[] }[] = []
    const at: number[] = []
    let y = 0
    let i = 0
    while (i < found.length) {
      const br = found[i]!.br
      let j = i
      while (j < found.length && (plain(q) ? true : found[j]!.br === br)) j++
      if (!plain(q)) { out.push({ y, h: HEAD, br }); y += HEAD }
      for (let k = i; k < j; k += cols) {
        const items = found.slice(k, Math.min(k + cols, j)).map((e, n) => ({ e, n: k + n }))
        items.forEach((x) => { at[x.n] = y })
        out.push({ y, h: CELL, items })
        y += CELL
      }
      i = j
    }
    return { rows: out, height: y, spot: at }
  }, [found, cols, q])

  // Opens at the vehicle in use, so its neighbours are in view.
  const placed = useRef('')
  useEffect(() => {
    const el = list.current
    if (!el || !w) return
    const key = `${q}|${nation}|${cls}`
    if (placed.current === key) return
    placed.current = key
    const n = found.findIndex((e) => e.id === current)
    setActive(q ? 0 : n)
    el.scrollTop = !q && n >= 0 ? Math.max((spot[n] ?? 0) - h / 2 + CELL / 2, 0) : 0
  }, [w, h, q, nation, cls, found, spot, current])

  const key = (e: KeyboardEvent) => {
    const d = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols } as Record<string, number>)[e.key]
    if (d && (Math.abs(d) > 1 || !q)) {
      e.preventDefault()
      const n = Math.min(Math.max(active + d, 0), found.length - 1)
      setActive(n)
      const y = spot[n] ?? 0
      const el = list.current
      if (el && y < el.scrollTop + HEAD) el.scrollTo({ top: y - HEAD })
      else if (el && y + CELL > el.scrollTop + h) el.scrollTo({ top: y + CELL - h })
    } else if (e.key === 'Enter' && found[active]) { e.preventDefault(); onPick(found[active]!) }
  }

  const nations = useMemo(() => Object.keys(NATIONS).filter((n) => entries.some((e) => e.nation === n)), [entries])
  const seen = rows.filter((r) => r.y + r.h > top - 320 && r.y < top + h + 320)
  return (
    <div className="garage">
      <div className="filters">
        <label className="search"><Search aria-hidden="true" />
          <input type="text" placeholder="Search" aria-label="Search every nation" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} autoComplete="off" spellCheck={false} />
        </label>
        <select aria-label="Type" value={cls} onChange={(e) => setCls(e.target.value)}>
          <option value="">All types</option>
          {Object.entries(classes).filter(([k]) => entries.some((e) => e.cls === k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="nations" role="radiogroup" aria-label="Nation" data-off={q ? '' : undefined}>
        {['', ...nations].map((n) => (
          <label key={n || 'all'} className={n === nation ? 'on' : undefined}>
            <input type="radio" name="nation" checked={n === nation} onChange={() => setNation(n)} />
            {n && <i style={{ background: paintOf(n) }} />}{n ? NATIONS[n] : 'All'}
          </label>
        ))}
      </div>
      <div className="bays" ref={list} onScroll={(e) => setTop(e.currentTarget.scrollTop)} onKeyDown={key} aria-label={`${found.length} vehicles`} role="listbox" tabIndex={0}>
        <div style={{ height }}>
          {seen.map((r) => r.items
            ? (
              <div key={r.items[0]!.e.id} className="bay-row" style={{ transform: `translateY(${r.y}px)`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                {r.items.map(({ e, n }) => (
                  <div key={e.id} role="option" aria-selected={e.id === current} className={`bay${n === active ? ' active' : ''}${e.id === current ? ' current' : ''}`}
                    onPointerMove={() => n !== active && setActive(n)} onClick={() => onPick(e)}>
                    <img src={e.img} alt="" width="512" height="256" loading="lazy" decoding="async" />
                    <span>{e.name}</span>{plain(q) !== '' && <small>{NATIONS[e.nation]}, {e.br.toFixed(1)}</small>}
                  </div>
                ))}
              </div>)
            : <h3 key={`br${r.br}`} className="bay-head" style={{ transform: `translateY(${r.y}px)` }}>{r.br!.toFixed(1)}</h3>)}
        </div>
        {found.length === 0 && <p className="empty">No vehicle matches. Check the spelling, or choose all types.</p>}
      </div>
    </div>
  )
}
