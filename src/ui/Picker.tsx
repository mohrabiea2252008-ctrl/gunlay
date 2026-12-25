import { Search, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { BattleMap } from '../types'
import { plain } from './Garage'
import { lift, m } from './geo'

export function Sheet({ open, title, wide, onClose, children }: { open: boolean; title: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      // Ready to type at once, except on touch, where it would throw the keyboard over the list.
      if (matchMedia('(hover: hover)').matches) d.querySelector<HTMLInputElement>('.search input')?.focus()
    }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} className={wide ? 'sheet wide' : 'sheet'} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      {open && (
        <div className="sheet-body">
          <header><h2>{title}</h2><button type="button" className="icon" aria-label="Close" onClick={onClose}><X /></button></header>
          {children}
        </div>
      )}
    </dialog>
  )
}

export function MapPicker({ maps, current, onPick }: { maps: BattleMap[]; current: string; onPick: (m: BattleMap) => void }) {
  const [q, setQ] = useState('')
  // Some maps are better known by their file name: Fire Arc is Kursk.
  const found = maps.filter((x) => plain(`${x.name} ${x.id.slice(4)}`).includes(plain(q)))
  return (
    <>
      <div className="filters">
        <label className="search"><Search aria-hidden="true" />
          <input type="text" placeholder="Search" aria-label="Search maps" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
      </div>
      <div className="map-grid">
        {found.map((x) => (
          <button type="button" key={x.id} className={x.id === current ? 'map-card current' : 'map-card'} aria-pressed={x.id === current} onClick={() => onPick(x)}>
            <img src={x.thumb} alt="" width="256" height="256" loading="lazy" decoding="async" style={{ filter: lift(x.id) }} />
            <span>{x.name}</span><small>{m(x.ne[0] - x.sw[0])} across</small>
          </button>
        ))}
        {found.length === 0 && <p className="empty">No map matches that name</p>}
      </div>
    </>
  )
}
