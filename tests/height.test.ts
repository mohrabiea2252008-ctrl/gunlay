import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadHeight, unpackHeight } from '../src/data/load'
import type { HeightField } from '../src/types'

const PUBLIC = join(__dirname, '..', 'public')
const heights: Record<string, HeightField> = JSON.parse(readFileSync(join(PUBLIC, 'data/heights.json'), 'utf8'))

/**
 * Known ground positions [x, z, y] in metres, copied from the game rather than from our output.
 * mission: spawns, capture zones and vehicles in the mission files. navmesh: vertices of the level's navigation mesh,
 * which sit up to about 0.3 m above ground. They were chosen among points that agree with the field and that together
 * expose a flipped map, so this guards against regressions; scripts/height/validate.py measures the real accuracy.
 */
const GROUND: Record<string, ['mission' | 'navmesh', ...[number, number, number][]]> = {
  avg_abandoned_factory: ['mission', [2431.6, 1939, 12.82], [1869.4, 1455.1, 8.06], [2755.2, 2049.5, 8.05], [1969.5, 1679.1, 8.05]],
  avg_abandoned_town: ['navmesh', [488, -78.7, 155], [294.7, 32.7, 151.5], [1526.3, 76.6, 165.5], [880, 184, 158.75]],
  avg_africa_desert: ['mission', [3093, 1631.9, 47.29], [2814.2, 1484.4, 47.7], [997, 1358.6, 8.89], [418.5, 2772.2, 59.81]],
  avg_alaska_town: ['mission', [1778.1, 1368.5, 6.66], [1697.3, 2607.1, 9.05], [1888.4, 1975.9, 12.2], [1701.8, 2592.6, 9.05]],
  avg_american_valley: ['mission', [2304.9, 1597.5, 40.1], [1684.7, 2484.4, 44.63], [2584.2, 1772.8, 44.22], [1687.5, 2451.3, 44.35]],
  avg_aral_sea: ['navmesh', [1495, 1615, 27.12], [1679.8, 1581.8, 24.88], [1661.2, 2055, 27.25], [1659.8, 2135.9, 27.12]],
  avg_arctic: ['mission', [2310.4, 2968.6, 13.43], [2292.4, 3679.4, -1.72], [2232.9, 2317.4, -1.36], [1901.4, 1974.8, -1.37]],
  avg_ardennes: ['mission', [1061, 2276, 297.71], [2917.3, 1782.6, 276.59], [1676.6, 2810, 285.45], [2945.4, 1809.3, 276.91]],
  avg_ardennes_snow: ['mission', [1063.9, 2544.1, 295.54], [1289.8, 2570.7, 298.5], [1191.9, 2628.9, 293.55], [1159.7, 2880.6, 293.25]],
  avg_berlin: ['mission', [2418.8, 1144.9, 35.74], [2416.6, 1524, 40.93], [2384.5, 1610.1, 40.35], [2408.5, 1552, 40.64]],
  avg_breslau: ['navmesh', [1066.6, 189.2, 1.33], [1003, 830, 11.82], [-276, 908, 6.82], [1264, 469, 7.2]],
  avg_container_port: ['navmesh', [2014, 1210, 13.06], [-107.8, 2032, 3.43], [-1970, -266, 5.18], [-318, 216.3, 5.31]],
  avg_eastern_europe: ['mission', [704.2, 1360.5, 2.2], [2137.3, 1902, 1.85], [1505.1, 1683.2, 1.85], [2109.2, 1452.3, 1.85]],
  avg_egypt_sinai: ['mission', [2641, 2943.3, 651.68], [2040.3, 1175.5, 632.39], [1036.2, 1238.7, 627.5], [3443.9, 2753.4, 681.4]],
  avg_european_fortress: ['mission', [51.9, -1374.7, 30.96], [308.3, -1450.7, 30.13], [352.4, -2060.3, 36.83], [21.4, -1380.9, 30.9]],
  avg_falklands: ['mission', [2317.6, 3602.1, 9.84], [1904.6, 2238.8, 13.6], [1556, 3499.8, 10.21], [1535.8, 3505.7, 9.99]],
  avg_finland: ['mission', [1729.3, 805.1, 1.46], [1554.8, 1602.7, 7.38], [1113.1, 1685.7, 26.5], [1335.5, 784.6, 10.7]],
  avg_fulda: ['mission', [1512.3, 1148.8, 217.66], [994.9, 1756.5, 199.59], [2698.9, 3418.5, 186.77], [2630.4, 2610.3, 221.38]],
  avg_greece: ['navmesh', [352, -726.5, 76.12], [291.1, 555.6, 75.88], [296.4, 544, 74.88], [435, -40.5, 70.62]],
  avg_guadalcanal: ['mission', [867, 2732, 11.17], [1176.3, 2507.6, 5.32], [1683.7, 2923, 1.98], [1417.8, 2479.1, 6.35]],
  avg_hurtgen: ['mission', [336.4, 2483.3, 21.32], [1792.3, 1476.4, 13.87], [1814.7, 1135.3, 4.08], [2947.3, 3506.7, 0.87]],
  avg_iberian_castle: ['mission', [2021.5, 1143.8, 70.64], [1180.3, 1992.2, 68.81], [2068.6, 1186.6, 69.05], [1210.9, 2009.3, 69.42]],
  avg_ireland: ['mission', [596.8, 879.6, 89.11], [614.4, 900.7, 89.71], [570.5, 881.1, 87.1], [597.5, 894.4, 88.8]],
  avg_israel: ['navmesh', [1212.5, 1100, 8], [2032.3, 2543.8, 6.75], [1958.8, 1701.2, 6.62], [1673.9, 2121.2, 7.88]],
  avg_japan: ['mission', [2198.9, 2811.2, 343.8], [2210.1, 2772.4, 343.99], [1960.4, 1858.3, 360.29], [2654.8, 952.7, 384.85]],
  avg_karelia_forest_a: ['mission', [5705.9, -1191.5, 167.36], [5634, -1365.8, 165.96], [5647.2, -1330.3, 168.02], [5614.5, -1340.1, 168.06]],
  avg_karpaty_passage: ['mission', [792.3, 873, 389.69], [1560.3, 1332.8, 375.69], [1555.2, 449.2, 378.97], [1127.5, 1080.1, 381.61]],
  avg_korea_lake: ['mission', [1798.8, 820, 347.45], [1172.6, 425.5, 357.02], [1161.2, 413.5, 357.22], [1481.8, 920.9, 348.58]],
  avg_krymsk: ['mission', [2125.7, 2401.3, 213.3], [2208.6, 2490.5, 206.9], [2537.1, 1864.1, 204.77], [2622.9, 1974.5, 197.28]],
  avg_kursk_villages: ['mission', [1926.8, 2879.7, 67.25], [2081.4, 1683.3, 58.21], [2007.9, 521.6, 56.42], [1385, 3376.1, 53.97]],
  avg_lazzaro_italy_new_city: ['mission', [-973.8, -1247.7, 382.06], [774.5, -771.7, 392.13], [949.5, 155, 387.36], [-984.2, -1260.3, 382.64]],
  avg_maginot_rework: ['navmesh', [621.5, 859.1, 6.51], [1657, 819.4, -2.49], [1397.5, 843.1, 3.51], [849.5, 979.1, 3.27]],
  avg_mozdok: ['mission', [2653.3, 3004.9, 6.3], [1144, 3603.9, 35.49], [1889.5, 808.2, 18.42], [1245.2, 2658.5, 7.62]],
  avg_netherlands: ['mission', [-644.6, 484.4, 3.24], [-667.1, 503.6, 2.92], [-684.4, 485.9, 4.06], [-683.9, 503.8, 3.96]],
  avg_normandy: ['mission', [422.1, 3577.4, 19.34], [475.3, 3627.8, 18.26], [1261.1, 1726.8, 53.26], [1193.9, 1467.1, 51.34]],
  avg_northern_india: ['navmesh', [-1052.6, -2529.1, 969.12], [-1193.7, -2879.6, 964.75], [-823, -2079, 1000.12], [-853.4, -1763.6, 981.62]],
  avg_northern_valley: ['mission', [-862.4, 147.3, -0.65], [234.4, -105.8, 4.19], [-894.9, 146.2, -0.89], [-890.2, 108.7, -0.81]],
  avg_nuclear_incident: ['navmesh', [2542.4, 1106.8, 12.25], [2086.5, 2050.5, 12.5], [1363.5, 1537.5, 5], [1242, 1516.1, 2.62]],
  avg_poland: ['mission', [2232.4, 1327, 20.8], [2584.9, 2513.2, 4.55], [2660.3, 2206.8, 5.67], [1568, 2078.5, 6.41]],
  avg_poland_snow: ['mission', [3840.6, 1198.1, 13.09], [1806.2, 2344.2, 4.51], [2208.2, 2158.9, 3.78], [2613.7, 1954.3, 3.69]],
  avg_port_novorossiysk: ['mission', [931.8, 750.4, 19.1], [1174.8, 767.9, 7.21], [836.6, 1023, 9.73], [776.4, 1040.4, 9.72]],
  avg_red_desert: ['navmesh', [674.5, 1697.2, 188], [3388.6, 1530, 199.62], [3231.3, 1088.5, 202.88], [2079.8, 1314.8, 193.62]],
  avg_rheinland: ['navmesh', [3766, 1976, 11.75], [3296, 1902, 9.88], [3813, 2237, 9.12], [3564, 1836, 9.88]],
  avg_rheinland_snow: ['mission', [3166.4, 2139.3, 4.58], [3159.2, 2181.9, 4.8], [3111.3, 2126.6, 5.32], [3135.4, 2178.5, 5.42]],
  avg_sector_montmedy: ['mission', [-2154.5, 3087.1, 33.07], [-2421.2, 2567.1, 33.76], [-1550.7, 1103.2, 23.43], [-3048.9, 3159.1, 24.32]],
  avg_sector_montmedy_snow: ['mission', [-2668.5, 1641.1, 3.65], [-2091.1, 1511, 21.63], [-2446.1, 2668.5, 23.75], [-1769, 1634.2, 29.59]],
  avg_snow_alps: ['mission', [596.5, 1154.7, 211.89], [1190.8, 1053.2, 225.72], [1118.5, 603.1, 230.8], [839.6, 1411.2, 219.72]],
  avg_soviet_range: ['mission', [2436.7, 2691.6, 2.7], [2339.6, 1336.4, 2.7], [2388.9, 2694.7, 2.7], [1623, 2695.2, 2.7]],
  avg_soviet_suburban: ['navmesh', [1322.4, 2413.5, 11.12], [1611.1, 1525.6, 3.75], [1516.3, 1972.3, 11.88], [1289.8, 2540.4, 3.5]],
  avg_soviet_suburban_snow: ['navmesh', [1290.7, 2337.8, 11.38], [1429.5, 2408.2, 11.38], [2186.2, 1564.5, 3.5], [2363.5, 1590, 3]],
  avg_stalingrad_factory: ['mission', [3793.7, 2515.2, 15.7], [2612.8, 1821, 17], [2694.9, 2021.3, 16.7], [2332.3, 1457.6, 14.81]],
  avg_sweden: ['navmesh', [-942, 38, 4.35], [179, -685, 4.35], [146, -404, 4.22], [-848, 20, 4.35]],
  avg_syria: ['mission', [830.2, -267.4, 103.45], [790.2, -370.8, 112.81], [828.8, -1003.9, 119.6], [1022.2, -736.4, 117.55]],
  avg_tunisia_desert: ['mission', [2213.2, 1448.9, 15.9], [2257.4, 2949.4, 7.1], [2943.1, 2543.3, 9.36], [2852.3, 2215.4, 3.72]],
  avg_vietnam_hills: ['mission', [989.4, 169.1, 23.3], [-1000.7, 66.9, 16.51], [951.2, -1098.2, 2.57], [-318.1, -809, 3.88]],
  avg_vlaanderen: ['mission', [1390.9, 1845.2, -2.51], [461.4, 1350, 0.43], [379.7, 1793.4, -2.51], [1496.5, 1742.5, -2.5]],
  avg_volokolamsk: ['mission', [93.3, -328.1, 52.93], [674, 290.9, 65.2], [672, 239.7, 65.1], [957.7, 151.8, 62.5]],
  avg_western_europe: ['navmesh', [1022, -734, -2.12], [-110, 305.2, 5.63], [1015.7, -462.9, -0.5], [384, -456, 1]],
  firing_range: ['navmesh', [2423.9, 791.9, 218.5], [2448, 912.1, 218.75], [2387.9, 780, 218.38], [2376.2, 690, 217.88]],
  firing_range_snow: ['navmesh', [2423.9, 791.9, 218.5], [2436.1, 990, 218.75], [2372.9, 1115.4, 221.25], [2388.1, 1086.2, 221]],
  hvg_africa_large: ['mission', [622.6, 631.2, 10.39], [887.4, 973, 50.97], [796.4, 988, 52.68], [1454.5, 539.8, 26.27]],
  hvg_al_massa: ['mission', [-91.3, -221.8, 6.96], [57.6, 25.4, 8.85], [51.6, -295.8, 7.51], [390.4, -120, 8.64]],
  hvg_eastern_europe: ['mission', [971.4, 2906.6, 10.4], [3773.2, 1887.1, 15.26], [563.3, 1783.6, 7.62], [365.7, 2515.9, 11.7]],
  hvg_granitograd: ['mission', [165.2, -523.2, 18.03], [27.5, -211.4, 17.45], [250.5, -89, 13.02], [607.5, -443.5, 15.12]],
}
const TOLERANCE = { mission: 0.3, navmesh: 0.4 }

