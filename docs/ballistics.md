# Ballistics

How `src/engine` computes a shot, where the numbers come from, and how far to trust them.

## Model

A shell is a point with constant-Cx quadratic drag, in still air:

    deceleration = rho * Cx * (pi/4 * d^2) * v^2 / (2 * m),   gravity = 9.81 m/s^2 down

`d` is `ballisticCaliber` when the game file has one (the rod, for APFSDS), otherwise `caliber`. The path is integrated with
fourth-order Runge-Kutta. Against a separate reference with 0.1 ms steps it is within 0.4 mm at 1500 m.

| Constant | Value | Source |
|---|---|---|
| rho | 1.225 kg/m^3 | DagorEngine `gamePhys/props/atmosphere.cpp` (`stdRo0`). Confirmed by the stat cards below |
| gravity | 9.81 m/s^2 | Same file (`_g`) |
| Cx when the file has none | 0.35 | Found in the game by two sight generators ([1], [2]). Confirmed below on six shells |
| Mil | 1/1000 rad | The unit in which the measured marks below agree |

Density does not change with height during a flight. The open part of DagorEngine shows projectiles being set up with a
single density (`setupWithKV(..., density)`). The code that moves them is not public.

**Range limit.** The round is deleted at `maxDistance`, taken as straight-line distance from the gun. Whether the game
measures it along the path instead is not known. It only matters for long, high shots.

**Unguided rockets.** Thrust acts along the launcher for the burn time, mass falls linearly, and speed is capped at `endSpeed`.
Drag is `CxK` times a factor that depends on Mach number. The game has such a curve (`useCxiMach` in `gameparams.blk`) but does
not publish it, so this uses a published fit to missile tables ([3]). With plain drag, six
artillery rockets (M-8, M-13, M-31, Wgr. 41, Type 75, Sturmtiger) reach 50 to 68 % of their `maxDistance`; with the fit, 86 to 94 %.

**Guided rounds** fly straight to the crosshair: no gravity, no holdover. Only the first motor stage is in our data, so the flight
time is too long for missiles with a sustainer.

## Sight setting

The sight setting for a shot is the flat-ground range with the same holdover above the line of sight. It has no value (`NaN`)
when only a high arc reaches the target. The offset between sight and barrel is ignored.

## Checks against War Thunder

**Speed at range: strong.** The unit pages on wiki.warthunder.com list penetration at 10 to 2000 m. Penetration depends only on
speed, so its fall gives the speed. For 25 shells from 75 to 122 mm, whose 10 m value also matches the game files, the model is
0.45 mm RMS off and 0.94 mm at worst. The cards are rounded to 1 mm. The drag implied by the 2000 m values is 0.999 times the
model's on average (0.981 to 1.015). Six of these shells state no Cx and fit 0.35.

| | 10 m | 100 | 500 | 1000 | 1500 | 2000 |
|---|---:|---:|---:|---:|---:|---:|
| BR-412D, wiki | 239 | 236 | 220 | 202 | 185 | 170 |
| BR-412D, model | 239 | 235 | 220 | 202 | 185 | 170 |
| BR-412, wiki | 218 | 212 | 189 | 164 | 142 | 123 |
| BR-412, model | 218 | 212 | 190 | 164 | 143 | 124 |

**Drop: good, on one shell.** Range marks for the BMP-1's PG-9, read off game screenshots ([1]), in mils:

| m | 200 | 400 | 600 | 800 | 1000 | 1200 | 1400 | 1600 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Game | 2.43 | 4.98 | 7.85 | 10.88 | 14.28 | 17.99 | 22.10 | 26.60 |
| Model | 2.32 | 4.87 | 7.68 | 10.76 | 14.15 | 17.90 | 22.02 | 26.58 |

That is 0.11 mil RMS, 0.17 at worst. The same author chose 0.35 by fitting these marks, so they test gravity and the shape of the
curve, not the 0.35 itself.

**Not checked.** No published flight times were found, nor any measurement of high arcs, mortars, steep slopes or rockets.

## Known limits

- **Cold and hot maps.** Players report that range marks shift between desert and winter maps. The engine has temperature-dependent
  density, but the per-map values are not in our data. Air 11 % denser (about -15 C) would add 0.3 mil to BR-412D at
  2000 m and 1.4 mil to PG-9 at 1600 m.
- **Rockets** are estimates. Those fired from rest sag at the muzzle, so close in a shorter range can need more elevation.
- **Dispersion, wind and vehicle motion** are not modelled.
- **The target** is an upright plane of the given height. Its length is ignored, so a plunging round that would land on the rear
  deck counts as over.

[1]: https://github.com/andrewandjelic/wt-ranging-sights
[2]: https://github.com/ShubbeLeontij/sightgenerator
[3]: https://github.com/FURRO404/WT_KNOWLEDGE_DOCS/blob/master/docs/06-ballistics-and-armor.md
