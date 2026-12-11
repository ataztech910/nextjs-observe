"""Render retained measurements; never acquires or changes benchmark results."""
from pathlib import Path
import hashlib
import json
import statistics
import os
import tempfile
os.environ.setdefault('MPLCONFIGDIR', str(Path(tempfile.gettempdir()) / 'talk-layout-matplotlib'))
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib.ticker import MultipleLocator

ROOT = Path(__file__).resolve().parents[1]
report_path = ROOT / 'layout-comparison-result.json'
report = json.loads(report_path.read_text())
pairs = report['pairs']
assert len(pairs) == 6
assert report['outcome'] == 'local-directional-observation'
assert report['invalid'] == report['missing'] == 0 and report['equivalentWork']
before = [p['interleavedMs'] for p in pairs]
after = [p['batchedMs'] for p in pairs]
bg, text, muted = '#0d131a', '#edf2f7', '#aebdcd'
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 18,
                     'text.color': text, 'axes.labelcolor': text,
                     'xtick.color': muted, 'ytick.color': text})
fig = plt.figure(figsize=(19.2, 10.8), dpi=100, facecolor=bg)
fig.text(.065, .93, 'Same work. Lower observed interaction duration.', fontsize=33, weight='bold')
fig.text(.065, .88, 'Read width once before writing 120 card widths', fontsize=23, color=muted)
fig.text(.065, .825,
         f"Median: {statistics.median(before):g} → {statistics.median(after):g} ms"
         '     ·     6/6 pairs lower     ·     0 missing / invalid', fontsize=23)
ax = fig.add_axes([.19, .27, .72, .48], facecolor=bg)
for index, pair in enumerate(pairs):
    y = 5 - index
    a, b = pair['interleavedMs'], pair['batchedMs']
    ax.plot([b, a], [y, y], color='#8190a2', linewidth=3, zorder=1)
    ax.scatter(a, y, s=160, color='#ffbe63', label='Interleaved' if index == 0 else None, zorder=3)
    ax.scatter(b, y, s=160, color='#5eead4', marker='s', label='Batched' if index == 0 else None, zorder=3)
    ax.text(b - 3, y + .21, str(b), ha='right', fontsize=18, color='#5eead4')
    ax.text(a + 3, y + .21, f"{a}   (Δ {pair['differenceMs']:+g})", fontsize=18, color='#ffbe63')
ax.set_yticks(range(6), [f"Pair {i + 1}  ·  {'I/B' if i % 2 == 0 else 'B/I'}"
                         for i in reversed(range(6))])
ax.set_xlim(0, max(before) + 34)
ax.set_ylim(-.6, 5.7)
ax.xaxis.set_major_locator(MultipleLocator(40))
ax.set_xlabel('Observed Event Timing interaction maximum · ms (lower is better)', labelpad=16)
ax.grid(axis='x', color='#354153', alpha=.65)
for spine in ax.spines.values():
    spine.set_visible(False)
ax.tick_params(axis='both', length=0, pad=12)
ax.legend(loc='lower right', bbox_to_anchor=(1, 1.02), frameon=False, ncol=2, labelcolor=text)
fig.text(.065, .145, 'All six pairs retained, including 176 ms. Same final text, order and dimensions.',
         fontsize=20)
fig.text(.065, .10, 'Chrome 157 · headless · CPU 4× · production profiling build · fresh process per click · no tracing',
         fontsize=17, color=muted)
fig.text(.065, .062, 'Event Timing: 8 ms granularity, threshold 16 ms. Local comparison; not field INP or physical presentation.',
         fontsize=17, color=muted)
fig.text(.065, .027, 'Diagnostic Chrome traces on the preceding slide are separate recordings.',
         fontsize=16, color=muted)
outputs = [ROOT / 'figures/layout-comparison.svg',
           ROOT.parent / 'graph/src/assets/measurements/Layout-comparison.png']
for output in outputs:
    fig.savefig(output, facecolor=bg)
manifest = {'input': 'web-case/layout-comparison-result.json',
            'inputSha256': hashlib.sha256(report_path.read_bytes()).hexdigest(),
            'matplotlib': matplotlib.__version__,
            'plotSourceSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
            'outputs': {str(p.relative_to(ROOT.parent)): hashlib.sha256(p.read_bytes()).hexdigest()
                        for p in outputs}}
(ROOT / 'figures/layout-comparison-sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
print(json.dumps(manifest))
