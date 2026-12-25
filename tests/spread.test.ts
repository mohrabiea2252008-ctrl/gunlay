import { describe, expect, it } from 'vitest'
import { spread } from '../src/ui/spread'

const least = (p: [number, number][]) => Math.min(...p.flatMap((a, i) => p.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))))
describe('map markers', () => {
  it('leaves markers alone that already have room', () => expect(spread([[0, 0], [40, 0]])).toEqual([[0, 0], [40, 0]]))
  it('parts a crowd, even on one and the same point', () => expect(least(spread([[5, 5], [5, 5], [5, 5], [9, 7], [20, 5], [12, 14]]))).toBeGreaterThan(25))
  it('keeps the order and does not change its input', () => { const p: [number, number][] = [[0, 0], [10, 0]]; const q = spread(p); expect(p[1]).toEqual([10, 0]); expect(q[0]![0]).toBeLessThan(q[1]![0]) })
})
