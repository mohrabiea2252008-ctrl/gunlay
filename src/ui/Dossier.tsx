import type { TankStats } from '../types2'
import { n0 } from './geo'
import type { Photo } from './PhotoStage'

const three = (a?: [number, number, number]) => (a ? `${a.map((x) => n0(x)).join(' / ')} mm` : null)

/** The vehicle's figures beside a photograph, or beside its picture from the game when no free photograph exists. */
export function Dossier({ name, photo, art, composite, gun, stats }: { composite?: boolean; name: string; photo: Photo | undefined; art?: string | undefined; gun: string | undefined; stats: TankStats | undefined }) {
  const rows = ([
    ['Crew', stats?.crew ? String(stats.crew) : null],
    ['Weight', stats?.massT ? `${stats.massT.toFixed(1)} t` : null],
    ['Engine', stats?.powerHp ? `${n0(stats.powerHp)} hp` : null],
    ['Speed', stats?.speed ? `${n0(stats.speed)} km/h` : null],
    ['Reverse', stats?.reverse ? `${n0(stats.reverse)} km/h` : null],
    ['Main gun', gun ?? null],
    [composite ? 'Hull steel' : 'Hull', three(stats?.hull)],
    [composite ? 'Turret steel' : 'Turret', three(stats?.turret)],
    ['Turret turn', stats?.turretTraverse ? `${stats.turretTraverse.toFixed(1)}\u00b0/s` : null],
  ] as [string, string | null][]).filter((r): r is [string, string] => r[1] !== null)
  return (
    <div className="dossier">
      <figure className={photo ? undefined : 'game-art'}>
        {photo ? <img src={photo.file} width={photo.w} height={photo.h} alt={photo.shows} loading="lazy" decoding="async" />
          : art && <img src={art} width="1024" height="512" alt={`${name} in the game`} loading="lazy" decoding="async" />}
      </figure>
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
  )
}
