// Always-on-top mini widget using the Document Picture-in-Picture API (Chrome/Edge 116+).
// Shows the growing flower, timer, status and a few buttons in a small floating window.
import { Flower } from './flower.js';

export const widgetSupported = () => typeof window !== 'undefined' && 'documentPictureInPicture' in window;

const WIDGET_CSS = `
html, body { margin: 0; height: 100%; background: #07060b; color: #f6efe9; overflow: hidden; user-select: none; }
.w { display: flex; flex-direction: column; height: 100%; }
.w canvas { display: block; width: 100%; height: 150px; flex: none; }
.w .phase { font-size: 11px; text-transform: uppercase; letter-spacing: 2.5px; color: var(--accent); text-align: center; margin-top: 2px; }
.w .phase.break { color: var(--good); }
.w .clock { font-family: var(--mono); font-size: 46px; font-weight: 300; letter-spacing: -1px; text-align: center; line-height: 1.1; font-variant-numeric: tabular-nums; }
.w .st { display: flex; justify-content: center; align-items: center; gap: 8px; font-size: 12.5px; margin: 4px 0 2px; color: var(--muted); }
.w .st i { width: 8px; height: 8px; border-radius: 50%; background: var(--good); box-shadow: 0 0 10px var(--good); }
.w .st.lookingAway i, .w .st.calibrating i { background: var(--warn); box-shadow: 0 0 10px var(--warn); }
.w .st.phone i, .w .st.away i { background: var(--bad); box-shadow: 0 0 10px var(--bad); }
.w .st.sleepy i { background: var(--sleep); box-shadow: 0 0 10px var(--sleep); }
.w .st.meeting i { background: #b48cff; box-shadow: 0 0 10px #b48cff; }
.w .st.interrupted i { background: var(--warn); box-shadow: none; opacity: .7; }
.w .st.off i, .w .st.paused i, .w .st.unknown i, .w .st.camBusy i { background: var(--muted); box-shadow: none; }
.w .score { text-align: center; font-size: 12px; color: var(--muted); }
.w .task { display: flex; align-items: center; gap: 8px; margin: 6px 12px 0; padding: 5px 6px 5px 10px; border-radius: 12px; background: rgba(255,255,255,.05); border: 1px solid var(--line); font-size: 12.5px; }
.w .task span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.w .task button { flex: none; width: 26px; height: 26px; border-radius: 50%; border: 1px solid var(--good); background: transparent; color: var(--good); cursor: pointer; font-size: 14px; line-height: 1; }
.w .task button:hover { background: var(--good); color: #07110b; }
.w .task button:disabled { opacity: .3; cursor: default; background: transparent; color: var(--good); }
.w .task small { flex: none; color: var(--muted); font-size: 11px; }
.w .goal { display: flex; align-items: center; gap: 8px; margin: 6px 14px 0; font-size: 11.5px; color: var(--muted); }
.w .gbar { flex: 1; height: 5px; border-radius: 5px; background: rgba(255,255,255,.1); overflow: hidden; }
.w .gbar i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, var(--accent2), var(--accent)); }
.w button:focus-visible { outline: 2px solid var(--accent2); outline-offset: 2px; }
.w .btns button.on { border-color: #b48cff; background: rgba(180,140,255,.2); }
.w .btns { display: flex; gap: 6px; padding: 10px 12px 12px; margin-top: auto; }
.w .btns button { flex: 1; padding: 8px 4px; font-size: 12.5px; border-radius: 999px; border: 1px solid var(--line); background: rgba(255,255,255,.05); cursor: pointer; }
.w .btns button:hover { background: rgba(255,255,255,.1); }
.w .btns button:disabled { opacity: .4; cursor: default; }
.w .btns .fin { background: var(--accent); color: #1a0710; border-color: transparent; font-weight: 600; }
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
  const pip = await window.documentPictureInPicture.requestWindow({ width: 260, height: 372 });
  const doc = pip.document;
  doc.title = 'Focus Flower';
  copyStyles(document, doc);

  doc.body.innerHTML = `<div class="w">
    <canvas></canvas>
    <div class="phase"></div><div class="clock">--:--</div>
    <div class="st"><i></i><span></span></div>
    <div class="score"></div>
    <div class="goal" title="Today's focus goal"><div class="gbar"><i></i></div><span class="gt"></span></div>
    <div class="task" hidden><button class="tk" title="Mark current task done" aria-label="Mark current task done">✓</button><span class="tt"></span><small class="tc"></small></div>
    <div class="btns"><button class="pz">Pause</button><button class="br">Break</button><button class="mt" hidden title="Meeting (M)" aria-label="Meeting">📞</button><button class="lu" title="Away / lunch (L)" aria-label="Away or lunch">🍴</button><button class="it" hidden title="Log an interruption (I)" aria-label="Log an interruption">⚡</button><button class="fin">Finish</button></div>
  </div>`;
  const q = (s) => doc.querySelector(s);
  const canvas = q('canvas'), c2 = canvas.getContext('2d');
  const dpr = Math.min(2, pip.devicePixelRatio || 1);
  let cw = 260, ch = 150;
  let workMode = false;
  const fit = () => { cw = pip.innerWidth || 260; canvas.width = cw * dpr; canvas.height = ch * dpr; c2.setTransform(dpr, 0, 0, dpr, 0, 0); };
  fit(); pip.addEventListener('resize', fit);

  let flower = null, flowerKey = '', growth = 0, health = 1, stopped = false, last = 0, reduced = false;
  const fmtDur = (sec) => { const m = Math.round(sec / 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`; };
  const setFlower = (m) => {
    const key = m.seed + ':' + m.palette;
    if (key !== flowerKey) { flowerKey = key; flower = new Flower({ seed: m.seed, palette: m.palette, petals: 8, density: 0.45 }); growth = m.growth; }
  };

  function update() {
    if (stopped) return;
    const m = model(); if (!m) return;
    setFlower(m);
    q('.phase').textContent = m.phaseLabel;
    q('.phase').classList.toggle('break', m.isBreak);
    q('.clock').textContent = m.clock;
    q('.st').className = 'st ' + m.state;
    q('.st span').textContent = m.statusText;
    if (!!m.work !== workMode) {                       // Work layout: shorter flower, task row, Meeting / interruption buttons
      workMode = !!m.work; ch = workMode ? 112 : 150; canvas.style.height = ch + 'px'; fit();
      q('.task').hidden = !workMode; q('.mt').hidden = !workMode; q('.it').hidden = !workMode; q('.br').hidden = workMode;
    }
    if (m.work) {
      q('.score').textContent = `✓ ${m.work.done}/${m.work.total} tasks · ⚡ ${m.work.ints} · ✿ ${m.score}%`;
      q('.tt').textContent = m.work.task; q('.tt').title = m.work.task;
      q('.tk').disabled = !m.work.canDone;
      q('.mt').classList.toggle('on', m.work.meeting);
      q('.mt').disabled = m.isBreak; q('.it').disabled = m.isBreak;
    } else q('.score').textContent = `✿ ${m.score}% focus · ${m.grown}% grown`;
    q('.pz').textContent = m.paused ? 'Resume' : 'Pause';
    reduced = !!m.reduced;
    q('.lu').classList.toggle('on', m.away); q('.lu').disabled = m.isBreak || (m.offBusy && !m.away);
    q('.lu').title = m.away ? 'Back from away (L)' : 'Away / lunch (L)';
    q('.gt').textContent = `${fmtDur(m.goal.done)} / ${fmtDur(m.goal.target)}`;
    q('.gbar i').style.width = Math.round(Math.min(1, m.goal.done / Math.max(1, m.goal.target)) * 100) + '%';
    q('.br').disabled = m.isBreak;
    update.m = m;
  }

  // Draw with the PiP window's own rAF (the main page's rAF stops when hidden). ~20 fps.
  function loop(now) {
    if (stopped) return;
    const dt = Math.min(0.25, (now - last) / 1000 || 0.05);
    if (now - last >= (reduced ? 100 : 50)) {
      last = now;
      const m = update.m;
      if (m && flower) {
        growth += (m.growth - growth) * Math.min(1, dt * 2);
        const target = m.healthy ? 1 : 0.15;
        health += (target - health) * Math.min(1, dt * 1.5);
        c2.fillStyle = '#0b0910'; c2.fillRect(0, 0, cw, ch);
        flower.draw(c2, cw, ch, now / 1000, { growth, health, scale: 1.0, cx: cw / 2, baseY: ch * 0.97, spin: !reduced, twinkle: !reduced });
      }
    }
    pip.requestAnimationFrame(loop);
  }

  q('.pz').onclick = () => { actions.togglePause(); update(); };
  q('.br').onclick = () => { actions.takeBreak(); update(); };
  q('.tk').onclick = () => { actions.completeTask(); update(); };
  q('.mt').onclick = () => { actions.toggleMeeting(); update(); };
  q('.it').onclick = () => { actions.interrupt(); update(); };
  q('.lu').onclick = () => { actions.toggleAway(); update(); };
  q('.fin').onclick = () => { actions.finish(); pip.close(); };

  pip.addEventListener('pagehide', () => { stopped = true; onClose?.(); });
  update();
  pip.requestAnimationFrame(loop);
  return { win: pip, update, close: () => { try { pip.close(); } catch { /* already closed */ } } };
}
