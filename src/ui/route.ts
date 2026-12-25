import { flushSync } from 'react-dom'
import { useEffect, useState } from 'react'
import { reducedMotion } from './motion'

export type Section = 'aim' | 'tanks' | 'air' | 'ships' | 'duel' | 'lineup' | 'maps' | 'guides'
export interface Route { section: Section; a?: string; b?: string }

const SECTIONS: Section[] = ['aim', 'tanks', 'air', 'ships', 'duel', 'lineup', 'maps', 'guides']

/** `#/tanks/<id>` opens a section. Anything else is an aiming link, which carries the whole shot. */
export function readRoute(): Route {
  const h = decodeURIComponent(location.hash.slice(1))
  if (!h.startsWith('/')) return { section: 'aim' }
  const [, s, a, b] = h.split('/')
  return SECTIONS.includes(s as Section) ? { section: s as Section, a: a || undefined, b: b || undefined } : { section: 'aim' }
}

export function useRoute(): [Route, (r: Route) => void] {
  const [route, setRoute] = useState(readRoute)
  useEffect(() => {
    const on = () => setRoute(readRoute())
    addEventListener('hashchange', on)
    addEventListener('popstate', on)
    return () => { removeEventListener('hashchange', on); removeEventListener('popstate', on) }
  }, [])
  const go = (r: Route) => {
    const from = readRoute()
    const path = `#/${[r.section, r.a, r.b].filter(Boolean).join('/')}`
    if (path === location.hash) return
    const set = () => { history.pushState(null, '', path); setRoute(r); if (from.section !== r.section) scrollTo(0, 0) }
    // Between sections the vehicle glides to its new place. Inside one, the stage has its own change.
    if (from.section === r.section || reducedMotion() || !document.startViewTransition) set()
    else document.startViewTransition(() => flushSync(set))
  }
  return [route, go]
}
