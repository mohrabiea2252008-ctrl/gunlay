import { useEffect, useRef, useState } from 'react'

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const ease = (t: number) => 1 - (1 - t) ** 3

/** Eases a displayed number towards its value, so a changed figure rolls instead of jumping. */
export function useTween(value: number, ms = 260): number {
  const [shown, setShown] = useState(value)
  const current = useRef(value)
  useEffect(() => {
    if (!Number.isFinite(value) || !Number.isFinite(current.current) || reducedMotion()) {
      current.current = value
      setShown(value)
      return
    }
    const from = current.current
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const p = Math.min((now - t0) / ms, 1)
      current.current = from + (value - from) * ease(p)
      setShown(current.current)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, ms])
  return shown
}

/** Runs 0 to 1 over `ms` each time `key` changes to a new non-null value. */
export function useProgress(key: number | null, ms: number): number {
  const [run, setRun] = useState<{ key: number | null; p: number }>({ key: null, p: 1 })
  useEffect(() => {
    if (key === null) return
    const setP = (p: number) => setRun({ key, p })
    if (reducedMotion()) {
      setP(1)
      return
    }
    setP(0)
    const t0 = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const v = Math.min((now - t0) / ms, 1)
      setP(v)
      if (v < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [key, ms])
  // A new key counts as started at once, not one frame later.
  return key !== null && run.key !== key ? 0 : run.p
}
