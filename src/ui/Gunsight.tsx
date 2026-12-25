import { reducedMotion } from './motion'

interface Props {
  /** How far the round falls from the aim point with the sight as set, mil. Positive means the sight is set too high. */
  errorMil: number
  range: number
  targetHeight: number
  milPerDeg: number
}

/** What the gunner sees: the target sits where the round will pass, so a centred target is a hit. */
export function Gunsight({ errorMil, range, targetHeight, milPerDeg }: Props) {
  const tall = Math.atan2(targetHeight, Math.max(range, 1)) * (180 / Math.PI) * milPerDeg
  // Field of view follows the size of the error, in fixed magnification steps like a real sight.
  const need = Math.max(Math.abs(errorMil) * 1.35, tall * 1.6, 2.5)
  const field = [2.5, 5, 10, 20, 40, 80, 160, 320, 640].find((f) => f >= need) ?? 1280
  const k = 88 / field
  const step = field / 5
  const size = Math.max(tall * k, 3)
  const y = Math.max(Math.min(errorMil * k, 96), -96)
  return (
    <svg className="gunsight" viewBox="-100 -100 200 200" role="img"
      aria-label={Math.abs(errorMil) < tall / 2 ? 'Gunsight view: the target is centred' : `Gunsight view: the round passes ${Math.abs(errorMil).toFixed(1)} mil ${errorMil > 0 ? 'above' : 'below'} the target`}>
      <defs>
        <clipPath id="glass"><circle r="96" /></clipPath>
      </defs>
      <circle className="glass" r="96" />
      <g clipPath="url(#glass)">
        <g className="scene" style={{ transform: `translateY(${y}px)`, transition: reducedMotion() ? 'none' : undefined }}>
          <rect className="ground" x="-160" y={size / 2} width="320" height="400" />
          <g transform={`scale(${size / 24})`}>
            <path className="silhouette" d="M-31 12h62l4-6-3-5H17l-3-10-6-3H-9l-5 4H-46v2.4h32L-17 1h-14l-6 5Z" />
          </g>
        </g>
      </g>
      <g className="reticle">
        <path d="M-96 0H-18M18 0H96" /><path className="chevron" d="M-6 10 0 0 6 10" />
        {[1, 2, 3, 4].map((i) => (
          <g key={i} transform={`translate(0 ${i * step * k})`}>
            <path d={i % 2 ? 'M-5 0H5' : 'M-10 0H10'} />
            {i % 2 === 0 && <text x="16" y="7">{Number((i * step).toFixed(1))}</text>}
          </g>
        ))}
      </g>
      <circle className="bezel" r="96" />
    </svg>
  )
}
