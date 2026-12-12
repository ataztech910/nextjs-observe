/**
 * Performance is the experiment run archive: frozen captures and external reports from a performance harness. It has
 * nothing to show unless the observer was started with --capture-dir (or a report directory), so the menu leaves it
 * out until then — and while the answer is not in yet, so the tab does not flash in and out.
 */
export function showsPerformance(features: { runs: boolean; reports: boolean } | undefined): boolean {
  return Boolean(features?.runs || features?.reports)
}
