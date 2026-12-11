// Lab-only: event IDs remain local to action reports.
(() => {
  const attempts = new Map();
  const eventIds = new WeakMap();
  let nextId = 0;
  const expected = ['notebook', 'mug', 'lamp'];
  function report(attempt, outcome) {
    navigator.sendBeacon('/rum', JSON.stringify({
      action: 'catalog.sort', outcome, attemptId: attempt.id, windowMs: 1200,
      inputMs: attempt.start, mode: document.documentElement.dataset.mode,
      scenario: new URLSearchParams(location.search).get('scenario'),
    }));
  }
  function finish(attempt, outcome) {
    if (!attempts.has(attempt.id)) return;
    clearTimeout(attempt.timer);
    attempts.delete(attempt.id);
    report(attempt, outcome);
  }
  document.addEventListener('click', event => {
    if (!event.isTrusted || event.target.closest('button')?.textContent.trim() !== 'Price: low to high') return;
    const attempt = { id: ++nextId, start: performance.now(), timer: null };
    eventIds.set(event, attempt.id);
    attempts.set(attempt.id, attempt);
    report(attempt, 'attempt');
    attempt.timer = setTimeout(() => finish(attempt, 'no_success_within_window'), 1200);
  }, true);
  window.__earlyMonitor = {
    handled(event) {
      const attempt = attempts.get(eventIds.get(event));
      if (!attempt) return;
      requestAnimationFrame(() => {
        const status = document.querySelector('[role="status"]')?.textContent;
        const order = [...document.querySelectorAll('[data-product]')].map(el => el.getAttribute('data-product'));
        if (status === 'Sorted by price' && order.join(',') === expected.join(',')) finish(attempt, 'observed_success');
      });
    },
  };
  addEventListener('pagehide', () => {
    for (const attempt of attempts.values()) finish(attempt, 'observation_interrupted');
  });
})();
