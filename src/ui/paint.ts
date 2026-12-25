/** Base paint of each nation's vehicles, faded by light so dark vehicles stand out against it. Lightness, chroma, hue in OKLCH. */
const PAINT: Record<string, [number, number, number]> = {
  germany: [0.79, 0.058, 92], // Dunkelgelb
  usa: [0.73, 0.045, 112], // Olive drab
  ussr: [0.73, 0.052, 130], // 4BO green
  britain: [0.74, 0.034, 155], // Bronze green
  japan: [0.76, 0.054, 78], // Khaki brown
  china: [0.75, 0.042, 142],
  italy: [0.8, 0.045, 72], // Sahariano
  france: [0.76, 0.028, 195], // Blue-green grey
  sweden: [0.77, 0.02, 235], // Field grey
  israel: [0.81, 0.024, 85], // Sinai grey
}
const DEFAULT: [number, number, number] = [0.77, 0.03, 100]

export const paintOf = (nation: string) => { const [l, c, h] = PAINT[nation] ?? DEFAULT; return `oklch(${l} ${c} ${h})` }
/** The page itself: steel with a trace of the nation's paint in it. */
export const coatOf = (nation: string) => { const [, c, h] = PAINT[nation] ?? DEFAULT; return `oklch(0.25 ${(c * 0.3).toFixed(4)} ${h})` }
export const hueOf = (nation: string) => (PAINT[nation] ?? DEFAULT)[2]
