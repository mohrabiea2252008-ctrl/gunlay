/** Tanks seen from above, sized from what the game files say about each vehicle. */
import type { Vehicle, Weapon } from '../types'
import type { TankStats } from '../types2'
import type { Art } from './art'
import { RAD, clamp, type Pt } from './math'

export interface Top {
  /** Metres. The files hold no dimensions, so these are estimated from the mass. */
  length: number
  width: number
  /** False for guns that sit in the hull */
  turret: boolean
  wheels: boolean
  /** Metres from the turret ring to the muzzle. 0 for missile launchers. */
  barrel: number
  barrels: 1 | 2
}
export const PLAIN_TOP: Top = { length: 6.2, width: 3.4, turret: true, wheels: false, barrel: 5, barrels: 1 }

const FIXED = /stug|stuh|jagdpanther|jgdpz|jagdpanzer|panzerjager|sturmmorser|sturmpanzer|dickermax|emil|_l70|elefant|ferdinand|vt_1|zrinyi|semovente_(l40|m4[123])|ho_(ni|ro|ri)|na_to|ikv_(72|103)|_sav_|pvkv|stormpjas|udes_33|strv_103|3_inch_gun|tortoise|alecto|valentine|_t28|_t95|asu_|isu_|kv_7|object_(268|120)|_su_(5_|57|76m|85|100|122|152)|foch|sau40|marder_iii|hummel|m56_scorpion|m3_75mm_gmc|zis_30/
const WHEELS = /b1_|centauro|rooikat|amx_10rc|type_16|puma|sdkfz_(222|231|232|234)|btr|ztl|ptl|_ba_|boxer|stryker|m1128|m1134|lav_|_aml|ebr|amd_|eland|ratel|m8_greyhound|_m8$|g6_|daimler|humber|staghound|t17|t18e2|pandur|patria|vbci|vcac|lynx_cc|r3_t106|fiat_66|lancia|panhard/

export function topOf(v: Pick<Vehicle, 'id' | 'cls' | 'guns'>, stats?: Pick<TankStats, 'massT'>, weapons?: Record<string, Weapon>): Top {
  const mass = clamp(stats?.massT ?? 30, 2, 190), wheels = WHEELS.test(v.id)
  const main = v.guns.find((g) => g.role === 'main') ?? v.guns[0], w = main && weapons?.[main.weapon]
  let barrel = PLAIN_TOP.barrel
  if (w) {
    // A gun's length follows from its calibre and how fast its rounds leave it.
    const cal = Math.max(0, ...w.shells.map((s) => s.caliber)), speed = Math.max(0, ...w.shells.map((s) => s.v0))
    barrel = (w.kind === 'atgm' || w.kind === 'rocket') ? 0 : clamp(cal * clamp(speed / 16, 14, 52) + 0.7, 2, 6.9)
  }
  return { length: 2.35 * mass ** 0.25 * (wheels ? 1.2 : 1), width: 1.32 * mass ** 0.25, turret: !FIXED.test(v.id), wheels, barrel, barrels: v.cls === 'spaa' ? 2 : 1 }
}

const grey = (v: number) => { const n = Math.round(v * 255); return `rgb(${n},${n},${n})` }

/** Drawn bold on purpose: on the field a tank is only some twenty characters long. */
export function topArt(id: string, top: Top): Art {
  const { turret, wheels, barrels } = top, L = top.length / 2, W = top.width / 2, pivot: Pt = [turret ? L * 0.02 : L * 0.45, 0], reach = Math.max(top.barrel, 1.2), R = Math.max(L, reach + pivot[0]) + 0.4
  return {
    id: `top-${id}`, box: [-R, R, R, -R], radius: R, half: [L, W], pivot, muzzle: [pivot[0] + reach, 0], bold: true,
    draw: (g, p) => {
      const rect = (x: number, y: number, w: number, h: number, v: number) => { g.fillStyle = grey(v); g.fillRect(x, y, w, h) }
      const shape = (pts: Pt[], v: number, edge = 0.05) => {
        g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath()
        g.fillStyle = grey(v); g.fill(); g.strokeStyle = grey(edge); g.lineWidth = 0.16; g.stroke()
      }
      const belt = W * 0.34, roll = (p.roll ?? 0) * 4
      for (const s of [-1, 1]) {
        if (wheels) for (const u of [-0.74, -0.26, 0.26, 0.74]) rect(L * u - L * 0.15, s > 0 ? W - belt : -W, L * 0.3, belt, 0.9)
        else {
          rect(-L, s > 0 ? W - belt : -W, L * 2, belt, 0.3)
          g.strokeStyle = grey(0.82); g.lineWidth = belt * 0.9; g.setLineDash([0.72, 0.56]); g.lineDashOffset = -(roll % 1.28)
          g.beginPath(); g.moveTo(-L, s * (W - belt / 2)); g.lineTo(L, s * (W - belt / 2)); g.stroke(); g.setLineDash([])
        }
      }
      const in_ = W - belt - 0.05
      rect(-L + 0.1, -in_, L * 2 - 0.25, in_ * 2, 0.3)
      rect(L - 0.75, -in_, 0.75, in_ * 2, 1) // the front plate, so the way it faces is plain
      if (!turret) shape([[-L * 0.35, -in_ * 0.95], [-L * 0.35, in_ * 0.95], [L * 0.5, in_ * 0.7], [L * 0.5, -in_ * 0.7]], 0.72)
      g.save(); g.translate(pivot[0], 0); g.rotate(-((p.turret ?? 0) - (p.rot ?? 0)) * RAD)
      const back = -(p.recoil ?? 0) * 0.8
      if (top.barrel > 0) for (const y of barrels === 2 ? [-0.45, 0.45] : [0]) rect(0.4 + back, y - (barrels === 2 ? 0.17 : 0.24), reach - 0.4, barrels === 2 ? 0.34 : 0.48, 1)
      if (turret) {
        const l = L * 0.62, w = in_ * 0.92
        shape([[-l * 0.8, -w * 0.7], [-l * 0.8, w * 0.7], [l * 0.25, w], [l * 0.85, w * 0.42], [l * 0.85, -w * 0.42], [l * 0.25, -w]], 0.86)
        if (top.barrel === 0) for (const y of [-w * 0.6, w * 0.6]) rect(-0.6, y - 0.3, 1.9, 0.6, 1)
      } else rect(-0.35, -0.42, 0.9, 0.84, 1)
      g.restore()
    },
  }
}
