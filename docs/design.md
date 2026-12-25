# Gunlay: War Thunder fire-control calculator

**Why.** A player picks a battle map, vehicle and shell, marks their own position and the target, and gets the range,
bearing, gun elevation and sight correction, then fires and sees whether the round hits.

**Scope.** Every ground vehicle players can use, every shell each can load, every ground battle map.
**Non-goals.** It never reads the running game, its memory, or port 8111. Everything is placed by hand.

**Approach.** Static Vite + React + TypeScript site on Vercel. Data is built once from public datamine files and the
local install, then shipped as JSON and WebP. No server, no accounts, no database. (A server was rejected: nothing changes
between game patches. Drawing maps by hand was rejected: the real minimaps come with exact world coordinates.)

**Contract.** `src/types.ts`. Outputs: `public/data/{vehicles,weapons,maps}.json`, `public/maps/<id>.webp`,
`public/maps/<id>.thumb.webp`, `public/height/<id>.bin`.

**Engine API** (`src/engine/index.ts`)
- `simulate(shell, elevationDeg, opts?) -> Trajectory` with `points: {t,x,y,v}[]`
- `solve(shell, {range, dh, pitch?}) -> Solution` low arc and, when it exists, high arc; `status` ok | out-of-range | gun-limit
- `rangeTable(shell, max, step)` elevation, time of flight, impact speed, drop, mils
- `fire(shell, {gunElevationDeg, range, dh, targetHeight, terrain?}) -> ShotResult` hit | short | over | blocked, with
  the miss in metres and the correction to apply
- `penAt(shell, range)`

**Honesty.** Anything estimated is labelled as estimated in the interface. Nothing is invented to fill a gap.
