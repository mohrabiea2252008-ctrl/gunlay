import { useState } from 'react'
import { type Pool, belongs } from '../content/tips'
import { Scene } from './Scene'

export interface Tip { text: string; scene: string }

/** Advice you can watch. Picking a tip plays the drawing that shows it. */
export function Tips({ tips: all, name, pool }: { tips: Tip[]; name: string; pool: Pool }) {
  const tips = all.filter((t) => belongs(pool, t))
  const [now, setNow] = useState(0)
  const at = Math.min(now, tips.length - 1)
  const tip = tips[at]
  if (!tip) return null
  return (
    <div className="tips ops">
      <ol role="listbox" aria-label={name}>
        {tips.map((t, i) => (
          <li key={t.text} role="option" aria-selected={i === at} tabIndex={0} onClick={() => setNow(i)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setNow(i) }
              const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : -1
              if (to >= 0 && to < tips.length) { e.preventDefault(); setNow(to); (e.currentTarget.parentElement?.children[to] as HTMLElement).focus() }
            }}>{t.text}</li>
        ))}
      </ol>
      <Scene id={tip.scene} title={tip.text} />
    </div>
  )
}
