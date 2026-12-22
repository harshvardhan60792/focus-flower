// Always-on-top mini widget using the Document Picture-in-Picture API (Chrome/Edge 116+).
// Shows the growing flower, timer, status and a few buttons in a small floating window.
import { Flower } from './flower.js';
import { dur } from './worklog.js';
import { Q } from './app/quality.js';

export const widgetSupported = () => typeof window !== 'undefined' && 'documentPictureInPicture' in window;

import { ICONS } from './icons.js';

// Layout: a flex column. The flower canvas takes whatever height is left, so the widget scales from ~200x260 to ~360x480+.
const WIDGET_CSS = `
html, body { margin: 0; height: 100%; background: #07060b; color: #f6efe9; overflow: hidden; user-select: none; font-family: Inter, system-ui, sans-serif; }
.w { display: flex; flex-direction: column; height: 100%; box-sizing: border-box; padding: 6px 10px 10px; gap: 4px; }
.w [hidden] { display: none !important; }
.w .stage { position: relative; flex: 1 1 0; min-height: 56px; }
.w canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.w .phase { position: absolute; top: 2px; left: 0; right: 0; font-size: 10.5px; text-transform: uppercase; letter-spacing: 2.5px; color: var(--accent); text-align: center; pointer-events: none; }
.w .phase.break { color: var(--good); }
.w .clock { flex: none; font-family: var(--mono); font-size: clamp(28px, min(17vw, 9.5vh), 54px); font-weight: 300; letter-spacing: -1px; text-align: center; line-height: 1; font-variant-numeric: tabular-nums; }
.w .st { flex: none; display: flex; justify-content: center; align-items: center; gap: 7px; font-size: 12px; color: var(--muted); min-width: 0; }
.w .st span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.w .st i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--good); box-shadow: 0 0 10px var(--good); }
.w .st.lookingAway i, .w .st.calibrating i { background: var(--warn); box-shadow: 0 0 10px var(--warn); }
.w .st.phone i, .w .st.away i { background: var(--bad); box-shadow: 0 0 10px var(--bad); }
.w .st.sleepy i { background: var(--sleep); box-shadow: 0 0 10px var(--sleep); }
.w .st.meeting i { background: #b48cff; box-shadow: 0 0 10px #b48cff; }
.w .st.interrupted i { background: var(--warn); box-shadow: none; opacity: .7; }
.w .st.off i, .w .st.paused i, .w .st.unknown i, .w .st.camBusy i { background: var(--muted); box-shadow: none; }
.w .score { flex: none; text-align: center; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.w .task { flex: none; display: flex; align-items: center; gap: 8px; padding: 3px 8px 3px 4px; border-radius: 999px; background: rgba(255,255,255,.05); border: 1px solid var(--line); font-size: 12px; min-width: 0; }
.w .task span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.w .task button { flex: none; width: 24px; height: 24px; padding: 0; border-radius: 50%; border: 1px solid var(--good); background: transparent; color: var(--good); cursor: pointer; display: grid; place-items: center; }
.w .task button svg { width: 14px; height: 14px; }
.w .task button:hover:not(:disabled) { background: var(--good); color: #07110b; }
.w .task button:disabled { opacity: .3; cursor: default; }
.w .task small { flex: none; color: var(--muted); font-size: 11px; }
.w .goal { flex: none; display: flex; align-items: center; gap: 8px; font-size: 10.5px; color: var(--muted); }
.w .goal b { font-weight: 500; letter-spacing: .5px; text-transform: uppercase; font-size: 9.5px; }
.w .gbar { flex: 1; height: 4px; border-radius: 4px; background: rgba(255,255,255,.1); overflow: hidden; }
.w .gbar i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, var(--accent2), var(--accent)); transition: width .6s; }
.w .gt { white-space: nowrap; }
.w .np { flex: none; text-align: center; font-size: 11px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.w .bf { flex: none; height: 32px; border-radius: 999px; border: 0; background: var(--good); color: #07110b; font-weight: 600; font-size: 13px; cursor: pointer; }
.w .bf[hidden] { display: none; }
.w .phase.off { color: #b48cff; }
.w .btns { flex: none; display: flex; gap: 5px; margin-top: 2px; }
.w .btns button { flex: 1 1 0; min-width: 0; height: 32px; padding: 0; border-radius: 999px; border: 1px solid var(--line); background: rgba(255,255,255,.05); color: #f6efe9; cursor: pointer; display: grid; place-items: center; }
.w .btns button svg, .w .task button svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.w .btns button svg { width: 16px; height: 16px; }
.w .btns button:hover:not(:disabled) { background: rgba(255,255,255,.12); }
.w .btns button:disabled { opacity: .35; cursor: default; }
.w .btns button.on { border-color: #b48cff; background: rgba(180,140,255,.22); }
.w .btns button.cm.on { border-color: var(--muted); background: rgba(255,255,255,.1); color: var(--muted); }
.w .btns button.pz.on { border-color: var(--warn); background: rgba(255,200,90,.16); }
.w .btns .fin { background: var(--accent); color: #1a0710; border-color: transparent; }
.w button:focus-visible { outline: 2px solid var(--accent2); outline-offset: 2px; }
/* compact: small windows drop the secondary lines */
@media (max-height: 300px) { .w .score, .w .np { display: none; } .w .phase { font-size: 9.5px; } .w .goal b { display: none; } }
@media (max-width: 230px) { .w .btns { gap: 3px; } .w .btns button { height: 28px; } .w .btns button svg { width: 14px; height: 14px; } .w .st { font-size: 11px; } }
@media (min-width: 330px) and (min-height: 420px) { .w { padding: 10px 16px 16px; gap: 7px; } .w .btns button { height: 38px; } .w .btns button svg { width: 18px; height: 18px; } .w .st { font-size: 13.5px; } .w .score { font-size: 12.5px; } .w .task { font-size: 13.5px; } .w .goal { font-size: 12px; } }
`;

