import { useCallback, useEffect, useRef } from 'react'
import { createFx, type Fx } from '../fx'

/** One effects canvas for the whole window, made when the screen opens. */
export function useFx() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const live = useRef<Fx | null>(null)
  useEffect(() => {
    if (!canvas.current) return
    const f = createFx(canvas.current)
    live.current = f
    addEventListener('resize', f.resize)
    return () => { removeEventListener('resize', f.resize); live.current = null; f.destroy() }
  }, [])
  const fx = useCallback(() => live.current, [])
  return { canvas, fx }
}
