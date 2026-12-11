// CI-style exit status for the previously captured lab result; no claim of running in CI.
import { readFile } from 'node:fs/promises';
const variant = process.argv[2];
if (!['async', 'module'].includes(variant)) {
  console.error('Usage: node streaming-gate-evaluate.mjs async|module');
  process.exit(2);
}
const data = JSON.parse(await readFile(new URL('./streaming-gate-result.json', import.meta.url), 'utf8'));
const gate = data.gate;
const cases = gate.cases.filter(item => item.variant === variant);
if (!gate.otlpMatches || cases.length !== 3 || cases.some(item => !item.valid || item.result === 'unknown')) {
  console.log(`${variant}: inconclusive — missing/invalid samples or unmatched OTLP`);
  process.exit(2);
}
const verdict = cases.every(item => item.result === 'observed_success') ? 'pass' : 'regression';
console.log(`${variant}: ${verdict} (${cases.filter(item => item.result === 'observed_success').length}/${cases.length} confirmed within 1200 ms)`);
process.exit(verdict === 'pass' ? 0 : 1);
