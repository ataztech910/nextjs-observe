// Explanatory figures for text-only talk cards, in the style of RN-subscription-chart.svg.
// Numbers come from retained research files only; nothing is measured here.
//   node talk-figures.mjs   → ../graph/src/assets/measurements/{User-waits,Streaming-page,Streaming-timeline,Streaming-mechanism,RN-session-count}.svg
import { readFileSync, writeFileSync } from 'node:fs'

const out = (name, svg) => writeFileSync(new URL(`../graph/src/assets/measurements/${name}`, import.meta.url), svg)
const W = 1600, H = 900
const C = { bg: '#101827', text: '#f3f6fc', kicker: '#7dcbe4', sub: '#becbdd', muted: '#8fa0b8', grid: '#2a3548', panel: '#1b2638', bad: '#f0a24b', good: '#4cc38a', red: '#ef6b6b' }
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const T = (x, y, s, size, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" ${extra}>${esc(s)}</text>`
const frame = (kicker, title, subtitle, body, footer) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${C.bg}"/><g font-family="Arial, sans-serif" fill="${C.text}">` +
  T(56, 70, kicker, 30, `fill="${C.kicker}"`) + T(56, 130, title, 47, 'font-weight="bold"') + (subtitle ? T(56, 181, subtitle, 25, `fill="${C.sub}"`) : '') +
  body + (footer ? T(56, H - 20, footer, 20, `fill="${C.muted}"`) : '') + `</g></svg>\n`

// 1. user-waits — three kinds of wait, drawn as three panels.
{
  let b = ''
  const panels = [
    { x: 56, head: 'Opening', q: 'When can I start using the screen?', color: C.kicker },
    { x: 566, head: 'Acting', q: 'When do I see the right result of my input?', color: C.bad },
    { x: 1076, head: 'Moving', q: 'Does scrolling or animation keep going?', color: C.good },
  ]
  for (const p of panels) {
    b += `<rect x="${p.x}" y="230" width="468" height="560" rx="18" fill="${C.panel}"/>`
    b += T(p.x + 36, 300, p.head, 40, `font-weight="bold" fill="${p.color}"`)
    // the question wraps into two lines at the first space after ~24 characters
    const cut = p.q.indexOf(' ', 22)
    b += T(p.x + 36, 350, p.q.slice(0, cut), 25, `fill="${C.sub}"`) + T(p.x + 36, 384, p.q.slice(cut + 1), 25, `fill="${C.sub}"`)
  }
  // Opening: a screen fills in, then the controls become usable
  {
    const x = 56 + 154, y = 430
    b += `<rect x="${x}" y="${y}" width="160" height="290" rx="22" fill="none" stroke="${C.muted}" stroke-width="4"/>`
    b += `<rect x="${x + 20}" y="${y + 30}" width="120" height="22" rx="6" fill="${C.kicker}" opacity=".9"/>`
    b += `<rect x="${x + 20}" y="${y + 70}" width="120" height="60" rx="8" fill="${C.grid}"/><rect x="${x + 20}" y="${y + 145}" width="120" height="60" rx="8" fill="${C.grid}"/>`
    b += `<rect x="${x + 20}" y="${y + 225}" width="120" height="36" rx="18" fill="${C.kicker}"/>`
    b += T(x + 80, y + 250, 'Start', 20, `text-anchor="middle" font-weight="bold" fill="${C.bg}"`)
  }
  // Acting: tap → result
  {
    const x = 566 + 60, y = 470
    b += `<rect x="${x}" y="${y}" width="150" height="56" rx="28" fill="${C.bad}"/>` + T(x + 75, y + 37, 'Tap', 24, `text-anchor="middle" font-weight="bold" fill="${C.bg}"`)
    b += `<line x1="${x + 165}" y1="${y + 28}" x2="${x + 225}" y2="${y + 28}" stroke="${C.muted}" stroke-width="4" stroke-dasharray="8 8"/><path d="M${x + 225} ${y + 16} l18 12 l-18 12z" fill="${C.muted}"/>`
    b += `<rect x="${x + 255}" y="${y - 20}" width="130" height="150" rx="12" fill="none" stroke="${C.muted}" stroke-width="3"/>`
    for (let i = 0; i < 3; i++) b += `<rect x="${x + 275}" y="${y + 2 + i * 38}" width="${90 - i * 20}" height="22" rx="6" fill="${C.bad}" opacity="${1 - i * 0.25}"/>`
    b += T(x + 175, y + 200, 'how long until the result?', 24, `text-anchor="middle" fill="${C.muted}"`)
  }
  // Moving: frames on a line, one of them missing
  {
    const x = 1076 + 40, y = 560
    for (let i = 0; i < 9; i++) {
      const missing = i === 5
      b += `<rect x="${x + i * 44}" y="${y}" width="32" height="70" rx="6" fill="${missing ? 'none' : C.good}" stroke="${missing ? C.red : 'none'}" stroke-width="3" stroke-dasharray="${missing ? '6 6' : ''}"/>`
    }
    b += T(x + 5 * 44 + 16, y + 120, 'a missed frame', 24, `text-anchor="middle" fill="${C.red}"`)
    b += T(x + 190, y - 30, 'one frame after another', 24, `text-anchor="middle" fill="${C.muted}"`)
  }
  b += T(56, 850, 'Three different outcomes — one number cannot stand in for all three.', 30, 'font-weight="bold"')
  out('User-waits.svg', frame('WHAT THE USER WAITS FOR', 'Which wait are we measuring?', 'Ready to start · Response to an action · Smooth movement', b, ''))
}

// 2. web-early-action-story — the real lab page from one recorded run, cropped, in a browser frame.
{
  const png = readFileSync(new URL('./figures/streaming-module.png', import.meta.url)).toString('base64')
  let b = ''
  const fx = 56, fy = 220, fw = 1000, fh = 560
  b += `<rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="16" fill="#ffffff"/>`
  b += `<path d="M${fx} ${fy + 16} a16 16 0 0 1 16 -16 h${fw - 32} a16 16 0 0 1 16 16 v40 h-${fw}z" fill="#dfe4ec"/>`
  for (const [i, c] of ['#ef6b6b', '#f0c24b', '#4cc38a'].entries()) b += `<circle cx="${fx + 30 + i * 26}" cy="${fy + 28}" r="8" fill="${c}"/>`
  b += `<rect x="${fx + 120}" y="${fy + 12}" width="560" height="32" rx="16" fill="#ffffff"/>` + T(fx + 140, fy + 35, 'localhost · streaming catalog', 20, 'fill="#5a6577"')
  // The screenshot is 1280×800; show its top-left 560×300 region, scaled ×1.75.
  b += `<svg x="${fx}" y="${fy + 56}" width="${fw}" height="${fh - 56}" viewBox="0 0 571 288" preserveAspectRatio="xMinYMin meet"><image width="1280" height="800" href="data:image/png;base64,${png}"/></svg>`
  // annotations
  const btnX = fx + 8 * 1.751 + 118 * 1.751 / 2, btnY = fy + 56 + 124 * 1.751
  b += `<rect x="${btnX - 120}" y="${btnY - 34}" width="240" height="68" rx="14" fill="none" stroke="${C.bad}" stroke-width="6"/>`
  b += `<path d="M${btnX + 90} ${btnY + 6} l0 56 l14 -14 l12 26 l12 -6 l-12 -26 l20 0z" fill="#101827" stroke="#ffffff" stroke-width="3"/>`
  const ax = 1110
  b += T(ax, 300, 'Visible in the first HTML', 28, `font-weight="bold" fill="${C.kicker}"`)
  b += T(ax, 340, 'the catalog and its sort button', 24, `fill="${C.sub}"`)
  b += T(ax, 450, 'Still loading', 28, `font-weight="bold" fill="${C.muted}"`)
  b += T(ax, 490, 'a separate recommendations block', 24, `fill="${C.sub}"`)
  b += T(ax, 600, 'The user clicks', 28, `font-weight="bold" fill="${C.bad}"`)
  b += T(ax, 640, '“Price: low to high”.', 24, `fill="${C.sub}"`)
  b += T(ax, 700, 'What happens?', 40, 'font-weight="bold"')
  out('Streaming-page.svg', frame('INVESTIGATION 01 · WEB', 'The page is visible. Is the action ready?', 'A controlled React example · streaming SSR', b,
    'Screenshot from one recorded lab run (regular module), cropped · research/figures/streaming-module.png'))
}

// 3. web-streaming-diagnosis — one recorded baseline run on a time axis.
{
  const run = JSON.parse(readFileSync(new URL('./streaming-action-comparison.json', import.meta.url), 'utf8')).results[0]
  if (run.mode !== 'module') throw Error('expected the first recorded run to be the regular-module baseline')
  const f = run.first
  const left = 150, right = 1500, maxMs = 3300, axisY = 640
  const x = (ms) => left + (ms / maxMs) * (right - left)
  let b = ''
  // zone where the button is visible but no client code runs
  b += `<rect x="${x(f.fallback)}" y="300" width="${x(f.entry) - x(f.fallback)}" height="${axisY - 300}" fill="${C.bad}" opacity=".12"/>`
  b += T((x(f.fallback) + x(f.entry)) / 2, 340, 'button visible · no client code running yet', 28, `text-anchor="middle" font-weight="bold" fill="${C.bad}"`)
  b += `<line x1="${left}" x2="${right}" y1="${axisY}" y2="${axisY}" stroke="${C.muted}" stroke-width="3"/>`
  for (let ms = 0; ms <= 3000; ms += 500) {
    b += `<line x1="${x(ms)}" x2="${x(ms)}" y1="${axisY}" y2="${axisY + 12}" stroke="${C.muted}" stroke-width="3"/>`
    b += T(x(ms), axisY + 45, `${ms} ms`, 22, `text-anchor="middle" fill="${C.muted}"`)
  }
  const mark = (ms, color, h, label, sub, anchor = 'middle') => {
    b += `<line x1="${x(ms)}" x2="${x(ms)}" y1="${axisY - h}" y2="${axisY}" stroke="${color}" stroke-width="4"/><circle cx="${x(ms)}" cy="${axisY}" r="11" fill="${color}"/>`
    b += T(x(ms), axisY - h - 46, label, 30, `text-anchor="${anchor}" font-weight="bold" fill="${color}"`)
    b += T(x(ms), axisY - h - 12, sub, 23, `text-anchor="${anchor}" fill="${C.sub}"`)
  }
  mark(f.fallback, C.kicker, 120, `${Math.round(f.fallback)} ms`, 'catalog + button in HTML', 'start')
  mark(f.click, C.red, 200, `${Math.round(f.click)} ms`, 'trusted click — no sort')
  mark(f.recommendations, C.muted, 120, `${Math.round(f.recommendations)} ms`, 'recommendations in DOM', 'end')
  mark(f.entry, C.good, 200, `${Math.round(f.entry)} ms`, 'client entry starts', 'end')
  b += T(56, 770, 'Evidence: document click listener · MutationObserver · entry marker — saved as JSON by Playwright.', 25, `fill="${C.sub}"`)
  out('Streaming-timeline.svg', frame('INVESTIGATION 01 · HOW WE FOUND IT', 'Which events explain the missing action?', 'One recorded baseline run · browser timestamps since navigation', b,
    'Local diagnostic run · DOM observations, not production telemetry or hydration duration · research/streaming-action-comparison.json'))
}

// 4. web-streaming-mechanism — the hypothesis: the streamed document stays open, a regular module waits for it.
{
  const left = 500, right = 1500, maxS = 3.3, x = (s) => left + (s / maxS) * (right - left)
  let b = ''
  const lane = (y, label, sub) => { b += T(56, y + 8, label, 28, 'font-weight="bold"') + T(56, y + 42, sub, 22, `fill="${C.muted}"`) }
  // HTML stream
  lane(290, 'HTML stream', 'from the server')
  b += `<rect x="${x(0)}" y="260" width="${x(0.25) - x(0)}" height="64" rx="8" fill="${C.kicker}"/>` + T(x(0), 360, 'catalog + button', 22, `font-weight="bold" fill="${C.kicker}"`)
  b += `<rect x="${x(0.25)}" y="280" width="${x(3) - x(0.25)}" height="24" fill="none" stroke="${C.muted}" stroke-width="2" stroke-dasharray="8 8"/>`
  b += T((x(0.25) + x(3)) / 2, 270, 'document still open — waiting for the late part', 23, `text-anchor="middle" fill="${C.muted}"`)
  b += `<rect x="${x(3)}" y="260" width="${x(3.3) - x(3)}" height="64" rx="8" fill="${C.muted}"/>` + T(x(3.15), 300, 'recs', 22, `text-anchor="middle" font-weight="bold" fill="${C.bg}"`)
  // regular module
  lane(470, '<script type="module">', 'today')
  b += `<rect x="${x(0)}" y="455" width="${x(3) - x(0)}" height="30" rx="6" fill="${C.bad}" opacity=".25"/>` + T(x(1.5), 478, 'waits for the document to finish parsing', 23, `text-anchor="middle" fill="${C.bad}"`)
  b += `<rect x="${x(3)}" y="440" width="${x(3.3) - x(3)}" height="60" rx="8" fill="${C.bad}"/>` + T(x(3.15), 478, 'runs', 22, `text-anchor="middle" font-weight="bold" fill="${C.bg}"`)
  // async module
  lane(640, '<script type="module" async>', 'what we test next')
  b += `<rect x="${x(0.02)}" y="610" width="${x(0.3) - x(0.02)}" height="60" rx="8" fill="none" stroke="${C.good}" stroke-width="4" stroke-dasharray="10 8"/>` + T(x(0.32), 650, '? runs as soon as it has loaded', 26, `font-weight="bold" fill="${C.good}"`)
  // axis
  b += `<line x1="${left}" x2="${right}" y1="740" y2="740" stroke="${C.muted}" stroke-width="3"/>`
  for (const s of [0, 1, 2, 3]) b += `<line x1="${x(s)}" x2="${x(s)}" y1="740" y2="752" stroke="${C.muted}" stroke-width="3"/>` + T(x(s), 785, `${s} s`, 22, `text-anchor="middle" fill="${C.muted}"`)
  b += T(56, 840, 'Hypothesis: the code for the visible catalog starts late because the rest of the page is late.', 27, 'font-weight="bold"')
  out('Streaming-mechanism.svg', frame('INVESTIGATION 01 · THE HYPOTHESIS', 'Could the rest of the page delay the button?', 'The HTML streams in parts; the client entry is a module.', b,
    'Schematic, not to measured scale · 3 s artificial delay of the lab scene · script start is not hydration cost'))
}

// 5. rn-subscription-production — what an active-subscription counter shows over one session.
{
  const pilot = [{ visits: 1, listeners: 1 }, { visits: 20, listeners: 20 }] // first pass, research/06-rn-subscription-pilot.md
  const repeats = JSON.parse(readFileSync(new URL('./rn-subscription-repeats.json', import.meta.url), 'utf8'))
  const measured = new Map()
  for (const p of pilot) measured.set(`leak:${p.visits}`, p)
  for (const r of repeats.runs) for (const m of r.measurements) measured.set(`${m.mode}:${m.visits}`, m)
  const leak = [...measured.entries()].filter(([k]) => k.startsWith('leak:')).map(([, v]) => v).sort((a, b) => a.visits - b.visits)
  const clean = [...measured.entries()].filter(([k]) => k.startsWith('cleanup:')).map(([, v]) => v).sort((a, b) => a.visits - b.visits)
  const left = 170, right = 1480, top = 260, bottom = 740, maxV = 30, maxL = 32
  const x = (v) => left + (v / maxV) * (right - left), y = (l) => bottom - (l / maxL) * (bottom - top)
  let b = ''
  for (const l of [0, 10, 20, 30]) b += `<line x1="${left}" x2="${right}" y1="${y(l)}" y2="${y(l)}" stroke="${C.grid}" stroke-width="2"/>` + T(left - 20, y(l) + 9, l, 24, `text-anchor="end" fill="${C.muted}"`)
  for (const v of [0, 10, 20, 30]) b += T(x(v), bottom + 45, v, 24, `text-anchor="middle" fill="${C.muted}"`)
  b += T((left + right) / 2, bottom + 90, 'screen visits in one session', 26, `text-anchor="middle" fill="${C.sub}"`)
  b += T(56, top - 20, 'active subscriptions', 24, `fill="${C.sub}"`)
  // expected path in a leak: one more after every visit (staircase), and the expected zero with cleanup
  let path = `M${x(0)} ${y(0)}`
  for (let v = 1; v <= 30; v++) path += ` H${x(v)} V${y(v)}`
  b += `<path d="${path}" fill="none" stroke="${C.bad}" stroke-width="4" opacity=".55"/>`
  b += `<line x1="${x(0)}" x2="${x(30)}" y1="${y(0) - 3}" y2="${y(0) - 3}" stroke="${C.good}" stroke-width="5"/>`
  for (const m of leak) b += `<circle cx="${x(m.visits)}" cy="${y(m.listeners)}" r="11" fill="${C.bg}" stroke="${C.bad}" stroke-width="5"/>` + T(x(m.visits) - 18, y(m.listeners) - 20, m.listeners, 28, `text-anchor="end" font-weight="bold" fill="${C.bad}"`)
  for (const m of clean) b += `<circle cx="${x(m.visits)}" cy="${y(0) - 3}" r="11" fill="${C.bg}" stroke="${C.good}" stroke-width="5"/>`
  b += T(x(30) - 10, y(0) - 30, 'return unsubscribe → 0', 26, `text-anchor="end" font-weight="bold" fill="${C.good}"`)
  b += T(x(3), y(16), 'no cleanup → +1 per visit', 28, `font-weight="bold" fill="${C.bad}"`)
  b += `<circle cx="1000" cy="224" r="9" fill="${C.bg}" stroke="${C.text}" stroke-width="4"/>` + T(1020, 232, 'measured listeners.size', 22) + `<line x1="1290" x2="1330" y1="224" y2="224" stroke="${C.bad}" stroke-width="4" opacity=".55"/>` + T(1340, 232, 'expected path', 22)
  out('RN-session-count.svg', frame('INVESTIGATION 02 · AFTER RELEASE', 'Watch the count over the session', 'Expected: closed screens leave 0 subscriptions. A leak grows with every visit.', b,
    'Lab model: measured counts after 1, 10, 20, 30 visits (RN 0.88 Hermes, iOS Simulator) · the production metric is proposed, not yet validated'))
}
// 6. rn-subscription-react — the real React Profiler snapshot (captured 2026-11-21), framed with what to read in it.
{
  const dir = new URL('./figures/rn-subscription-pilot/react-profiler-2026-11-21/', import.meta.url)
  const a = JSON.parse(readFileSync(new URL('analysis.json', dir), 'utf8'))
  const s30 = a.streams.find((x) => x.mode === 'leak' && x.visits === 30)
  if (!s30 || s30.commitsStrictlyAfterEntryBeforeNextStage.length !== 0) throw Error('expected leak/30 with no commits after the stream entry')
  const entry = s30.commits.find((c) => c.commit === s30.streamEntryCommit)
  if (entry.renderedNames.includes('OrdersScreen')) throw Error('OrdersScreen rendered — the figure text would be wrong')
  const png = readFileSync(new URL('../graph/src/assets/measurements/RN-subscription-react-profiler.png', import.meta.url)).toString('base64')
  let b = ''
  const iw = 900, ih = Math.round(900 * 690 / 1100), ix = 56, iy = 215
  b += `<rect x="${ix - 4}" y="${iy - 4}" width="${iw + 8}" height="${ih + 8}" rx="10" fill="#ffffff"/>`
  b += `<image x="${ix}" y="${iy}" width="${iw}" height="${ih}" href="data:image/png;base64,${png}"/>`
  // highlight the commit counter and the render duration in the screenshot
  const k = iw / 1100
  b += `<rect x="${ix + 495 * k}" y="${iy + 48 * k}" width="${110 * k}" height="${32 * k}" rx="6" fill="none" stroke="${C.bad}" stroke-width="4"/>`
  b += `<rect x="${ix + 745 * k}" y="${iy + 188 * k}" width="${345 * k}" height="${80 * k}" rx="8" fill="none" stroke="${C.bad}" stroke-width="4"/>`
  const ax = 1000
  b += T(ax, 260, `Commit ${entry.commit} / ${a.totalCommits} · stream starts`, 27, `font-weight="bold" fill="${C.bad}"`)
  b += T(ax, 298, 'App and its buttons and texts', 23, `fill="${C.sub}"`) + T(ax, 328, `render ${entry.renderDurationMs.toFixed(1)} ms (Debug)`, 23, `fill="${C.sub}"`)
  b += T(ax, 420, 'OrdersScreen: not in the list', 27, `font-weight="bold" fill="${C.kicker}"`)
  b += T(ax, 458, `all ${s30.visits} screens are closed —`, 23, `fill="${C.sub}"`) + T(ax, 488, 'React has nothing to render', 23, `fill="${C.sub}"`)
  b += T(ax, 580, `Next ${10} order updates: 0 commits`, 27, `font-weight="bold" fill="${C.good}"`)
  b += T(ax, 618, `commit ${s30.streamEntryCommit} → ${s30.nextStageOrCompleteCommit} is the next stage`, 23, `fill="${C.sub}"`)
  b += T(ax, 720, 'No render ≠ no work.', 36, 'font-weight="bold"')
  b += T(ax, 760, 'Is JavaScript still running? → Hermes', 24, `fill="${C.sub}"`)
  out('RN-react-profiler-card.svg', frame('INVESTIGATION 02 · REACT PROFILER', 'React: no renders from the closed screen.', `Leak, ${s30.visits} visits · React Native DevTools → Profiler → Ranked · real recording`, b,
    'Debug build · qualitative · 3.5 ms is not comparable to the Release numbers · research/figures/rn-subscription-pilot/react-profiler-2026-11-21/'))
}
// 7. thank-you — closing card with two QR codes (LinkedIn and the speaker's site), generated with the deck's qrcode.react.
{
  const { createRequire } = await import('node:module')
  const req = createRequire(new URL('../graph/package.json', import.meta.url))
  const { createElement } = req('react')
  const { renderToStaticMarkup } = req('react-dom/server')
  const { QRCodeSVG } = req('qrcode.react')
  const qr = (value, x, y, size) => renderToStaticMarkup(createElement(QRCodeSVG, { value, size, level: 'M', marginSize: 2, bgColor: '#ffffff', fgColor: '#101827' }))
    .replace('<svg ', `<svg x="${x}" y="${y}" `)
  const codes = [
    { value: 'https://www.linkedin.com/in/andrei-tazetdinov/', head: 'LinkedIn', sub: 'in/andrei-tazetdinov', x: 330 },
    { value: 'https://andreitazetdinov.com', head: 'Website', sub: 'andreitazetdinov.com', x: 930 },
  ]
  let b = ''
  for (const c of codes) {
    b += `<rect x="${c.x - 20}" y="250" width="380" height="380" rx="24" fill="#ffffff"/>` + qr(c.value, c.x, 270, 340)
    b += T(c.x + 170, 690, c.head, 36, `text-anchor="middle" font-weight="bold" fill="${C.kicker}"`)
    b += T(c.x + 170, 732, c.sub, 26, `text-anchor="middle" fill="${C.sub}"`)
  }
  b += T(800, 830, 'Questions?', 44, 'text-anchor="middle" font-weight="bold"')
  out('Thank-you.svg', frame('FROM PROFILER TO PRODUCTION', 'Thank you!', 'Slides, code and measurements from this talk will be posted on both.', b, ''))
}
// 8. web-streaming-devtools — the real Chrome DevTools Performance view of trace-module.json (captured 2026-11-21).
{
  const dir = new URL('./figures/streaming-devtools/', import.meta.url)
  const facts = JSON.parse(readFileSync(new URL('trace-facts.json', dir), 'utf8'))
  const ev = (mode, name) => facts[mode].events.find((e) => e.name === name)
  const click = ev('module', 'EventDispatch'), entry = ev('module', 'v8.evaluateModule'), asyncEntry = ev('async', 'v8.evaluateModule')
  if (!entry.args.data.url.endsWith('/client.js') || click.args.data.type !== 'click' || !(click.navigation_relative_ms < entry.navigation_relative_ms))
    throw Error('expected the click before the client.js evaluation in the module trace')
  const png = readFileSync(new URL('module-overview.png', dir)).toString('base64')
  // Show the top 1440×570 of the 1440×1000 screenshot (tabs → GPU track), scaled to fit.
  const k = 0.764, ix = 56, iy = 215, cw = 1440, ch = 570
  const X = (px) => ix + px * k, Y = (py) => iy + py * k
  let b = `<rect x="${ix - 4}" y="${iy - 4}" width="${cw * k + 8}" height="${ch * k + 8}" rx="10" fill="#ffffff"/>`
  b += `<svg x="${ix}" y="${iy}" width="${cw * k}" height="${ch * k}" viewBox="0 0 ${cw} ${ch}" preserveAspectRatio="xMinYMin slice"><image width="1440" height="1000" href="data:image/png;base64,${png}"/></svg>`
  // Pixel positions in the screenshot: INP value, the click in Interactions, the client.js burst on Main.
  b += `<rect x="${X(66)}" y="${Y(84)}" width="${62 * k}" height="${54 * k}" rx="6" fill="none" stroke="${C.good}" stroke-width="4"/>`
  b += `<line x1="${X(495)}" x2="${X(495)}" y1="${Y(150)}" y2="${Y(560)}" stroke="${C.red}" stroke-width="3" stroke-dasharray="8 6"/>`
  b += `<line x1="${X(1262)}" x2="${X(1262)}" y1="${Y(150)}" y2="${Y(560)}" stroke="${C.bad}" stroke-width="3" stroke-dasharray="8 6"/>`
  b += T(X(495) + 8, Y(560) - 8, 'click', 20, `font-weight="bold" fill="${C.red}"`) + T(X(1262) - 8, Y(560) - 8, 'client.js', 20, `text-anchor="end" font-weight="bold" fill="${C.bad}"`)
  const ax = 1190, ms = (v) => `${Math.round(v)} ms`
  b += T(ax, 255, 'INP 10 ms — green', 27, `font-weight="bold" fill="${C.good}"`) + T(ax, 290, 'the event was handled fast…', 22, `fill="${C.sub}"`)
  b += T(ax, 375, `${ms(click.navigation_relative_ms)} · Event: click`, 27, `font-weight="bold" fill="${C.red}"`) + T(ax, 410, '…but no app code was there', 22, `fill="${C.sub}"`)
  b += T(ax, 495, `${ms(entry.navigation_relative_ms)} · Evaluate module`, 27, `font-weight="bold" fill="${C.bad}"`) + T(ax, 530, '/client.js starts only now', 22, `fill="${C.sub}"`)
  b += T(ax, 615, `async: ${ms(asyncEntry.navigation_relative_ms)}`, 27, `font-weight="bold" fill="${C.kicker}"`) + T(ax, 650, 'same module, starts at once', 22, `fill="${C.sub}"`)
  b += T(56, 735, 'The profiler sees the same order as our markers: click first, app code ~2.3 s later.', 27, 'font-weight="bold"')
  b += T(56, 775, 'A green INP measures how fast the browser handled the event — not whether the sort happened.', 24, `fill="${C.sub}"`)
  out('Streaming-devtools.svg', frame('INVESTIGATION 01 · CHROME DEVTOOLS', 'The real profiler: the click came first.', 'Chrome DevTools → Performance · recorded trace, regular module · times since navigation', b,
    'Existing lab trace opened in DevTools · a separate run from the previous card · research/figures/streaming-devtools/'))
}
// 9. toolkit-map — which tool answers which question, with the step where the talk showed it.
{
  const rows = [
    { q: 'Did the page load well?', tool: 'Lighthouse', sees: 'the load, in lab conditions', not: 'actions after load', where: 'Web' },
    { q: 'Did my action work, and when?', tool: 'Custom instrumentation', sees: 'your endpoint and counts', not: 'why it is slow', where: 'Web · RN' },
    { q: 'What ran on the main thread?', tool: 'Chrome DevTools Performance', sees: 'order and cost of browser work', not: 'whether the action worked', where: 'Web' },
    { q: 'What did React render?', tool: 'React DevTools Profiler', sees: 'commits of the profiled tree', not: 'JS outside rendering', where: 'RN' },
    { q: 'Where does JS time go in RN?', tool: 'Hermes sampling profiler', sees: 'JS functions by sampled time', not: 'call counts, user latency', where: 'RN' },
    { q: 'Frames, CPU, RAM on Android?', tool: 'Flashlight', sees: 'a scenario on an Android device', not: 'iOS — not shown today', where: '—' },
    { q: 'Did it come back after release?', tool: 'OpenTelemetry → backend', sees: 'your measurements + release', not: 'which metric to choose', where: 'Web · RN' },
  ]
  const cols = [56, 450, 820, 1160, 1450]
  let b = ''
  const head = ['Question', 'Open', 'It shows', 'It does not show', 'Today']
  head.forEach((h, i) => { b += T(cols[i], 232, h, 22, `font-weight="bold" fill="${C.muted}"`) })
  rows.forEach((r, i) => {
    const y = 262 + i * 82, dim = r.where === '—'
    b += `<rect x="40" y="${y}" width="1520" height="70" rx="10" fill="${C.panel}" opacity="${dim ? 0.5 : 1}"/>`
    b += T(cols[0], y + 44, r.q, 23, `font-weight="bold"${dim ? ` fill="${C.muted}"` : ''}`)
    b += T(cols[1], y + 44, r.tool, 23, `font-weight="bold" fill="${dim ? C.muted : C.kicker}"`)
    b += T(cols[2], y + 44, r.sees, 21, `fill="${dim ? C.muted : C.sub}"`)
    b += T(cols[3], y + 44, r.not, 21, `fill="${dim ? C.muted : C.bad}"`)
    b += T(cols[4], y + 44, r.where, 21, `fill="${dim ? C.muted : C.good}"`)
  })
  out('Toolkit-map.svg', frame('TOOLKIT', 'Which tool answers which question?', 'Start from the user question. Then open the tool that can see it.', b,
    'Flashlight needs Android; the labs in this talk ran on desktop Chrome and the iOS Simulator'))
}
console.log('written: User-waits, Streaming-page, Streaming-timeline, Streaming-mechanism, RN-session-count, RN-react-profiler-card, Thank-you, Streaming-devtools, Toolkit-map')
