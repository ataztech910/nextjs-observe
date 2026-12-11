// Builds the comparison chart for the subscription case from the four local Release runs in 06-rn-subscription-pilot.md.
// Value per run = sum of 10 events / 10 (mean work of one event). Cleanup: sums of 10 empty emitter passes / 10.
//   node rn-subscription-chart.mjs   → ../graph/src/assets/measurements/RN-subscription-chart.svg
import { writeFileSync } from 'node:fs'

const runs = ['original', 'repeat 1', 'repeat 2', 'repeat 3']
const leakSums = { 1: [3.687, 4.152, 4.257, 5.817], 10: [45.291, 40.955, 46.443, 41.129], 30: [131.103, 116.803, 121.064, 128.738] }
const cleanupSums = { 1: [0.082, 0.076, 0.065, 0.097], 10: [0.081, 0.065, 0.069, 0.112], 30: [0.068, 0.063, 0.069, 0.078] }
const perEvent = (sums) => sums.map((s) => s / 10)
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const fmt = (v) => (v < 1 ? v.toFixed(2) : v.toFixed(1))

const W = 1600, H = 900, top = 320, bottom = 760, left = 150, maxMs = 18
const y = (ms) => bottom - (ms / maxMs) * (bottom - top)
const groups = [1, 10, 30]
const gx = (i) => left + 120 + i * 430
let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#101827"/><g font-family="Arial, sans-serif" fill="#f3f6fc">`
s += `<text x="56" y="70" font-size="30" fill="#7dcbe4">INVESTIGATION 02 · REACT NATIVE</text>`
s += `<text x="56" y="130" font-size="47" font-weight="bold">The screen is closed. Its handlers are not.</text>`
s += `<text x="56" y="181" font-size="25" fill="#becbdd">JS work per order update · 500 orders per handler · RN 0.88 Hermes Release · iOS Simulator · 4 runs</text>`
// axis + grid
for (const ms of [0, 5, 10, 15]) {
  s += `<line x1="${left}" x2="${W - 80}" y1="${y(ms)}" y2="${y(ms)}" stroke="#2a3548" stroke-width="2"/>`
  s += `<text x="${left - 20}" y="${y(ms) + 9}" font-size="24" fill="#8fa0b8" text-anchor="end">${ms} ms</text>`
}
// one 60 Hz frame, as a reference only
s += `<line x1="${left}" x2="${W - 80}" y1="${y(16.7)}" y2="${y(16.7)}" stroke="#8fa0b8" stroke-width="2" stroke-dasharray="10 10"/>`
s += `<text x="${left + 10}" y="${y(16.7) - 12}" font-size="22" fill="#8fa0b8">one 60 Hz frame = 16.7 ms (reference)</text>`
const bw = 130
groups.forEach((visits, i) => {
  const leak = perEvent(leakSums[visits]), clean = perEvent(cleanupSums[visits])
  const x = gx(i), m = mean(leak), cm = mean(clean)
  // leak bar + four run dots
  s += `<rect x="${x}" y="${y(m)}" width="${bw}" height="${bottom - y(m)}" fill="#f0a24b" rx="6"/>`
  leak.forEach((v, k) => { s += `<circle cx="${x + 25 + k * 27}" cy="${y(v)}" r="7" fill="#101827" stroke="#ffffff" stroke-width="3"/>` })
  s += `<text x="${x + bw / 2}" y="${y(Math.max(...leak)) - 22}" font-size="34" font-weight="bold" text-anchor="middle">${fmt(m)} ms</text>`
  // cleanup bar (near zero) + label
  const cx = x + bw + 30
  s += `<rect x="${cx}" y="${y(cm) - 4}" width="${bw}" height="${Math.max(bottom - y(cm), 0) + 4}" fill="#4cc38a" rx="3"/>`
  s += `<text x="${cx + bw / 2}" y="${bottom - 22}" font-size="28" font-weight="bold" fill="#4cc38a" text-anchor="middle">≈0 ms</text>`
  // group labels
  s += `<text x="${x + bw + 15}" y="${bottom + 50}" font-size="30" font-weight="bold" text-anchor="middle">${visits} ${visits === 1 ? 'visit' : 'visits'}</text>`
  s += `<text x="${x + bw / 2}" y="${bottom + 88}" font-size="22" fill="#f0a24b" text-anchor="middle">${visits} ${visits === 1 ? 'listener' : 'listeners'}</text>`
  s += `<text x="${cx + bw / 2}" y="${bottom + 88}" font-size="22" fill="#4cc38a" text-anchor="middle">0 listeners</text>`
})
// legend
s += `<rect x="56" y="222" width="26" height="26" fill="#f0a24b" rx="4"/><text x="94" y="244" font-size="24">no cleanup — mean of 4 runs</text>`
s += `<rect x="470" y="222" width="26" height="26" fill="#4cc38a" rx="4"/><text x="508" y="244" font-size="24">return unsubscribe — 0 callbacks</text>`
s += `<circle cx="913" cy="235" r="7" fill="#101827" stroke="#ffffff" stroke-width="3"/><text x="934" y="244" font-size="24">one run</text>`
s += `<text x="56" y="${H - 20}" font-size="20" fill="#8fa0b8">Lab model, deliberate leak · mean of 10 events per run · JS handler time, not user latency or dropped frames · source: research/06-rn-subscription-pilot.md</text>`
s += `</g></svg>\n`
writeFileSync(new URL('../graph/src/assets/measurements/RN-subscription-chart.svg', import.meta.url), s)
console.log(groups.map((v) => `${v}: leak ${fmt(mean(perEvent(leakSums[v])))} ms [${perEvent(leakSums[v]).map(fmt).join(', ')}], cleanup ${mean(perEvent(cleanupSums[v])).toFixed(4)} ms`).join('\n'))