function read(file: string): ArrayBuffer {
  return new Uint8Array(readFileSync(join(PUBLIC, file))).buffer
}

/** Bilinear height. Samples are grid points: the first lies on `sw`, the last on `ne`. */
function groundAt(f: HeightField, s: Uint16Array, x: number, z: number, flipX = false, flipZ = false): number {
  let u = ((x - f.sw[0]) / (f.ne[0] - f.sw[0])) * (f.w - 1)
  let v = ((z - f.sw[1]) / (f.ne[1] - f.sw[1])) * (f.h - 1)
  if (flipX) u = f.w - 1 - u
  if (flipZ) v = f.h - 1 - v
  const i = Math.min(Math.floor(u), f.w - 2)
  const j = Math.min(Math.floor(v), f.h - 2)
  const [fu, fv] = [u - i, v - j]
  const at = (c: number, r: number) => s[r * f.w + c]!
  const raw = (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv
  return f.min + raw * 0.02
}

describe('height fields', () => {
  it('has one file per entry, and known ground points for every entry', () => {
    const ids = Object.keys(heights)
    expect(ids.length).toBeGreaterThanOrEqual(64)
    expect(readdirSync(join(PUBLIC, 'height')).sort()).toEqual(ids.map((id) => `${id}.bin`).sort())
    expect(Object.keys(GROUND).sort()).toEqual([...ids].sort())
  })

  it('stays under 12 MB in total', () => {
    const total = Object.values(heights).reduce((sum, f) => sum + statSync(join(PUBLIC, f.file)).size, 0)
    expect(total).toBeLessThan(12e6)
  })

  it.runIf(existsSync(join(PUBLIC, 'data/maps.json')))('lies inside the map image it belongs to', () => {
    const maps: { id: string; sw: number[]; ne: number[] }[] = JSON.parse(readFileSync(join(PUBLIC, 'data/maps.json'), 'utf8'))
    for (const m of maps) {
      const f = heights[m.id]
      if (!f) continue
      expect(f.sw, m.id).toEqual(m.sw)
      // The detailed height map of avg_rheinland_snow ends 207 m short of the image's east edge.
      if (m.id === 'avg_rheinland_snow') expect(f.ne).toEqual([4096, m.ne[1]])
      else expect(f.ne, m.id).toEqual(m.ne)
    }
  })

  describe.each(Object.entries(heights))('%s', (id, f) => {
    let s: Uint16Array
    beforeAll(async () => { s = await unpackHeight(read(f.file), f) })
    afterEach(() => { vi.unstubAllGlobals() })

    it('has the stated size and a sane range that it fills', () => {
      expect(f.file).toBe(`/height/${id}.bin`)
      expect(s.length).toBe(f.w * f.h)
      expect(f.w).toBeLessThanOrEqual(1024)
      expect(f.ne[0]).toBeGreaterThan(f.sw[0])
      expect(f.ne[1]).toBeGreaterThan(f.sw[1])
      expect(f.min).toBeGreaterThan(-600)
      expect(f.max).toBeLessThan(1600)
      expect(f.max - f.min).toBeGreaterThan(3) // avg_rheinland, a city centre, spans 4 m
      let lo = 65535
      let hi = 0
      for (const v of s) {
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      expect(lo).toBeLessThanOrEqual(1)
      expect(Math.abs(f.min + hi * 0.02 - f.max)).toBeLessThan(0.021)
    })

    it('matches known ground heights, and only the right way round', () => {
      const [source, ...points] = GROUND[id]!
      for (const [x, z, y] of points) expect(Math.abs(groundAt(f, s, x, z) - y)).toBeLessThan(TOLERANCE[source])
      for (const [flipX, flipZ] of [[true, false], [false, true], [true, true]] as const) {
        const worst = Math.max(...points.map(([x, z, y]) => Math.abs(groundAt(f, s, x, z, flipX, flipZ) - y)))
        expect(worst).toBeGreaterThan(0.8)
      }
    })

    it('gives the same heights through loadHeight', async () => {
      vi.stubGlobal('fetch', async () => new Response(read(f.file)))
      const at = await loadHeight(f)
      for (const [x, z] of GROUND[id]!.slice(1) as [number, number, number][]) expect(at(x, z)).toBeCloseTo(groundAt(f, s, x, z), 6)
      expect(at(f.sw[0], f.sw[1])).toBeCloseTo(f.min + s[0]! * 0.02, 6)
      expect(at(f.ne[0], f.ne[1])).toBeCloseTo(f.min + s[s.length - 1]! * 0.02, 6)
    })
  })
})
