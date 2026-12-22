// Dedicated worker that posts 'tick' on a steady interval.
// Worker timers are not throttled like page timers when the tab is hidden,
// so session logic keeps running in the background.
let id = null, first = null;
onmessage = (e) => {
  const { cmd, ms, at } = e.data || {};
  clearInterval(id); clearTimeout(first);
  id = first = null;
  if (cmd !== 'start') return;
  const run = () => { id = setInterval(() => postMessage('tick'), ms || 200); };
  if (at == null) { run(); return; }
  // line the ticks up with `at` (ms within the second), a hair after it
  first = setTimeout(() => { postMessage('tick'); run(); }, ((at + 30 - Date.now()) % 1000 + 1000) % 1000);
};