// Copy the app's CSS (and its variables) into the PiP document.
function copyStyles(from, to) {
  for (const sheet of from.styleSheets) {
    try {
      const css = [...sheet.cssRules].map((r) => r.cssText).join('\n');
      const el = to.createElement('style'); el.textContent = css; to.head.appendChild(el);
    } catch {
      if (sheet.href) { const l = to.createElement('link'); l.rel = 'stylesheet'; l.href = sheet.href; to.head.appendChild(l); }
    }
  }
  const extra = to.createElement('style'); extra.textContent = WIDGET_CSS; to.head.appendChild(extra);
  const cs = getComputedStyle(from.documentElement);
  for (const v of ['--accent', '--accent2']) to.documentElement.style.setProperty(v, cs.getPropertyValue(v));
}

// model(): current view data. actions: { togglePause, takeBreak, finish }.
export async function openWidget({ model, actions, onClose }) {
  const pip = await window.documentPictureInPicture.requestWindow({ width: 260, height: 340 });
  const doc = pip.document;
  doc.title = 'Focus Flower';
  copyStyles(document, doc);

  const btn = (cls, icon, label, hidden = false) => `<button class="${cls}" title="${label}" aria-label="${label}"${hidden ? ' hidden' : ''}>${ICONS[icon]}</button>`;
  doc.body.innerHTML = `<div class="w">
    <div class="stage"><canvas></canvas><div class="phase"></div></div>
    <div class="clock" role="timer">--:--</div>
    <div class="st" role="status"><i></i><span></span></div>
    <div class="score"></div>
    <div class="task" hidden><button class="tk" title="Mark current task done" aria-label="Mark current task done">${ICONS.done}</button><span class="tt"></span><small class="tc"></small></div>
    <div class="goal" title="Today's focus goal"><b>Today</b><div class="gbar"><i></i></div><span class="gt"></span></div>
    <div class="np" hidden></div>
    <button class="bf" hidden>Back to focus</button>
    <div class="btns">${btn('pz', 'pause', 'Pause')}${btn('br', 'brk', 'Take a break')}${btn('mt', 'meet', 'Meeting (M)', true)}${btn('lu', 'away', 'Away / lunch (L)')}${btn('cm', 'cam', 'Camera on: switch to timer only (K)')}${btn('it', 'bolt', 'Log an interruption (I)', true)}${btn('mu', 'music', 'Play music (P)')}${btn('fin', 'stop', 'Finish session')}</div>
  </div>`;
  const q = (s) => doc.querySelector(s);
  const canvas = q('canvas'), c2 = canvas.getContext('2d');
  const dpr = Math.min(2, pip.devicePixelRatio || 1);
  let cw = 260, ch = 150;
  let workMode = false;
  const fit = () => {
    const r = canvas.getBoundingClientRect();
    cw = Math.max(40, Math.round(r.width)); ch = Math.max(40, Math.round(r.height));
    canvas.width = cw * dpr; canvas.height = ch * dpr; c2.setTransform(dpr, 0, 0, dpr, 0, 0);
    paint();                                                 // a resized canvas is blank
  };

  let flower = null, flowerKey = '', growth = 0, health = 1, stopped = false, last = 0, reduced = false;
  const fmtDur = dur;
  const text = (s, v) => { const e = q(s), t = String(v); if (e.textContent !== t) e.textContent = t; };
  const icon = (s, name) => { const e = q(s); if (e.dataset.ico !== name) { e.dataset.ico = name; e.innerHTML = ICONS[name]; } };
  const setFlower = (m) => {
    const key = m.seed + ':' + m.palette;
    if (key !== flowerKey) { flowerKey = key; flower = new Flower({ seed: m.seed, palette: m.palette, petals: 8, density: 0.45 }); growth = m.growth; }
  };

  function update() {
    if (stopped) return;
    const m = model(); if (!m) return;
    setFlower(m);
    text('.phase', m.phaseLabel);
    q('.phase').classList.toggle('break', m.isBreak);
    q('.phase').classList.toggle('off', !!m.offBusy);
    q('.bf').hidden = !m.isBreak;
    text('.clock', m.clock);
    q('.st').className = 'st ' + m.state;
    text('.st span', m.statusText);
    if (!!m.work !== workMode) {                       // Work layout: shorter flower, task row, Meeting / interruption buttons
      workMode = !!m.work; fit();
      q('.task').hidden = !workMode; q('.mt').hidden = !workMode; q('.it').hidden = !workMode; q('.br').hidden = workMode;
    }
    if (m.work) {
      text('.score', `✓ ${m.work.done}/${m.work.total} tasks · ⚡ ${m.work.ints} · ✿ ${m.score}%`);
      text('.tt', m.work.task); q('.tt').title = m.work.task;
      q('.tk').disabled = !m.work.canDone;
      q('.mt').classList.toggle('on', m.work.meeting);
      q('.mt').disabled = m.isBreak; q('.it').disabled = m.isBreak;
    } else text('.score', `✿ ${m.score}% focus · ${m.grown}% grown`);
    if (m.note) text('.score', m.note);                // meeting / away: the focus clock is paused and says where
    icon('.pz', m.paused ? 'play' : 'pause');
    q('.pz').title = q('.pz').ariaLabel = m.paused ? 'Resume' : 'Pause'; q('.pz').classList.toggle('on', !!m.paused);
    reduced = !!m.reduced;
    q('.lu').classList.toggle('on', m.away); q('.lu').disabled = m.isBreak || (m.offBusy && !m.away);
    q('.lu').title = q('.lu').ariaLabel = m.away ? 'Back from away (L)' : 'Away / lunch (L)';
    text('.gt', `${fmtDur(m.goal.done)} / ${fmtDur(m.goal.target)}`);
    q('.gbar i').style.width = Math.round(Math.min(1, m.goal.done / Math.max(1, m.goal.target)) * 100) + '%';
    q('.br').disabled = m.isBreak;
    icon('.cm', m.cam ? 'cam' : 'camoff'); q('.cm').classList.toggle('on', !m.cam);
    q('.cm').title = q('.cm').ariaLabel = m.cam ? 'Camera on: switch to timer only (K)' : 'Timer only: turn the camera on (K)';
    const mu = m.music;
    q('.np').hidden = !mu.playing; text('.np', mu.playing ? '♪ ' + mu.title : '');
    q('.mu').classList.toggle('on', mu.playing);
    q('.mu').title = q('.mu').ariaLabel = mu.playing ? 'Pause music (P)' : 'Play music (P)';
    update.m = m;
  }

  function paint(now = performance.now()) {
    const m = update.m;
    if (!m || !flower) return;
    const dt = Math.min(Q.p.still ? 2 : 0.5, (now - last) / 1000 || 0.05);
    last = now;
    growth += (m.growth - growth) * Math.min(1, dt * 2);
    health += ((m.healthy ? 1 : 0.15) - health) * Math.min(1, dt * 1.5);
    c2.clearRect(0, 0, cw, ch);
    const still = reduced || Q.p.still;
    flower.draw(c2, cw, ch, now / 1000, { growth, health, scale: 1.15, cx: cw / 2, baseY: ch * 0.98, spin: !still, twinkle: !still && Q.p.twinkle, quality: Q.p });
  }

  // Draw with the PiP window's own timers (the main page's stop when hidden), at the rate of the quality tier.
  function loop(now) {
    if (stopped) return;
    const gap = 1000 / Math.min(Q.p.widgetFps, reduced ? 10 : 30);
    const t0 = performance.now();
    paint(now);
    Q.noteDraw(performance.now() - t0, gap);
    pip.setTimeout(() => pip.requestAnimationFrame(loop), gap - 12);
  }

  q('.pz').onclick = () => { actions.togglePause(); update(); };
  q('.br').onclick = () => { actions.takeBreak(); update(); };
  q('.bf').onclick = () => { actions.endBreak(); update(); };
  q('.tk').onclick = () => { actions.completeTask(); update(); };
  q('.mt').onclick = () => { actions.toggleMeeting(); update(); };
  q('.it').onclick = () => { actions.interrupt(); update(); };
  q('.cm').onclick = () => { actions.toggleCamera(); update(); };
  q('.lu').onclick = () => { actions.toggleAway(); update(); };
  q('.mu').onclick = () => { actions.toggleMusic(); update(); };
  doc.addEventListener('keydown', (e) => { if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); actions.toggleMusic(); update(); } });
  q('.fin').onclick = () => { actions.finish(); pip.close(); };

  pip.addEventListener('pagehide', () => { stopped = true; onClose?.(); });
  update();
  fit(); pip.addEventListener('resize', fit);
  if (typeof pip.ResizeObserver === 'function') new pip.ResizeObserver(fit).observe(canvas.parentElement);
  pip.requestAnimationFrame(loop);
  return { win: pip, update, close: () => { try { pip.close(); } catch { /* already closed */ } } };
}
