// Dedicated worker that posts 'tick' on a steady interval.
// Worker timers are not throttled like page timers when the tab is hidden,
// so session logic keeps running in the background.
let id = null;
onmessage = (e) => {
  const { cmd, ms } = e.data || {};
  clearInterval(id);
  id = null;
  if (cmd === 'start') id = setInterval(() => postMessage('tick'), ms || 200);
};
