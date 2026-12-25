/** Fights the same duel many times in every situation off the main thread, so the page never stutters. */
import { survey } from './engine'
import type { ScenarioId, SimInput, Survey } from './types'

/** `first` is the number of the fight to start from. With `slice` the answer comes in parts of that many fights. */
export interface Ask { input: Omit<SimInput, 'seed' | 'scenario'>; scenarios: ScenarioId[]; runs: number; first?: number; slice?: number }
export interface Answer extends Survey { scenario: ScenarioId; /** Fights past the first hundred, which only look for rare wins */ extra: boolean; last: boolean }
addEventListener('message', (e: MessageEvent<Ask>) => {
  const { input, scenarios, runs, first = 0, slice = runs } = e.data
  for (const scenario of scenarios) for (let i = 0; i < runs; i += slice) postMessage({ scenario, ...survey({ ...input, scenario }, slice, first + i), extra: first > 0, last: i + slice >= runs } satisfies Answer)
})
