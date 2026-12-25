import { useEffect, useState } from 'react'

const kept = new Map<string, Promise<unknown>>()
/** Fetches a data file once per visit. */
export function loadJson<T>(path: string): Promise<T> {
  let p = kept.get(path)
  if (!p) {
    p = fetch(path).then((r) => { if (!r.ok) throw new Error(`${path} returned ${r.status}`); return r.json() })
    p.catch(() => kept.delete(path))
    kept.set(path, p)
  }
  return p as Promise<T>
}
/** undefined while loading, null when the file is not there. */
export function useJson<T>(path: string | null): T | null | undefined {
  const [state, set] = useState<{ path: string | null; value: T | null } | undefined>()
  useEffect(() => {
    if (!path) return
    let live = true
    loadJson<T>(path).then((value) => { if (live) set({ path, value }) }, () => { if (live) set({ path, value: null }) })
    return () => { live = false }
  }, [path])
  return state && state.path === path ? state.value : undefined
}
