const MODES = [['rb', 'RB', 'Realistic'], ['ab', 'AB', 'Arcade'], ['sb', 'SB', 'Simulator']] as const

/** The realistic battle rating first, the other two modes beside it. */
export function Ratings({ br }: { br: { ab: number; rb: number; sb: number } }) {
  return (
    <dl className="ratings" aria-label="Battle ratings">
      {MODES.map(([k, short, long]) => <div key={k}><dt><abbr title={`${long} battles`}>{short}</abbr></dt><dd>{br[k].toFixed(1)}</dd></div>)}
    </dl>
  )
}
