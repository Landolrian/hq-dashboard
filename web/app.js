// Phone dashboard screens. Served by the mailbox worker; the iOS shell also keeps a bundled copy for offline.
// All network + signing goes through the native shell (window.native). Keys never reach this code.
'use strict';

// ------------------------------------------------------------ native bridge (with a browser demo fallback)
const N = (() => {
  if (window.webkit?.messageHandlers?.native) {
    let n = 0; const waiting = {};
    window.__nativeCb = (id, ok, data) => { const w = waiting[id]; if (!w) return; delete waiting[id]; ok ? w.res(data) : w.rej(new Error(data?.error || data || 'failed')); };
    return { real: true, call: (op, args = {}) => new Promise((res, rej) => { const id = ++n; waiting[id] = { res, rej }; window.webkit.messageHandlers.native.postMessage({ id, op, args }); }) };
  }
  // Browser preview: ?demo shows made-up numbers so the screens can be checked headless. Never used in the app.
  const demo = new URLSearchParams(location.search).has('demo');
  return { real: false, call: async (op, args = {}) => {
    if (op === 'status') return { paired: demo, device: 'Preview' };
    if (op === 'api') {
      if (!demo) throw new Error('not paired');
      if (args.path.startsWith('/api/detail?game=')) return { status: 200, data: window.__DETAIL?.[decodeURIComponent(args.path.split('=')[1])] || { empty: true } };
      if (args.path === '/api/state') return { status: 200, data: window.DEMO_STATE || (window.DEMO_STATE = demoState()) };
      if (args.path.startsWith('/api/results')) return { status: 200, data: { results: demoResults, pending: [] } };
      if (args.path === '/api/alerts') return { status: 200, data: { prefs: { usage: false }, alerts: [
        { n: 6, at: Date.now() - 6e4, kind: 'show', title: 'Claude wants to show you Sky Racer playtest', body: 'localhost:4173', target: { tab: 'local', port: 4173, title: 'Sky Racer playtest' } },
        { n: 5, at: Date.now() - 2e5, kind: 'waiting', title: 'C needs you', body: 'Want it on TestFlight?', target: { tab: 'home', win: 's3' } },
        { n: 4, at: Date.now() - 9e5, kind: 'sale', title: '💸 $4.99 Tiny Tavern', body: 'Welcome starter bundle · $27.00 today', target: { tab: 'home' } },
        { n: 3, at: Date.now() - 4e6, kind: 'deploy', title: 'Sky Racer push 12.2 is live', body: 'sky-racer.example · the project lead', target: { tab: 'home' } },
        { n: 2, at: Date.now() - 9e7, kind: 'site', title: 'cave-quest.example is back up', body: 'Cave Quest', target: { tab: 'games', game: 'cave-quest' } }] } };
      return { status: 200, data: { ok: true } };
    }
    if (op === 'command') { const id = String(Date.now()); demoResults.unshift({ id, done: true, kind: args.kind, args: args.args, out: args.kind === 'ask' ? 'Here is what I can see: your dashboard is up, and two windows need your attention.' : args.kind === 'startdev' ? JSON.stringify({port:4173,project:'Sky Racer'}) : args.kind === 'shell' ? 'demo output for: ' + args.args.cmd : 'Sent.', code: 0, at: Date.now() }); return { ok: true, id }; }
    if (op === 'voiceStart') return { text: 'how is the sky-racer push going' };
    return { ok: true };
  } };
})();
const demoResults = [];

// ------------------------------------------------------------ tiny helpers
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => n == null ? '–' : Number(n).toLocaleString('en-US');
const money = c => c == null ? '–' : '$' + (c / 100 >= 1000 ? Math.round(c / 100).toLocaleString('en-US') : (c % 100 ? (c / 100).toFixed(2) : (c / 100).toFixed(0)));
const ago = t => { if (!t) return 'never'; const s = Math.max(0, (Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; };
const words = n => n == null ? '–' : n >= 1e9 ? (n / 1e9).toFixed(1) + ' billion' : n >= 1e6 ? Math.round(n / 1e6) + ' million' : fmt(n);
const place = w => String(w || '').replace(/[-_]v\d+$/i, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const dayName = i => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return i === 6 ? 'Today' : i === 5 ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
const tok = n => n == null ? '–' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
function toast(t, ms = 2200) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => el.hidden = true, ms); }
const haptic = s => localStorage.haptics === 'off' ? Promise.resolve() : N.call('haptic', { style: s || 'light' }).catch(() => {});

function spark(vals, color, w = 92, h = 34) {
  const v = (vals || []).map(x => +x || 0); if (v.length < 2) return `<svg width="${w}" height="${h}"></svg>`;
  const max = Math.max(...v, 1), min = Math.min(...v, 0), sx = (w - 4) / (v.length - 1), y = x => h - 4 - (x - min) / (max - min || 1) * (h - 8);
  const pts = v.map((x, i) => `${(2 + i * sx).toFixed(1)},${y(x).toFixed(1)}`).join(' ');
  const id = 'g' + color.slice(1);
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".25"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><polygon class="ar" points="2,${h} ${pts} ${w - 2},${h}" fill="url(#${id})"/><polyline class="ln" pathLength="1" points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="filter:drop-shadow(0 0 4px ${color}88)"/><circle class="hd" cx="${(2 + (v.length - 1) * sx).toFixed(1)}" cy="${y(v[v.length - 1]).toFixed(1)}" r="2.6" fill="${color}" style="filter:drop-shadow(0 0 5px ${color})"/></svg>`;
}
function change(today, prev) {
  if (!prev || today == null) return '';
  const p = Math.round((today - prev) / prev * 100);
  return p >= 0 ? `<span class="up">▲ ${p}%</span>` : `<span class="down">▼ ${-p}%</span>`;
}

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ICON = {
  up: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  clip: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l7.9-7.9"/></svg>',
  mic: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" width="12" height="12" style="vertical-align:-1px" fill="#5dff9d"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
  batt: p => `<svg viewBox="0 0 26 14" width="20" height="11" style="vertical-align:-1px" fill="none"><rect x=".75" y=".75" width="21.5" height="12.5" rx="3.2" stroke="#7d8396" stroke-width="1.5"/><rect x="23.5" y="4.5" width="2" height="5" rx="1" fill="#7d8396"/><rect x="3" y="3" width="${Math.max(1, 17 * p / 100).toFixed(1)}" height="8" rx="1.6" fill="${p < 20 ? '#ff4d5e' : '#eef0f6'}"/></svg>`,
};
function countUp(root) {
  root.querySelectorAll('[data-count]').forEach(el => {
    const to = Number(el.dataset.count); if (!el.dataset.count || !isFinite(to) || to <= 0) return;
    const isMoney = !!el.dataset.money, t0 = performance.now(), dur = 900;
    const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 4), v = Math.round(to * e);
      el.textContent = isMoney ? money(v) : fmt(v); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}

// ------------------------------------------------------------ state
let S = null, tab = localStorage.tab === 'actions' ? 'usage' : (localStorage.tab || 'home'), gameSel = localStorage.game || null, termTarget = localStorage.termTarget || '';
const pending = new Set(JSON.parse(localStorage.pending || '[]'));
let results = JSON.parse(localStorage.results || '[]');
try { S = JSON.parse(localStorage.lastState || 'null'); } catch { S = null; }

async function api(path, method = 'GET', body) {
  const r = await N.call('api', { path, method, body });
  if (r.status === 401) throw Object.assign(new Error('not paired'), { unpaired: true });
  if (r.status >= 400) throw Object.assign(new Error(r.data?.error || 'HTTP ' + r.status), { status: r.status });
  return r.data;
}
let loadErr = null;
async function refresh() {
  try {
    S = await api('/api/state'); loadErr = null;
    localStorage.lastState = JSON.stringify(S);
    if (S.widget) N.call('widget', S.widget).catch(() => {});
    checkSales(); loadAlerts();
  } catch (e) { loadErr = e; if (e.unpaired) return showPair(); }
  const anim = firstLoad && !!S; if (anim) firstLoad = false;
  render(anim && !hadState); assistantBadge(); hadState = hadState || !!S;
}
let firstLoad = false, hadState = !!S;
async function pollResults() {
  if (!pending.size) return;
  try {
    const d = await api('/api/results?ids=' + [...pending].join(','));
    for (const r of d.results) {
      const i = results.findIndex(x => x.id === r.id); i >= 0 ? results[i] = r : results.unshift(r);
      if (r.done) pending.delete(r.id);
    }
    results = results.slice(0, 40); localStorage.results = JSON.stringify(results); localStorage.pending = JSON.stringify([...pending]);
    if (tab === 'terminal') render();
  } catch {}
}

async function command(kind, args, opts = {}) {
  try {
    const r = await N.call('command', { kind, args, reauth: !!opts.reauth });
    if (!r.ok) throw new Error(r.error || 'not sent');
    pending.add(r.id); localStorage.pending = JSON.stringify([...pending]);
    results.unshift({ id: r.id, kind, args, sentAt: Date.now() }); results = results.slice(0, 40);
    localStorage.results = JSON.stringify(results); if (tab === 'terminal') render();
    haptic('medium'); toast(opts.okText || 'Sent to the Mac');
    setTimeout(pollResults, 2500);
    return r.id;
  } catch (e) { toast('Not sent: ' + e.message, 3500); }
}

// ------------------------------------------------------------ screens
const hello = () => { const h = new Date().getHours(); return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const today = () => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }).replace(',', ' ·');

function macLine() {
  const m = S?.mac, fresh = S?.macSeen && Date.now() - S.macSeen < 120_000;
  if (!m) return `<span class="dot gray"></span>Mac not seen`;
  return `<span class="dot ${fresh ? '' : 'off'}"></span>${fresh ? 'Mac awake' : 'Mac quiet ' + ago(S.macSeen)}<br>RAM ${m.ramPct ?? '–'}% · ${m.battery != null ? (m.charging ? ICON.bolt : ICON.batt(m.battery)) + ' ' + m.battery + '%' : 'plugged in'}`;
}
function staleNote() {
  if (loadErr && S) return `<div class="stale">Offline — showing what was saved ${ago(S.now)}.</div>`;
  if (loadErr) return `<div class="stale">Can't reach the mailbox right now.</div>`;
  return '';
}

const yesNo = t => /^(want|should|ok|okay|can|do|does|is|are|shall|ready|go ahead|allow|proceed)\b/i.test(String(t || '').trim()) || /\b(want it|ok to|should i|go ahead)\b/i.test(t || '');
const GEAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
const BELL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/></svg>';
const macFresh = () => !!(S?.macSeen && Date.now() - S.macSeen < 120_000);
// The thin status line at the top of every screen: live state · HQ://screen · one fact or a button.

// The mascot: a tiny terminal face made of glyphs. Its mood follows the state; it blinks now and then.
const MOOD = { ok: ['›', '‹'], happy: ['^', '^'], alert: ['◉', '◉'], listening: ['◉', '◉'], thinking: ['•', '•'], talking: ['^', '^'], sleepy: ['-', '-'] };
function mood() { if (S?.money?.recent?.some(x => Date.now() - x.at < 10 * 60_000)) return 'happy'; if ((S?.waiting || []).length) return 'alert'; if (!macFresh()) return 'sleepy'; return 'ok'; }
const face = (m = mood(), cls = '') => { const [l, r] = MOOD[m] || MOOD.ok; return `<span class="face ${m} ${cls}" data-mood="${m}"><i class="e">${l}</i><i class="m">_</i><i class="e">${r}</i></span>`; };
setInterval(() => { if (REDUCED) return; document.querySelectorAll('.face:not(.sleepy)').forEach(f => { f.classList.add('blink'); setTimeout(() => f.classList.remove('blink'), 140); }); }, 4200);
function strip(left, name, right, cls = '') {
  return `<div class="strip ${cls}"><span class="live ${macFresh() ? '' : 'off'}">${name === 'home' ? face(mood(), 'sm') : ''}${left}</span><span class="hq"><b>HQ</b>://${name}</span><span class="r">${right}</span></div>`;
}
const recentPlayers = () => (S?.geo?.points || []).reduce((a, p) => a + (p.h1 || 0), 0);
function homeView() {
  const tot = S?.totals || {}, wait = S?.waiting || [], gs = S?.games || [];
  const m = S?.money || {}, T = S?.moneyTotal;
  const mx = Math.max(1, ...gs.map(g => g.players?.today || 0));
  const nowN = tot.playingNow ?? recentPlayers();
  const proj = w => (S?.windows || []).find(x => x.sessionId === w.sessionId) || {};
  const gameOf = w => gs.find(g => (proj(w).project || '').toLowerCase().includes(g.name.toLowerCase()));
  return `
  ${strip(macFresh() ? 'Mac linked' : 'Mac quiet ' + ago(S?.macSeen), 'home', `<button class="ib" id="bell" aria-label="Alerts">${BELL}${unread() ? `<i>${unread()}</i>` : ''}</button><button class="ib" id="gear" aria-label="Settings">${GEAR}</button>`)}
  ${staleNote()}${showBanner()}
  <button class="players" id="playersTap">
    <div class="lbl"><span>Players today ${change(tot.playersToday, tot.playersSameTimeYesterday)}</span><i>tap for detail ›</i></div>
    <div class="big" id="bigNum" data-count="${tot.playersToday ?? ''}">${fmt(tot.playersToday)}</div>
    <div class="now"><em>${fmt(nowN)}</em> ${tot.playingNow != null ? 'playing right now' : 'played in the last hour'}</div>
    <div class="split">${gs.map(g => `<div class="r" data-open-game="${esc(g.id)}"><span class="n" style="color:${g.color}">${esc(g.name)}</span><span class="bar"><span style="width:${(g.players?.today || 0) / mx * 100}%;background:${g.color};box-shadow:0 0 8px ${g.color}88"></span></span><span class="v">${g.players?.today != null ? fmt(g.players.today) : esc(g.note ? '–' : 'none')}</span></div>`).join('') || `<div class="empty">${face('sleepy')} Waiting for the Mac to send numbers…</div>`}</div>
  </button>
  <div class="sec2"><h2>Needs you · ${wait.length}</h2>
    ${wait.map(w => { const g = gameOf(w), p = proj(w); const text = (w.title || '') + ' ' + (w.ask || ''); const readyAction = /\bready\b/i.test(text) && p.project && (S?.quickActions || []).some(a => a.type === 'message' && a.toProject === p.project) ? (S?.quickActions || []).find(a => a.type === 'message' && a.toProject === p.project && (/testflight/i.test(text) ? /testflight/i.test(a.id) : /deploy|ship|website/i.test(text) && /deploy/i.test(a.id))) : null; return `<div class="ask" data-winrow="${esc(w.sessionId)}"><span class="k">${esc(w.letter)}</span><span class="tx"><span class="t">${esc(w.ask || w.title)}</span><span class="s">${g ? `<b style="color:${g.color}">${esc(g.name)}</b>` : esc(p.project || 'Window ' + w.letter)}${p.prompt ? ' · permission' : ''}${w.title && w.ask ? ' · ' + esc(w.title) : ''}</span></span>${readyAction ? `<button class="yes" data-qa="${esc(readyAction.id)}">${esc(readyAction.short)}</button>` : yesNo(w.ask) || p.prompt ? `<button class="yes" data-${p.prompt ? 'answer' : 'quick'}="${esc(w.sessionId)}" data-text="yes">Yes</button>` : ''}</div>`; }).join('') || `<div class="calm">${face()}<span>Nothing waiting on you.</span></div>`}
  </div>
  ${localSection()}
  <button class="mline" id="total"><span>$ today <b class="mtoday">${m.connected ? money(m.todayCents) : '–'}</b>${m.connected ? ` <i>${m.salesToday || 0} sale${m.salesToday === 1 ? '' : 's'}</i>` : ' <i>Stripe off</i>'}</span><span>total made <b>${T ? money(T.gross) : '–'}</b></span></button>
  `;
}
const siteDot = s => !s ? '<span class="dot gray"></span>?' : s.up ? '<span class="dot"></span>up' : '<span class="dot off"></span>down';
function usageHead() {
  const u = S?.usage?.claude, L = S?.claudeLimits;
  if (L?.weekPct != null) return `Claude ${Math.round(L.weekPct)}% this week${L.resets ? ' · resets ' + esc(L.resets) : ''}`;
  if (!u) return '';
  return `Claude ${words(u.week)} tokens · 7 days`;
}

let gRange = 'today';
function gamesView() {
  const gs = S?.games || []; if (!gs.length) return `<div class="date">${esc(today())}</div><h1>Games</h1><div class="empty">No numbers yet.</div>`;
  const g = gs.find(x => x.id === gameSel) || gs[0];
  const days = g.players?.days || [];
  const src = g.players?.sources || null, srcTot = src ? Object.values(src).reduce((a, b) => a + (b || 0), 0) : 0;
  const shades = [g.color, '#ffffff', '#8a90a3', '#c8ff5a', '#ff9ad1'];
  const wk = gRange === 'week';
  const tf = (S?.testflight || []).find(t => t.game === g.id);
  return `
  <div class="date">${esc(today())}</div><h1>Games</h1>
  <div class="pills">${gs.map(x => `<button class="pill ${x.id === g.id ? 'on' : ''}" style="${x.id === g.id ? `background:${x.color}` : `color:${x.color}`}" data-pick="${x.id}">${esc(x.name)}</button>`).join('')}</div>
  <div class="seg"><button class="${wk ? '' : 'on'}" data-range="today">Today</button><button class="${wk ? 'on' : ''}" data-range="week">7 days</button></div>
  <div class="gbig" data-open-game="${esc(g.id)}">
    <div><b style="color:${g.color}" data-morph="${(wk ? g.players?.week : g.players?.today) ?? ''}">${fmt(wk ? g.players?.week : g.players?.today)}</b><span>players</span></div>
    <div><b style="color:var(--money)" data-morph="${(wk ? g.money?.weekCents : g.money?.todayCents) ?? ''}" data-money="1">${g.money?.connected === false ? '–' : money(wk ? g.money?.weekCents : g.money?.todayCents)}</b><span>money</span></div>
  </div>
  ${g.note ? `<div class="stale">${esc(g.note)}</div>` : ''}
  ${days.length ? `<div class="chart" id="chart" style="--gc:${g.color}">
    <div class="callout" id="callout">${dayName(6)} · <b>${fmt(days[6])}</b> players</div>
    <div class="bars big">${days.map((d, i) => `<div data-i="${i}" data-v="${d}" class="${i === 6 ? 'cur' : ''}" style="--h:${Math.max(3, d / Math.max(1, ...days) * 100)}%"><em>${fmt(d)}</em><u></u><span>${esc(g.players.dayLabels?.[i] || '')}</span></div>`).join('')}</div>
    <div class="hint">Tap or drag for each day</div></div>` : ''}
  ${src && srcTot ? `<button class="card wide" id="srcTap"><h3>Where players came from</h3>
    <div class="split">${Object.entries(src).map(([k, v], i) => `<div style="width:${v / srcTot * 100}%;background:${shades[i % shades.length]}"></div>`).join('')}</div>
    <div class="legend">${Object.entries(src).map(([k, v], i) => `<span><i style="background:${shades[i % shades.length]}"></i>${esc(k)} ${fmt(v)}</span>`).join('')}</div></button>` : ''}
  <div class="facts">
    <div><span>Site</span><b>${siteDot(g.site)}${g.site?.ms ? ' <i>' + g.site.ms + ' ms</i>' : ''}</b></div>
    ${(g.details || []).map(d => `<div><span>${esc(d[0])}</span><b>${esc(d[1])}</b></div>`).join('')}
    ${tf ? `<div><span>TestFlight</span><b>build ${esc(tf.build)} <i>${esc(tf.state)}</i></b></div>` : ''}
  </div>
  ${g.notes ? `<div class="sec"><span>Player notes · ${g.notes.length}</span><span>from anyone who plays</span></div>
    ${g.notes.slice(0, 4).map((n, i) => noteRow(g, n, i)).join('') || '<div class="empty">No notes.</div>'}
    ${g.notes.length > 4 ? `<button class="more" id="allnotes">All ${g.notes.length} notes</button>` : ''}` : ''}
  `;
}
const noteRow = (g, n, i) => `<button class="pnote" data-note="${i}"><span class="q">“${esc(n.text)}”</span><span class="ctx"><b style="color:${g.color}">${esc(g.name)}</b>${n.where ? ' · ' + esc(place(n.where)) : ''} · ${ago(n.at)}</span></button>`;
function noteSheet(i) {
  const g = (S?.games || []).find(x => x.id === gameSel) || S.games[0], n = g.notes[i]; if (!n) return;
  sheet(`<div class="date">Player note</div><h2 class="quote">“${esc(n.text)}”</h2>
    <div class="facts"><div><span>Game</span><b style="color:${g.color}">${esc(g.name)}</b></div><div><span>Where</span><b>${esc(place(n.where) || 'not given')}</b></div><div><span>When</span><b>${n.at ? new Date(n.at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '–'}</b></div></div>
    <p class="lbl">Written by a player inside the game (press N). Anyone can write one, so check before acting on it.</p>`);
}
function allNotesSheet() {
  const g = (S?.games || []).find(x => x.id === gameSel) || S.games[0];
  sheet(`<div class="date">${esc(g.name)}</div><h2>Player notes</h2>${g.notes.map((n, i) => noteRow(g, n, i)).join('')}`);
}
function scrub(chart) {
  const bars = [...chart.querySelectorAll('.bars div')], co = chart.querySelector('#callout');
  let last = -1;
  const at = x => { const r = chart.querySelector('.bars').getBoundingClientRect(); return Math.max(0, Math.min(bars.length - 1, Math.floor((x - r.left) / r.width * bars.length))); };
  const show = i => { if (i === last) return; last = i; bars.forEach((b, j) => b.classList.toggle('cur', j === i)); co.innerHTML = `${dayName(i)} · <b>${fmt(+bars[i].dataset.v)}</b> players`; haptic('light'); };
  chart.addEventListener('touchstart', e => show(at(e.touches[0].clientX)), { passive: true });
  chart.addEventListener('touchmove', e => { show(at(e.touches[0].clientX)); }, { passive: true });
  chart.addEventListener('pointerdown', e => show(at(e.clientX)));
  chart.addEventListener('pointermove', e => { if (e.buttons) show(at(e.clientX)); });
}
function morph(root) {
  root.querySelectorAll('[data-morph]').forEach(el => {
    const to = Number(el.dataset.morph), from = Number(el.dataset.from || 0); if (!el.dataset.morph || !isFinite(to)) return;
    const isM = !!el.dataset.money, t0 = performance.now();
    const step = now => { const k = Math.min(1, (now - t0) / 550), e = 1 - Math.pow(1 - k, 3), v = Math.round(from + (to - from) * e); el.textContent = isM ? money(v) : fmt(v); if (k < 1) requestAnimationFrame(step); };
    if (!REDUCED) requestAnimationFrame(step);
  });
}

// Terminal: pick a window, read its conversation, talk to it, press its keys. Shell mode is tucked behind a toggle.
const SLASH = ['/btw', '/clear', '/compact', '/model', '/usage', '/resume', '/rewind', '/plan'];
const TKEYS = [['esc', 'Esc'], ['enter', 'Enter'], ['up', '↑'], ['down', '↓'], ['tab', 'Tab'], ['shifttab', '⇧Tab'], ['ctrlc', '⌃C']];
let termMode = localStorage.termMode || 'chat';
const expanded = new Set();
function md(t) {
  return esc(t).replace(/^#{1,4}\s+(.+)$/gm, '<b>$1</b>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/^\s*[-*]\s+/gm, '• ');
}
function curWin() {
  const ws = S?.windows || [];
  let w = ws.find(x => x.sessionId === termTarget);
  if (!w && ws.length) { w = ws.find(x => x.status === 'waiting') || ws[0]; termTarget = w.sessionId; }
  return w || null;
}
function terminalView() {
  return termMode === 'shell' ? shellView() : chatView();
}
function termHead(sub) {
  const w = curWin(), st = termMode === 'shell' ? 'Mac shell' : w ? `${esc(w.letter)} · ${w.status === 'working' ? 'working ' + `<i data-since="${w.since || ''}">${since(w.since)}</i>` : esc(w.status || 'idle')}` : 'no windows';
  return `${strip(st, 'term', `<button class="tbtn ${termMode === 'shell' ? 'on' : ''}" id="tshell">Shell</button>`, 'term')}${sub ? `<div class="tsub">${sub}</div>` : ''}`;
}
const SLASH_ALL = [['/btw', 'side question, does not interrupt'], ['/clear', 'start fresh'], ['/compact', 'shrink the conversation'], ['/model', 'pick the model'], ['/usage', 'plan usage'], ['/resume', 'open an older chat'], ['/rewind', 'go back to an earlier point'], ['/plan', 'plan mode'], ['/context', 'how full the memory is'], ['/cost', 'what this chat used'], ['/agents', 'manage agents'], ['/memory', 'edit memory'], ['/config', 'settings'], ['/review', 'review changes'], ['/help', 'all commands']];
const BAR = [['esc', 'Esc'], ['tab', 'Tab'], ['shifttab', '⇧Tab'], ['up', '↑'], ['down', '↓'], ['ctrlc', '⌃C'], ['slash', '/'], ['enter', '⏎']];
const PERM = [['1', 'Yes'], ['2', "Yes, and don't ask again"], ['3', 'No, tell Claude what to do instead']];
const openSteps = new Set();
function since(t) { if (!t) return ''; const s = Math.max(0, (Date.now() - t) / 1000 | 0); return s < 60 ? s + 's' : s < 3600 ? Math.floor(s / 60) + 'm ' + (s % 60) + 's' : Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm'; }
// The conversation as a terminal: › for his lines, Claude's replies under them, tool steps folded to one tappable line.
function termPane(w, n = 30) {
  const all = w.convo || w.last || [], cap = n === 30 ? (shownN[w.sessionId] || 80) : n, convo = all.slice(-cap);
  const older = all.length - convo.length;
  const texts = new Set(convo.filter(m => m.role === 'user').map(m => m.text.trim()));
  const mine = results.filter(r => r.args?.sessionId === w.sessionId && Date.now() - (r.at || r.sentAt || 0) < 5 * 60_000);
  const sending = mine.filter(r => r.kind === 'send' && !texts.has(String(r.args.text || '').trim()) && !(r.done && !r.code && Date.now() - (r.at || r.sentAt) > 90_000));
  const failed = mine.filter(r => r.kind === 'key' && r.done && r.code);
  return `<div class="tpane">${older > 0 && n === 30 ? `<button class="older" data-older="1">↑ ${fmt(older)} older messages</button>` : ''}${convo.map(m => {
    const key = m.role + m.at;
    if (m.role === 'tools') return `<button class="steps ${openSteps.has(key) ? 'open' : ''}" data-steps="${esc(key)}"><span class="sh">${openSteps.has(key) ? '▾' : '▸'} ${m.count} step${m.count > 1 ? 's' : ''} <i>${esc([...new Set(m.steps.map(x => x.n))].slice(0, 4).join(', '))}</i></span>${openSteps.has(key) ? `<span class="sl">${m.steps.map(x => `<span><b>${esc(x.n)}</b> ${esc(x.d)}</span>`).join('')}</span>` : ''}</button>`;
    const long = m.role === 'assistant' && (m.text.length > 420 || m.text.split('\n').length > 8);
    return m.role === 'user' ? `<div class="tl you">${md(m.text)}</div>`
      : `<div class="tl ai ${long ? 'long' : ''} ${expanded.has(key) ? 'open' : ''}" data-mk="${esc(key)}"><div class="tx">${md(m.text)}</div>${long ? `<i>${expanded.has(key) ? 'show less' : 'show more'}</i>` : ''}</div>`;
  }).join('') || '<div class="tl dim">No messages yet.</div>'}
  ${sending.map(r => `<div class="tl you pend">${esc(r.args.text)}<small>${r.done ? (r.code ? 'not sent: ' + esc(r.out || '') : 'sent') : 'sending…'}</small></div>`).join('')}
  ${failed.map(r => `<div class="tl err">${esc(r.out || 'Key not sent')}</div>`).join('')}
  ${w.status === 'working' ? `<div class="tl live"><span class="dot"></span>Working… <i data-since="${w.since || ''}">${since(w.since)}</i> <small>Esc to stop</small></div>` : ''}
  ${w.status === 'waiting' ? `<div class="perm"><div class="pq">${esc(w.prompt || 'Claude is asking you something.')}</div>${(w.prompt ? PERM : [['1', 'Yes'], ['2', 'No']]).map(([k, l], i) => `<button data-${w.prompt ? 'key' : 'say'}="${w.prompt ? k : l.toLowerCase()}" class="${i ? '' : 'first'}"><b>${i ? '&nbsp;' : '❯'}</b> ${k}. ${esc(l)}</button>`).join('')}</div>` : ''}
  </div>`;
}
function termInput(w, id) {
  return `<div class="tin-wrap"><div class="ac" id="${id}-ac" hidden></div>
    <div class="tprompt">${thumbs(id)}<div class="trow"><button class="clip" data-attach="${id}" aria-label="Add pictures">${ICON.clip}</button><textarea id="${id}" class="grow" rows="1" autocapitalize="off" autocorrect="on" spellcheck="false" placeholder="Message ${esc(w.letter)}…">${id === 'tin' ? esc(getDraft()) : ''}</textarea><button class="mic2" data-voice="1" aria-label="Talk">${ICON.mic}</button><button class="tsend" data-send="${id}" aria-label="Send">${ICON.up}</button>${id === 'tin' && w.status === 'working' ? '<button class="send-now" data-send-now="1">Send now</button>' : ''}</div></div>
    <div class="bar">${BAR.map(([k, l]) => `<button data-key="${k}" data-for="${id}" class="${k === 'esc' ? 'esc' : ''}">${l}</button>`).join('')}</div></div>`;
}
// Terminal layout: header (status strip + window chips) and dock never move; only the conversation scrolls.
function winChips(w) {
  const ws = S?.windows || [];
  return `<div class="chips2" id="chips2">${ws.map(x => `<button class="wc ${x.status || 'idle'} ${w && x.sessionId === w.sessionId && termMode !== 'shell' ? 'sel' : ''}" data-tt="${esc(x.sessionId)}" data-lp="${esc(x.sessionId)}"><i class="sd"></i><b>${esc(x.letter)}</b><span>${esc(winName(x))}</span>${x.agent === 'codex' ? '<em>Codex</em>' : !x.agent && x.status === 'open' ? '<em>shell</em>' : ''}</button>`).join('')}<button class="wc add" id="newwin" aria-label="New window">+</button></div>`;
}
const winName = x => (JSON.parse(localStorage.winNames || '{}')[x.sessionId]) || x.project || x.job || (x.status === 'idle' ? 'idle' : x.status === 'open' ? 'open' : '');
function chatView() {
  const w = curWin();
  const remote = S?.killSwitch ? '<span style="color:var(--bad)">phone control off</span>' : esc(w ? (w.job || '') : '');
  if (!w) return `<div class="tview"><div class="thd">${termHead('')}${winChips(null)}</div><div class="tscroll"><div class="empty big-empty">${face('sleepy', 'lg')}<span>No Claude windows open.<br>Tap + to start one.</span></div></div></div>`;
  return `<div class="tview"><div class="thd">${termHead(remote)}${winChips(w)}</div>
  <div class="tscroll" id="tscroll" data-win="${esc(w.sessionId)}">${termPane(w)}<button class="jump" id="jumpnew" hidden>↓ new</button></div>
  <div class="dock">${termInput(w, 'tin')}</div></div>`;
}
function shellView() {
  const mine = results.filter(r => r.kind === 'shell').slice().reverse();
  return `<div class="tview"><div class="thd">${termHead('Mac shell · ' + (S?.killSwitch ? '<span style="color:var(--bad)">remote off</span>' : 'runs as you'))}${winChips(curWin())}</div>
  <div class="tscroll" id="tscroll" data-win="shell"><div class="out">${mine.map(r => `<div class="blk ${seenBlk.has(r.id + (r.done ? 'd' : '')) ? '' : 'new'}"><div class="cmd">$ ${esc(r.args?.cmd)}</div>
     ${r.out != null ? `<pre>${esc(r.out)}</pre>` : ''}<div class="meta">${r.done ? (r.code ? 'exit ' + r.code + ' · ' : 'done · ') : (r.out != null ? 'running… · ' : 'waiting for the Mac… · ')}${ago(r.at || r.sentAt)}</div></div>`).join('') || '<div class="empty">Type a command. It runs on the Mac as you, with a 2 minute limit.</div>'}</div></div>
  <div class="dock"><div class="prompt"><textarea id="tin" class="sh grow" rows="1" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ls ~/Projects">${esc(getDraft())}</textarea><button id="tsend" aria-label="Run">${ICON.up}</button></div></div></div>`;
}
// Per-window draft + scroll memory (this phone only).
const drafts = JSON.parse(sessionStorage.drafts || '{}'), scrolls = {}, shownN = {};
const dkey = () => termMode === 'shell' ? '$shell' : termTarget;
function getDraft() { return drafts[dkey()] || ''; }
function setDraft(v) { drafts[dkey()] = v; sessionStorage.drafts = JSON.stringify(drafts); }
function saveScroll(sc) { scrolls[sc.dataset.win] = { top: sc.scrollTop, bottom: sc.scrollHeight - sc.scrollTop - sc.clientHeight < 40, h: sc.scrollHeight }; }
function placeScroll(force) {
  const sc = $('#tscroll'); if (!sc) return; const m = scrolls[sc.dataset.win];
  if (force || !m || m.bottom) { sc.scrollTop = sc.scrollHeight; $('#jumpnew').hidden = true; }
  else { sc.scrollTop = m.top; if (sc.scrollHeight > m.h + 4) $('#jumpnew') && ($('#jumpnew').hidden = false); }
  sc.onscroll = () => { saveScroll(sc); if (scrolls[sc.dataset.win].bottom && $('#jumpnew')) $('#jumpnew').hidden = true;
    if (sc.scrollTop < 30 && sc.querySelector('.older') && Date.now() - (loadOlder.at || 0) > 600) loadOlder(sc); };
  // swipe left/right to change window
  let sx = 0, sy = 0;
  sc.ontouchstart = e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; };
  sc.ontouchend = e => { const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; if (Math.abs(dx) > 70 && Math.abs(dy) < 45) stepWin(dx < 0 ? 1 : -1); };
  $('#chips2 .sel')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
function loadOlder(sc) {
  loadOlder.at = Date.now(); const id = sc.dataset.win; shownN[id] = (shownN[id] || 80) + 80; const h = sc.scrollHeight - sc.scrollTop;
  scrolls[id] = { top: 0, bottom: false, h: 1e9 }; render();
  const sc2 = $('#tscroll'); if (sc2) { sc2.scrollTop = sc2.scrollHeight - h; saveScroll(sc2); $('#jumpnew').hidden = true; }
}
function switchWin(id) {
  const t = $('#tin'); if (t) { setDraft(t.value); t.remove(); }
  termMode = 'chat'; localStorage.termMode = 'chat'; termTarget = id; localStorage.termTarget = id;
  const sc = $('#tscroll'); if (sc) { sc.classList.add('switching'); }
  haptic('light'); render();
}
function stepWin(d) {
  const ws = S?.windows || []; if (ws.length < 2) return;
  const i = ws.findIndex(x => x.sessionId === termTarget); switchWin(ws[(i + d + ws.length) % ws.length].sessionId);
}
function chipSheet(id) {
  const w = (S?.windows || []).find(x => x.sessionId === id); if (!w) return;
  sheet(`<div class="date">Window ${esc(w.letter)} · ${esc(w.status || '')}</div><h2>${esc(winName(w) || 'Window ' + w.letter)}</h2>
    <div class="grid">
      <button class="tile" data-cs="open" data-id="${esc(id)}">${aIcon('plus')}<span class="tt"><b>Open full</b><small>whole conversation</small></span></button>
      <button class="tile" data-cs="esc" data-id="${esc(id)}">${aIcon('pause')}<span class="tt"><b>Interrupt</b><small>presses Esc</small></span></button>
      <button class="tile" data-cs="rename" data-id="${esc(id)}">${aIcon('note')}<span class="tt"><b>Rename</b><small>on this phone</small></span></button>
      <button class="tile red" data-cs="close" data-id="${esc(id)}">${aIcon('stop')}<span class="tt"><b>Close window</b><small>exits ${w.agent === 'codex' ? 'Codex' : w.agent ? 'Claude' : 'the shell'}, closes the tab</small></span></button>
    </div>`);
}
let lpT = null;
document.addEventListener('touchstart', e => { const c = e.target.closest('[data-lp]'); if (!c) return; lpT = setTimeout(() => { lpT = 'fired'; haptic('medium'); chipSheet(c.dataset.lp); }, 500); }, { passive: true });
document.addEventListener('touchend', e => { if (lpT === 'fired') { e.preventDefault(); } if (lpT && lpT !== 'fired') clearTimeout(lpT); setTimeout(() => { lpT = null; }, 0); });
document.addEventListener('touchmove', () => { if (lpT && lpT !== 'fired') { clearTimeout(lpT); lpT = null; } }, { passive: true });
document.addEventListener('contextmenu', e => { const c = e.target.closest('[data-lp]'); if (c) { e.preventDefault(); chipSheet(c.dataset.lp); } });
const AICON = {
  rocket: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2M9 12l3 3M14.5 4.5C17 2 21 3 21 3s1 4-1.5 6.5L13 16l-5-5z"/><circle cx="15.5" cy="8.5" r="1.5"/>',
  plane: '<path d="M2 12l20-8-8 20-3-9z"/><path d="M11 15l11-11"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="3"/>', refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>', coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', restart: '<path d="M4 4v6h6M4.5 15a8 8 0 1 0 1.9-8.3L4 10"/>', power: '<path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>', note: '<path d="M5 4h14v12l-4 4H5z"/><path d="M15 20v-4h4M8 9h8M8 13h5"/>',
};
const aIcon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${AICON[k] || AICON.plus}</svg>`;
const ACOLOR = { rocket: '#5ad1ff', plane: '#a98bff', sun: '#ffb547', refresh: '#5dff9d', coffee: '#c8a27a', lock: '#eef0f6', restart: '#8a90a3', stop: '#ff4d5e', power: '#ff4d5e', plus: '#5dff9d', pause: '#ffb547', note: '#ff9ad1' };
function claudeLead() {
  const u = S?.usage?.claude, L = S?.claudeLimits; if (!u && !L) return 'Claude usage not counted yet';
  if (L?.weekPct != null) return `Claude this week: <b>${Math.round(L.weekPct)}%</b> used${L.resets ? ' · resets ' + esc(L.resets) : ''}`;
  return `Claude this week: <b>${words(u.week)}</b> tokens`;
}
const ASUB = { refresh: () => 'updated ' + ago(S?.pushedAt || S?.now), lock: () => 'screen off', 'stop-all': () => 'asks Face ID', kill: () => 'Mac must undo', restart: () => 'helper only', wake: () => 'nudges idle windows' };
function usageForecast(pct, reset) {
  const end = Number(reset) < 1e12 ? Number(reset) * 1000 : Number(reset);
  if (pct == null || !end || end <= Date.now() || end - Date.now() > 7 * 864e5) return 'Forecast available when the reset time is known.';
  const elapsed = Date.now() - (end - 7 * 864e5);
  if (elapsed < 3600e3) return 'Too early for a useful forecast.';
  const projected = pct * 7 * 864e5 / elapsed;
  if (projected < 100) return `At this pace you'll finish the week at ~${Math.round(projected)}%. You're fine.`;
  const runout = new Date(Date.now() + elapsed * (100 - pct) / Math.max(pct, 0.01));
  return pct >= 100 ? 'You have reached this week’s limit.' : `At this pace you'll run out ${runout.toLocaleDateString('en-US', { weekday: 'long' })}.`;
}
function resetText(value, fallback) {
  const n = Number(value), d = new Date(n && n < 1e12 ? n * 1000 : n);
  return n && !isNaN(d) && d > Date.now() ? 'resets ' + d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(':00', '').toLowerCase() : fallback ? 'resets ' + fallback : 'reset time unknown';
}
function usageView() {
  const u = S?.usage || {}, L = S?.claudeLimits || {}, c = u.claude || {}, x = u.codex || {};
  const gauge = (name, pct, note, forecast, detail) => `<button class="usage-gauge" data-usage-detail="${detail}"><div class="usage-name">${name} this week <span>Details ›</span></div><div class="usage-ring" style="--pct:${Math.max(0, Math.min(100, pct || 0))}%"><div><strong>${pct == null ? '–' : Math.round(pct) + '%'}</strong><small>${esc(note)}</small></div></div><div class="usage-forecast">${esc(forecast)}</div></button>`;
  const top = (c.byWindow || []).find(([letter, n]) => n > 0 && (S?.windows || []).some(w => w.letter === letter));
  const avgPct = x.weeklyAverage > 0 ? x.week / x.weeklyAverage * 100 : null;
  return `${strip(macFresh() ? 'Mac awake' : 'Mac quiet', 'usage', '')}${staleNote()}
    ${gauge('Claude', L.weekPct, resetText(L.resetsAt, L.resets), usageForecast(L.weekPct, L.resetsAt), 'claude')}
    ${gauge('Codex', x.weeklyPct ?? avgPct, x.weeklyPct != null ? resetText(x.resetsAt) : 'of the last 4-week average', x.weeklyPct != null ? usageForecast(x.weeklyPct, x.resetsAt) : `${words(x.week)} tokens in the last 7 days. ${x.weeklyAverage > 0 ? 'Compared with the previous 4-week weekly average of ' + words(x.weeklyAverage) + ' tokens.' : 'Not enough history for a 4-week average.'}`, 'codex')}
    ${top && c.today > 0 ? `<div class="coach"><div class="date">TODAY’S BIGGEST CLAUDE USER</div><p>Window ${esc(top[0])} used ${Math.round(top[1] / c.today * 100)}% of today's Claude.</p><button class="go" data-coach="${esc(top[0])}">Tell ${esc(top[0])} to use Codex</button></div>` : ''}
    <div class="usage-links"><button data-usage-detail="windows">By window ›</button><button data-usage-detail="projects">By project ›</button></div><p class="lbl">Pull down to refresh.</p>`;
}
const ALABEL = { show: 'Claude wants to show you a site', waiting: 'A window needs you', sale: 'Sales', site: 'Site is down', deploy: 'Deploys finished', usage: 'Usage running high' };
function settingsView() {
  const sw = on => `<span class="sw ${on ? 'on' : ''}"></span>`;
  return `<button class="back" data-tab="home">‹ back</button>
  <h1 class="t">Settings_</h1><div class="sub">This phone${N.real ? ' · paired to the Mac' : ' · preview'}</div>
  <div class="lbl2">Feel</div>
  <div class="set">
    <button class="row" data-setting="haptics"><div>Haptics<small>Small taps on open, send and sales</small></div>${sw(localStorage.haptics !== 'off')}</button>
    <button class="row" data-setting="boot"><div>Opening animation<small>Boot lines + recap, about 3 s</small></div>${sw(localStorage.boot !== 'off')}</button>
  </div>
  <div class="lbl2">Alerts on this phone</div>
  <div class="set">${Object.keys(AKIND).map(k => `<button class="row" data-pref="${k}"><div>${esc(ALABEL[k] || AKIND[k][0])}</div>${sw(alertPrefs[k] !== false)}</button>`).join('')}</div>
  <div class="lbl2">Mac controls</div><div class="set">${(S?.quickActions || []).filter(a => ['awake', 'lock', 'restart', 'refresh', 'kill', 'stop-all'].includes(a.type)).map(a => `<button class="row" data-qa="${esc(a.id)}"><div>${esc(a.short || a.label)}<small>${esc(a.explain || '')}</small></div><i class="chev">›</i></button>`).join('')}</div>
  <div class="lbl2">Mac</div>
  <div class="set"><button class="row" id="macTap"><div>Mac, sites and TestFlight<small>${macFresh() ? 'checked in ' + ago(S?.macSeen) : 'not seen lately'}</small></div><i class="chev">›</i></button>
  <button class="row" id="testpush"><div>Send a test alert<small>checks that pushes reach this phone</small></div><i class="chev">›</i></button></div>`;
}
let usageRange = 7;
function usageSheet(kind = 'claude') {
  const u = S?.usage || {}, c = u.claude || {}, x = u.codex || {};
  const title = { claude: 'Claude by day', codex: 'Codex by day', windows: 'By window today', projects: 'By project today' }[kind];
  const daily = kind === 'claude' || kind === 'codex', primary = kind === 'codex' ? x : c;
  let body;
  if (daily) {
    const cd = (c.byDay || []).slice(-usageRange), xd = (x.byDay || []).slice(-usageRange), keys = [...new Set([...cd.map(v => v[0]), ...xd.map(v => v[0])])].slice(-usageRange);
    const val = (arr, key) => arr.find(v => v[0] === key)?.[1] || 0;
    const max = Math.max(1, ...keys.flatMap(k => [val(cd,k), val(xd,k)]));
    body = `<div class="seg"><button data-urange="7" class="${usageRange === 7 ? 'on' : ''}">7 days</button><button data-urange="30" class="${usageRange === 30 ? 'on' : ''}">30 days</button></div><div id="usage-value" class="usage-value">Drag across the bars to see a day.</div><div class="usage-bars">${keys.map(k => `<div class="usage-day" data-day="${esc(k)}" data-c="${val(cd,k)}" data-x="${val(xd,k)}"><i style="height:${Math.max(2,val(cd,k)/max*100)}%"></i><i style="height:${Math.max(2,val(xd,k)/max*100)}%"></i></div>`).join('')}</div><div class="usage-legend">Claude <span>■</span>　Codex <em>■</em></div><p class="lbl">Tokens include text read and written. Claude counts cache reads too.</p>`;
  } else {
    const field = kind === 'windows' ? 'byWindow' : 'byProject', ca = c[field] || [], xa = x[field] || [], names = [...new Set([...ca.map(v=>v[0]), ...xa.map(v=>v[0])])];
    body = `<div class="usage-compare"><div><b>Name</b><b>Claude</b><b>Codex</b></div>${names.map(n => `<div><span>${kind === 'windows' ? 'Window ' : ''}${esc(n)}</span><span>${words(ca.find(v=>v[0]===n)?.[1])}</span><span>${words(xa.find(v=>v[0]===n)?.[1])}</span></div>`).join('') || '<p>No data yet.</p>'}</div><p class="lbl">Tokens today. A dash means no matched data. Windows appear only when they can be matched to a session.</p>`;
  }
  const models = daily && primary.byModel?.length ? `<div class="sec"><span>Models · last 35 days</span></div>${primary.byModel.map(([n,v])=>`<div class="r"><span>${esc(n)}</span><span>${words(v)} tokens</span></div>`).join('')}` : '';
  sheet(`<div class="date">Usage details</div><h2>${title}</h2>${body}<div class="sec"><span>Sessions · last 7 days</span></div><div class="r"><span>Claude</span><span>${fmt(c.sessions)}</span></div><div class="r"><span>Codex</span><span>${fmt(x.sessions)}</span></div>${models}`);
  document.querySelectorAll('[data-urange]').forEach(b => b.onclick = () => { usageRange = +b.dataset.urange; usageSheet(kind); });
  const bars = $('.usage-bars'); if (bars) { const show = e => { const t = e.touches?.[0] || e; const el = document.elementFromPoint(t.clientX, t.clientY)?.closest('.usage-day'); if (el) $('#usage-value').textContent = `${el.dataset.day}: Claude ${words(+el.dataset.c)} · Codex ${words(+el.dataset.x)} tokens`; }; bars.addEventListener('touchstart', show, { passive: true }); bars.addEventListener('touchmove', show, { passive: true }); bars.addEventListener('mousemove', show); bars.addEventListener('click', show); }
}
function macSheet() {
  const m = S?.mac || {};
  sheet(`<div class="date">Mac</div><h2>${S?.macSeen ? 'Checked in ' + ago(S.macSeen) : 'Not seen'}</h2>
    <div class="facts"><div><span>Memory used</span><b>${m.ramPct ?? '–'}%</b></div><div><span>Battery</span><b>${m.battery != null ? m.battery + '%' + (m.charging ? ', charging' : '') : 'plugged in'}</b></div>
    <div><span>How busy (CPU)</span><b>${m.load != null ? (m.load < 2 ? 'calm' : m.load < 5 ? 'busy' : 'very busy') + ' <i>' + m.load + '</i>' : '–'}</b></div><div><span>On for</span><b>${m.uptimeH != null ? m.uptimeH + ' hours' : '–'}</b></div>
    <div><span>Kept awake</span><b>${S?.awakeUntil ? 'until ' + new Date(S.awakeUntil).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : 'no'}</b></div>
    <div><span>Phone control</span><b>${S?.killSwitch ? '<span style="color:var(--bad)">off</span>' : 'on'}</b></div></div>
    <div class="sec"><span>Sites</span><span></span></div>${(S?.games || []).map(g => `<div class="r"><span style="color:${g.color}">${esc(g.name)}</span><span>${siteDot(g.site)}${g.site?.ms ? ' ' + g.site.ms + ' ms' : ''}</span></div>`).join('')}
    <div class="sec"><span>TestFlight</span><span></span></div>${(S?.testflight || []).map(t => `<div class="r"><span>${esc(t.app)} build ${esc(t.build)}</span><span>${esc(t.state)}${t.expires ? ' · ends ' + esc(t.expires) : ''}</span></div>`).join('') || '<div class="empty">Not checked yet.</div>'}
    <div class="row2"><button class="go ghost" id="testpush">Send a test alert</button></div>`);
}
function moneySheet() {
  const T = S?.moneyTotal; if (!T) return;
  const gs = S?.games || [], name = id => gs.find(g => g.id === id)?.name || id, col = id => gs.find(g => g.id === id)?.color || '#eef0f6';
  const mx = Math.max(1, ...T.byMonth.map(m => m[1].gross));
  sheet(`<div class="date">All time${T.since ? ' · since ' + new Date(T.since).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : ''}</div>
    <h2 class="mbig">${money(T.gross)}</h2><div class="lbl">paid by players · ${T.sales} sale${T.sales === 1 ? '' : 's'}</div>
    ${T.netKnown ? `<div class="facts"><div><span>You keep (after Stripe fees)</span><b style="color:var(--money)">${money(T.net)}</b></div><div><span>Stripe fees</span><b>${money(T.gross - T.net)}</b></div></div>` : ''}
    <div class="sec"><span>By game</span><span>paid · you keep</span></div>${Object.entries(T.byGame).sort((a, b) => b[1].gross - a[1].gross).map(([g, v]) => `<div class="r"><span style="color:${col(g)}">${esc(name(g))}</span><span>${money(v.gross)} · ${money(v.net)}</span></div>`).join('')}
    <div class="sec"><span>By month</span><span></span></div>
    <div class="bars mbars">${T.byMonth.map(([k, v], i, a) => `<div style="--h:${Math.max(3, v.gross / mx * 100)}%" class="${i === a.length - 1 ? 'cur' : ''}"><em>${money(v.gross)}</em><u></u><span>${new Date(k + '-15').toLocaleDateString('en-US', { month: 'short' })}</span></div>`).join('')}</div>`);
}
function playersSheet() {
  const gs = S?.games || [], t = S?.totals || {};
  sheet(`<div class="date">Players today</div><h2 class="mbig" style="color:var(--ink)">${fmt(t.playersToday)}</h2><div class="lbl">${t.playersSameTimeYesterday != null ? fmt(t.playersSameTimeYesterday) + ' by this time yesterday' : ''}</div>
    <div class="sec"><span>By game</span><span>today · 7 days</span></div>${gs.map(g => `<button class="r" data-game="${g.id}"><span style="color:${g.color}">${esc(g.name)}</span><span>${fmt(g.players?.today)} · ${fmt(g.players?.week)}</span></button>`).join('')}`);
}
function stopOneSheet() {
  const ws = S?.windows || [];
  sheet(`<h2>Stop a window</h2><p class="lbl">Presses Esc in that window. It stops what it is doing and waits.</p>
    <div class="grid">${ws.map(w => `<button class="tile" data-stopwin="${esc(w.sessionId)}" style="--ac:${w.status === 'working' ? 'var(--ok)' : w.status === 'waiting' ? 'var(--wait)' : 'var(--dim)'}"><b class="L">${esc(w.letter)}</b><span>${esc(w.project || w.job || '')}</span><small>${esc(w.status)}</small></button>`).join('') || '<div class="empty">No windows open.</div>'}</div>`);
}
function awakeSheet(a) {
  sheet(`<h2>Keep the Mac awake</h2><p class="lbl">${esc(a.explain || '')}</p><div class="grid">${[1, 2, 4, 8].map(h => `<button class="tile" data-awake="${h}" style="--ac:#c8a27a"><b class="L">${h}</b><span>hour${h > 1 ? 's' : ''}</span></button>`).join('')}</div>`);
}

// ------------------------------------------------------------ sale celebration
const seenSales = new Set(JSON.parse(localStorage.seenSales || 'null') || []);
let salesReady = localStorage.seenSales != null;
const saleQueue = []; let celebrating = false;
function checkSales() {
  const rec = S?.money?.recent || [];
  for (const x of rec.slice().reverse()) {
    if (seenSales.has(x.id)) continue;
    seenSales.add(x.id);
    if (salesReady && Date.now() - x.at < 15 * 60_000) saleQueue.push(x);
  }
  salesReady = true; localStorage.seenSales = JSON.stringify([...seenSales].slice(-60));
  nextSale();
}
function nextSale() {
  if (celebrating || !saleQueue.length || document.hidden) return;
  celebrating = true; celebrate(saleQueue.shift(), () => { celebrating = false; setTimeout(nextSale, 250); });
}
function chaChing() {
  try {
    const A = chaChing.ctx ||= new (window.AudioContext || window.webkitAudioContext)(); A.resume();
    const t = A.currentTime, out = A.createGain(); out.gain.value = .22; out.connect(A.destination);
    [[1318.5, 0], [1975.5, .09], [2637, .18]].forEach(([f, d]) => {
      for (const [mul, g0] of [[1, 1], [2.76, .25], [5.4, .08]]) {
        const o = A.createOscillator(), g = A.createGain(); o.type = 'sine'; o.frequency.value = f * mul;
        g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(g0, t + d + .006); g.gain.exponentialRampToValueAtTime(.0001, t + d + .9);
        o.connect(g); g.connect(out); o.start(t + d); o.stop(t + d + 1);
      }
    });
  } catch {}
}
function celebrate(sale, done) {
  const g = (S?.games || []).find(x => x.id === sale.game) || { name: '', color: '#c8ff5a' };
  const el = document.createElement('div'); el.id = 'cele';
  el.style.setProperty('--gc', g.color);
  el.innerHTML = `<div class="c-dim"></div><div class="c-streak"></div><div class="c-streak b"></div><div class="c-burst"></div>
    <div class="c-box"><div class="c-tag"><i></i>New sale${g.name ? ' · ' + esc(g.name) : ''}</div>
    <div class="c-amt">${money(sale.cents)}</div><div class="c-item">${esc(sale.item || '')}</div></div>`;
  document.body.appendChild(el);
  N.call('celebrate').catch(() => haptic('heavy')); chaChing();
  let ended = false;
  const finish = () => {
    if (ended) return; ended = true;
    const amt = el.querySelector('.c-amt'), target = tab === 'home' ? document.querySelector('.mline .mtoday') : null;
    if (target && !REDUCED) {
      const a = amt.getBoundingClientRect(), b = target.getBoundingClientRect();
      amt.style.transition = 'transform .55s cubic-bezier(.6,0,.3,1), opacity .55s';
      amt.style.transform = `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px, ${b.top + b.height / 2 - (a.top + a.height / 2)}px) scale(${Math.max(.3, b.height / a.height)})`;
      amt.style.opacity = '.2';
    }
    el.classList.add('out');
    setTimeout(() => {
      el.remove();
      const t = document.querySelector('.mline .mtoday');
      if (t && S?.money?.connected) {
        const to = S.money.todayCents, from = Math.max(0, to - sale.cents), t0 = performance.now();
        const step = now => { const k = Math.min(1, (now - t0) / 700), v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))); t.textContent = money(v); if (k < 1) requestAnimationFrame(step); };
        requestAnimationFrame(step); t.classList.remove('shimmer'); void t.offsetWidth; t.classList.add('shimmer');
      }
      done();
    }, target && !REDUCED ? 560 : 300);
  };
  el.addEventListener('click', finish);
  setTimeout(finish, REDUCED ? 1600 : 2600);
}
window.previewSale = () => { saleQueue.push({ id: 'preview', cents: 799, game: (S?.games || [])[1]?.id || 'tiny-tavern', item: 'Welcome starter bundle', at: Date.now() }); nextSale(); };

// ------------------------------------------------------------ sheets
function sheet(html) {
  const s = $('#sheet'), panel = s.querySelector('.panel');
  panel.innerHTML = '<div class="grab"></div>' + html; panel.scrollTop = 0; s.hidden = false;
  s.querySelectorAll('textarea.grow').forEach(grow);
  let start = null;
  panel.ontouchstart = e => {
    if (e.touches.length !== 1) return;
    let el = e.target, atTop = panel.scrollTop <= 0;
    while (el && el !== panel) { if (el.scrollHeight > el.clientHeight && el.scrollTop > 0) atTop = false; el = el.parentElement; }
    start = atTop ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  };
  panel.ontouchend = e => { if (!start) return; const t = e.changedTouches[0], dy = t.clientY - start.y; if (dy > 80 && dy > Math.abs(t.clientX - start.x) && panel.scrollTop <= 0) closeSheet(); start = null; };
  panel.ontouchcancel = () => { start = null; };
}
function closeSheet() { $('#sheet').hidden = true; }
function confirmSheet(title, text, yes, red, onYes) {
  sheet(`<div class="confirm"><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row2"><button class="go ghost" id="cno">Cancel</button><button class="go ${red ? 'red' : ''}" id="cyes">${esc(yes)}</button></div></div>`);
  $('#cno').onclick = closeSheet; $('#cyes').onclick = () => { closeSheet(); onYes(); };
}
function windowSheet(id) {
  const w = (S?.windows || []).find(x => x.sessionId === id); if (!w) return;
  sheet(`<div class="wsh"><div class="wtop"><b class="${w.status}">${esc(w.letter)}</b><div><div class="date">${esc(w.project || 'Window')}</div><div class="doing">${esc(w.job || (w.status === 'idle' ? 'Idle' : 'Working'))}</div></div><button class="full" id="rterm">Full ›</button></div>
    ${termPane(w, 6)}${termInput(w, 'rtext')}<button class="endw" data-endwin="${esc(w.sessionId)}">Close window</button></div>`);
  sheet.win = id; sheet.voiceTarget = '#rtext';
  const p = $('#sheet .tpane'); if (p) p.scrollTop = p.scrollHeight;
  $('#rterm').onclick = () => { closeSheet(); termTarget = id; localStorage.termTarget = id; termMode = 'chat'; localStorage.termMode = 'chat'; go('terminal'); };
}
function newWindowSheet() {
  const dirs = S?.projectDirs?.length ? S.projectDirs : (S?.projects || ['Home']).map(n => ({ name: n }));
  sheet(`<h2>New window</h2><p class="lbl">Opens a new iTerm tab on the Mac in this folder and runs the command.</p>
    <div class="lbl2">Folder</div>
    <div class="pills fold">${dirs.map((p, i) => `<button class="pill ${i ? '' : 'on'}" data-np="${i}">${esc(p.name)}</button>`).join('')}</div>
    <div class="lbl2">Run</div>
    <div class="pills">${[['claude', 'Claude'], ['codex', 'Codex'], ['', 'Plain shell']].map(([c, l], i) => `<button class="pill ${i ? '' : 'on'}" data-nc="${c}">${l}</button>`).join('')}</div>
    <input id="nwcmd" class="cmdin" value="claude" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="any command, or empty for a shell">
    <div class="tprompt nw">${thumbs('nwtext')}<div class="trow"><button class="clip" data-attach="nwtext" aria-label="Add pictures">${ICON.clip}</button><textarea id="nwtext" class="grow" rows="1" placeholder="First message for Claude (optional)"></textarea><button class="mic2" data-voice="1" aria-label="Talk">${ICON.mic}</button></div></div>
    <div class="row2"><button class="go ink" id="nwgo" style="flex:1;padding:14px">Open window</button></div>`);
  let pick = dirs[0];
  document.querySelectorAll('[data-np]').forEach(b => b.onclick = () => { pick = dirs[+b.dataset.np]; document.querySelectorAll('[data-np]').forEach(x => x.classList.toggle('on', x === b)); });
  const syncCmd = () => { const c = $('#nwcmd').value.trim(); document.querySelectorAll('[data-nc]').forEach(x => x.classList.toggle('on', x.dataset.nc === c)); $('.tprompt.nw').style.display = /^claude\b/.test(c) ? '' : 'none'; };
  document.querySelectorAll('[data-nc]').forEach(b => b.onclick = () => { $('#nwcmd').value = b.dataset.nc; syncCmd(); });
  $('#nwcmd').oninput = syncCmd;
  $('#nwgo').onclick = async () => { const cmd = $('#nwcmd').value.trim(), claude = /^claude\b/.test(cmd), text = claude ? $('#nwtext').value.trim() : '';
    const sent = claude ? await pictureCommand('nwtext', 'newwindow', { project: pick.name, ...(pick.dir ? { dir: pick.dir } : {}), cmd, text }, () => $('#nwgo')?.click()) : await command('newwindow', { project: pick.name, ...(pick.dir ? { dir: pick.dir } : {}), cmd, text }); if (sent) { pics.nwtext = []; closeSheet(); } };
  sheet.voiceTarget = '#nwtext';
}
function quickAction(id) {
  const a = (S?.quickActions || []).find(x => x.id === id); if (!a) return;
  const red = a.confirm === 'red';
  if (a.type === 'awake') return awakeSheet(a);
  if (a.confirm === 'none') return command('action', { id: a.id }, { okText: 'Refreshing…' });
  confirmSheet(a.label + '?', a.explain || 'This goes to the Mac now.', red ? (a.short || 'Do it') : 'Do it', red,
    () => command('action', { id: a.id }, { reauth: red, okText: (a.short || a.label) + ' · sent' }));
}

// ------------------------------------------------------------ render + events
let prevMoney = null; const seenBlk = new Set();
function render(anim = false) {
  if (render.hold) return;
  // Never rebuild the screen under someone's thumbs while they type.
  if (!anim && document.activeElement?.id === 'tin') { render.pending = true; return; }
  if (!S && !loadErr && N.real === false && !new URLSearchParams(location.search).has('demo')) return showPair();
  const v = $('#view');
  const keepDraft = $('#tin'); if (keepDraft) setDraft(keepDraft.value);
  const sc0 = $('#tscroll'); if (sc0) saveScroll(sc0);
  const focused = document.activeElement?.id === 'tin';
  const atBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 60;
  const isWorld = tab === 'world'; $('#world').hidden = !isWorld; v.hidden = isWorld; document.body.dataset.tab = tab;
  if (isWorld) { worldUpdate(); visitorsRender(); }
  else v.innerHTML = tab === 'games' ? gamesView() : tab === 'terminal' ? terminalView() : tab === 'usage' ? usageView() : tab === 'settings' ? settingsView() : homeView();
  const hl = tab === 'games' || tab === 'settings' ? 'home' : tab;
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('act', b.dataset.tab === hl));
  document.querySelectorAll('#view textarea.grow').forEach(grow);
  if (focused) $('#tin')?.focus();
  v.classList.toggle('anim', anim && !REDUCED);
  document.documentElement.style.setProperty('--phase', -(performance.now() % 2800) + 'ms');
  results.forEach(r => seenBlk.add(r.id + (r.done ? 'd' : '')));
  if (anim && !REDUCED) countUp(v);
  const mc = S?.money?.connected ? S.money.todayCents : null;
  if (prevMoney != null && mc != null && mc > prevMoney) { const el = v.querySelector('.mline .mtoday'); el?.classList.remove('shimmer'); void el?.offsetWidth; el?.classList.add('shimmer'); haptic('light'); }
  if (mc != null) prevMoney = mc;
  if (tab === 'games' && $('#chart')) scrub($('#chart'));
  if (tab === 'terminal') { placeScroll(render.jump); render.jump = false; }
}
// Alerts: in-app history (bell), per-type switches, and deep links from a tapped notification.
let alertList = JSON.parse(localStorage.alertList || '[]'), alertPrefs = {};
const lastSeenN = () => +(localStorage.alertSeen || 0);
const unread = () => alertList.filter(a => a.n > lastSeenN() && !a.quiet).length;
async function loadAlerts() {
  try { const d = await api('/api/alerts'); const had = alertList[0]?.n; alertList = d.alerts || []; alertPrefs = d.prefs || {}; localStorage.alertList = JSON.stringify(alertList.slice(0, 40)); if (alertList[0]?.n !== had && (tab === 'home' || tab === 'actions')) render(); autoShow(); } catch {}
  return alertList;
}
const AKIND = { show: ['Claude shows you a site', 'var(--g)'], waiting: ['Waiting on you', 'var(--wait)'], sale: ['Sales', 'var(--money)'], site: ['Site down / up', 'var(--bad)'], deploy: ['Deploys', '#5ad1ff'], usage: ['Usage', '#a98bff'] };
function alertsSheet() {
  const byDay = {}; for (const a of alertList) (byDay[new Date(a.at).toDateString() === new Date().toDateString() ? 'Today' : new Date(a.at).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })] ||= []).push(a);
  sheet(`<h2>Alerts</h2>
    ${Object.entries(byDay).map(([d, list]) => `<div class="sec"><span>${esc(d)}</span><span></span></div>${list.map(a => `<button class="al ${a.n > lastSeenN() ? 'new' : ''}" data-alert="${a.n}"><i style="background:${(AKIND[a.kind] || [, 'var(--dim)'])[1]}"></i><span><b>${esc(a.title)}</b><small>${esc(a.body || '')}</small>${a.push ? `<small class="apush ${/^Delivered/.test(a.push) ? '' : 'bad'}">${esc(a.push)}</small>` : ''}</span><em>${new Date(a.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</em></button>`).join('')}`).join('') || '<div class="empty">No alerts yet.</div>'}
    <div class="sec"><span>Send to my phone</span><span></span></div>
    ${Object.entries(AKIND).map(([k, [l]]) => `<button class="r tog" data-pref="${k}"><span>${l}</span><span class="sw ${alertPrefs[k] === false ? '' : 'on'}"><i></i></span></button>`).join('')}`);
  localStorage.alertSeen = Math.max(lastSeenN(), ...alertList.map(a => a.n), 0);
  if (tab === 'home') { const i = $('#bell i'); if (i) i.remove(); }
}
function openTarget(t) {
  if (!t) return;
  closeSheet();
  if (t.game) { gameSel = t.game; localStorage.game = t.game; }
  if (t.tab === 'local') { go('home'); if (t.port) setTimeout(() => openLocal(t.port, t.title), 200); return; }
  go(t.tab || 'home');
  if (t.win) setTimeout(() => windowSheet(t.win), 300);
}
async function deepLink() {
  const before = lastSeenN(); const list = await loadAlerts();
  const a = list.find(x => x.n > before && x.target && Date.now() - x.at < 10 * 60_000 && !x.quiet);
  if (a) { localStorage.alertSeen = Math.max(before, a.n); openTarget(a.target); }
}
function go(t) { if (t === 'actions') t = 'usage'; tab = t; localStorage.tab = t; render.jump = t === 'terminal'; render(true); if (t !== 'terminal') window.scrollTo(0, 0); }

// Pull from the terminal header so the conversation keeps its own scrolling and older-message gesture.
let pullStart = null, pulling = false;
document.addEventListener('touchstart', e => {
  if (e.touches.length !== 1 || !$('#sheet').hidden || !$('#boot').hidden) return;
  const target = e.target;
  if (tab === 'terminal' && !target.closest('.thd')) return;
  if (tab === 'world' && (target.closest('#globe') || $('#world').scrollTop > 0)) return;
  if (!['home', 'world', 'terminal', 'usage', 'settings'].includes(tab) || window.scrollY > 0) return;
  pullStart = { x: e.touches[0].clientX, y: e.touches[0].clientY, tab };
}, { passive: true });
document.addEventListener('touchend', async e => {
  if (!pullStart) return;
  const start = pullStart; pullStart = null; const t = e.changedTouches[0], dy = t.clientY - start.y;
  if (tab !== start.tab || dy <= (tab === 'settings' ? 80 : 70) || dy <= Math.abs(t.clientX - start.x) || window.scrollY > 0) return;
  if (tab === 'settings') { go('home'); return; }
  if (pulling) return; pulling = true;
  const line = document.createElement('div'); line.className = 'refresh-line'; line.textContent = '↻ refreshing'; document.body.appendChild(line);
  try { await Promise.all([refresh(), new Promise(resolve => setTimeout(resolve, 500))]); } finally { line.remove(); pulling = false; }
}, { passive: true });
document.addEventListener('touchcancel', () => { pullStart = null; }, { passive: true });

document.addEventListener('click', e => {
  const gdEntry = e.target.closest('[data-open-game]'); if (gdEntry) { haptic('light'); return window.openGame(gdEntry.dataset.openGame); }
  const mk = !e.target.closest('button') && e.target.closest('.tl.long');
  if (mk) { const k = mk.dataset.mk; expanded.has(k) ? expanded.delete(k) : expanded.add(k); mk.classList.toggle('open'); mk.querySelector('i').textContent = mk.classList.contains('open') ? 'show less' : 'show more'; return; }
  const wr = !e.target.closest('button') && e.target.closest('[data-winrow]'); if (wr) { haptic('light'); return windowSheet(wr.dataset.winrow); }
  if (e.target.closest('#playersTap')) { haptic('light'); return playersSheet(); }
  const b = e.target.closest('button'); if (!b) { if (e.target.closest('.scrim')) closeSheet(); return; }
  const d = b.dataset; if (!d.key && !d.quick) haptic('light');
  if (d.tab) return go(d.tab);
  if (d.wf) return d.wf === 'all' ? worldFilter(d.wf) : window.openGame(d.wf);
  if (d.vgame) { if (d.vgame !== 'all') return window.openGame(d.vgame); visitorGame = d.vgame; visitorsRender(); return; }
  if (d.visitor) { visitorSheet(d.visitor); return; }
  if (d.vlist) { visitorList(d.vlist); return; }
  if (b.id === 'globe-expand' || b.id === 'globe-close') { $('#world').classList.toggle('expanded', b.id === 'globe-expand'); globe?.resize(); return; }
  if (d.game) { closeSheet(); return window.openGame(d.game); }
  if (d.pick) { gameSel = d.pick; localStorage.game = d.pick; render(); return window.openGame(d.pick); }
  if (d.win) return windowSheet(d.win);
  if (d.answer) { const w = (S?.windows || []).find(x => x.sessionId === d.answer); return command('key', { sessionId: d.answer, letter: w?.letter, key: '1' }, { okText: 'Yes → ' + (w?.letter || '') }); }
  if (d.quick) { const w = (S?.windows || []).find(x => x.sessionId === d.quick); return command('send', { sessionId: d.quick, letter: w?.letter, text: d.text }, { okText: 'Sent “' + d.text + '” to ' + (w?.letter || '') }); }
  if (d.tt) { if (lpT === 'fired') return; if (d.tt === termTarget && termMode !== 'shell') return; return switchWin(d.tt); }
  if (d.older) return loadOlder($('#tscroll'));
  if (d.local) return openLocal(d.local, d.ltitle);
  if (d.showopen) { const a = alertList.find(x => x.n === +d.showopen); return a && openLocal(a.target.port, a.target.title); }
  if (d.showx) { localStorage.showDismiss = d.showx; return render(); }
  if (b.id === 'jumpnew') { const sc = $('#tscroll'); sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' }); b.hidden = true; return; }
  if (d.cs) { const w = (S?.windows || []).find(x => x.sessionId === d.id); closeSheet(); if (!w) return;
    if (d.cs === 'open') return windowSheet(d.id);
    if (d.cs === 'esc') return command('key', { sessionId: d.id, letter: w.letter, key: 'esc' }, { okText: 'Esc → ' + w.letter });
    if (d.cs === 'rename') { const n = prompt('Name for window ' + w.letter, winName(w)); if (n != null) { const m = JSON.parse(localStorage.winNames || '{}'); n.trim() ? m[d.id] = n.trim().slice(0, 24) : delete m[d.id]; localStorage.winNames = JSON.stringify(m); render(); } return; }
    if (d.cs === 'close') return confirmSheet('Close window ' + w.letter + '?', (w.agent ? 'Exits ' + (w.agent === 'codex' ? 'Codex' : 'Claude') + ' first, then ' : '') + 'closes that iTerm tab on the Mac. Unsaved work in it is lost.', 'Close it', true, () => command('closewindow', { sessionId: d.id, letter: w.letter }, { reauth: true, okText: 'Closing ' + w.letter + '…' })); }
  if (d.key) {
    const inSheet = !!b.closest('#sheet'), w = inSheet ? (S?.windows || []).find(x => x.sessionId === sheet.win) : curWin(); if (!w) return;
    if (d.key === 'slash') { const t = $('#' + (inSheet ? 'rtext' : 'tin')); t.value = '/'; t.focus(); return slashAc(t); }
    return command('key', { sessionId: w.sessionId, letter: w.letter, key: d.key }, { okText: b.textContent.trim().replace(/^❯\s*/, '') + ' → ' + w.letter });
  }
  if (d.say) { const inSheet = !!b.closest('#sheet'), w = inSheet ? (S?.windows || []).find(x => x.sessionId === sheet.win) : curWin(); if (w) command('send', { sessionId: w.sessionId, letter: w.letter, text: d.say }, { okText: 'Sent to ' + w.letter }); if (inSheet) closeSheet(); return; }
  if (d.picretry) { const fn = picErrors[d.picretry]?.retry; if (fn) return fn(); }
  if (d.attach) return pickPics(d.attach);
  if (d.unpic) { const [id, i] = d.unpic.split(':'); if (!picBusy.has(id) && !picPending[id]) pics[id]?.splice(+i, 1); return redrawThumbs(id); }
  if (d.sendNow) return offerSendNow();
  if (d.send) return d.send === 'tin' ? sendTerm() : sendSheet();
  if (d.ac) { const t = $('#' + d.for); t.value = d.ac + ' '; t.focus(); $('#' + d.for + '-ac').hidden = true; return; }
  if (d.steps) { openSteps.has(d.steps) ? openSteps.delete(d.steps) : openSteps.add(d.steps); return b.closest('#sheet') ? windowSheet(sheet.win) : render(); }
  if (d.slash) {
    const w = curWin(); if (!w) return; const c = d.slash;
    if (c === '/btw') { const el = $('#tin'); el.value = '/btw '; el.focus(); el.setSelectionRange(5, 5); return; }
    const go2 = () => command('send', { sessionId: w.sessionId, letter: w.letter, text: c }, { okText: c + ' → ' + w.letter });
    return c === '/clear' ? confirmSheet('Clear window ' + w.letter + '?', 'Claude forgets this conversation and starts fresh.', 'Clear it', true, go2) : go2();
  }
  if (b.id === 'tshell') { { const t = $('#tin'); if (t) { setDraft(t.value); t.remove(); } } termMode = termMode === 'shell' ? 'chat' : 'shell'; localStorage.termMode = termMode;  render.jump = true; return render(); }
  if (d.qa) return quickAction(d.qa);
  if (d.stopwin) { closeSheet(); const w = (S?.windows || []).find(x => x.sessionId === d.stopwin); return command('interrupt', { sessionId: d.stopwin, letter: w?.letter }, { okText: 'Stopping ' + (w?.letter || '') }); }
  if (d.endwin) { const w = (S?.windows || []).find(x => x.sessionId === d.endwin); return confirmSheet('Close window ' + (w?.letter || '') + '?', 'This ends that Claude session on the Mac.', 'Close it', true, () => command('endwindow', { sessionId: d.endwin, letter: w?.letter }, { reauth: true })); }
  if (b.id === 'newwin' || d.act === 'newwin') return newWindowSheet();
  if (d.act === 'stopone') return stopOneSheet();
  if (d.act === 'notes') { const g = (S?.games || []).find(x => x.notes?.length); if (g) gameSel = g.id; return go('games'), setTimeout(() => $('.pnote')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350); }
  if (d.awake) { closeSheet(); return command('action', { id: 'awake', arg: +d.awake }, { okText: 'Mac stays awake ' + d.awake + ' h' }); }
  if (d.note) return noteSheet(+d.note);
  if (d.range) { const el = document.querySelectorAll('[data-morph]'); const prev = [...el].map(x => x.dataset.morph); gRange = d.range; render(); document.querySelectorAll('[data-morph]').forEach((x, i) => x.dataset.from = prev[i] || 0); return morph($('#view')); }
  if (d.setting) { const on = b.querySelector('.sw').classList.toggle('on'); localStorage[d.setting] = on ? 'on' : 'off'; if (d.setting === 'haptics' && on) haptic('light'); return; }
  if (b.id === 'gear') { loadAlerts().then(() => tab === 'settings' && render()); return go('settings'); }
  if (b.id === 'total') return moneySheet();
  if (b.id === 'bell') { alertsSheet(); return loadAlerts().then(() => { if (!$('#sheet').hidden && $('.al, .tog')) alertsSheet(); }); }
  if (d.alert) { const a = alertList.find(x => x.n === +d.alert); return a?.target ? openTarget(a.target) : null; }
  if (d.pref) { const on = b.querySelector('.sw').classList.toggle('on'); alertPrefs[d.pref] = on; return api('/api/alerts/prefs', 'POST', { [d.pref]: on }).catch(e => toast(e.message)); }
  if (b.id === 'playersTap') return playersSheet();
  if (d.usageDetail) return usageSheet(d.usageDetail);
  if (d.coach) { const w = (S?.windows || []).find(w => w.letter === d.coach); if (!w) return; return confirmSheet('Tell ' + w.letter + ' to use Codex?', 'Send a message asking this window to hand bulk work to Codex.', 'Send message', false, () => command('send', { sessionId: w.sessionId, letter: w.letter, text: 'Please hand bulk work (plumbing, bulk edits, tests) to Codex (codex exec -m gpt-6.1-terra, nice 19) to save Claude usage.' })); }
  if (b.id === 'macTap') return macSheet();
  if (b.id === 'allnotes') return allNotesSheet();
  if (b.id === 'srcTap') return;
  if (b.closest('.msg')) return;
  if (b.id === 'testpush') return api('/api/push/test', 'POST', {}).then(r => toast(r.pushed ? 'Alert sent' : 'Saved, but not pushed: ' + (r.why || '?'), 4000)).catch(e => toast(e.message));
  if (b.id === 'tsend') return sendTerm();
  if (b.id === 'mic' && micLongFired) { micLongFired = false; return; }
  if (b.id === 'mic') return assistantOpen();
  if (d.voice) return voice();
});
let micLongFired = false, micTimer;
const micButton = document.getElementById('mic');
micButton.addEventListener('pointerdown', () => { micLongFired = false; micTimer = setTimeout(() => { micLongFired = true; assistantOpen(); sheet.voiceTarget = '#assistantInput'; voice(); }, 600); });
for (const event of ['pointerup', 'pointercancel', 'pointerleave']) micButton.addEventListener(event, () => clearTimeout(micTimer));
let lp; document.addEventListener('touchstart', e => { if (e.target.closest('.mline')) lp = setTimeout(() => window.previewSale(), 700); }, { passive: true });
document.addEventListener('touchend', () => clearTimeout(lp)); document.addEventListener('touchmove', () => clearTimeout(lp), { passive: true });
document.addEventListener('contextmenu', e => { if (e.target.closest('.mline')) { e.preventDefault(); window.previewSale(); } });
document.addEventListener('focusout', e => { if (e.target.id === 'tin' && render.pending) { render.pending = false; setTimeout(() => render(), 50); } });
document.addEventListener('keydown', e => { if ((e.target.id === 'tin' || e.target.id === 'rtext') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.id === 'tin' ? sendTerm() : sendSheet(); } });
async function sendSheet() {
  const t = $('#rtext')?.value.trim(), w = (S?.windows || []).find(x => x.sessionId === sheet.win); if ((!t && !pics.rtext?.length) || !w) return;
  const sent = await pictureCommand('rtext', 'send', { sessionId: w.sessionId, letter: w.letter, text: t }, () => sendSheet()); if (sent) closeSheet();
}

// ------------------------------------------------------------ pictures (screenshots) for Claude
// Pictures stay in the composer until the Mac confirms delivery.
const pics = {}, picErrors = {}, picBusy = new Set(), picPending = {};
function thumbs(id) {
  const a = pics[id] || [], err = picErrors[id];
  return (a.length ? `<div class="thumbs">${a.map((p, i) => `<span class="th"><img src="${p.url}" alt=""><button data-unpic="${id}:${i}" aria-label="Remove picture">×</button></span>`).join('')}</div>` : '') + (err ? `<div class="pic-error" role="alert">${esc(err.message)} <button data-picretry="${id}">Retry</button></div>` : '');
}
function redrawThumbs(id) {
  const box = $('#' + id)?.closest('.tprompt'); if (!box) return;
  box.querySelector('.thumbs')?.remove(); box.querySelector('.pic-error')?.remove(); box.insertAdjacentHTML('afterbegin', thumbs(id));
}
function picError(id, message, retry) { picErrors[id] = { message, retry }; redrawThumbs(id); }
function clearPicError(id) { delete picErrors[id]; redrawThumbs(id); }
const fileData = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(Error('read')); r.readAsDataURL(file); });
async function shrink(file) {
  let bitmap, objectURL;
  try {
    if (window.createImageBitmap) { try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {} }
    if (!bitmap) { objectURL = URL.createObjectURL(file); bitmap = await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = objectURL; }); }
    const width = bitmap.width || bitmap.naturalWidth, height = bitmap.height || bitmap.naturalHeight;
    if (!width || !height) throw Error('dimensions');
    const k = Math.min(1, 1600 / Math.max(width, height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(width * k)); c.height = Math.max(1, Math.round(height * k));
    const ctx = c.getContext('2d', { willReadFrequently: true }); if (!ctx) throw Error('canvas');
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    // An empty (transparent) canvas indicates a failed draw. Black photographs remain valid.
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data; let visible = false;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) { visible = true; break; }
    if (!visible) throw Error('blank canvas');
    const url = file.size < 1.5 * 1024 * 1024 && /^(image\/jpeg|image\/png)$/.test(file.type) ? await fileData(file) : c.toDataURL('image/jpeg', 0.75);
    if (!/^data:image\/(jpeg|png);base64,/.test(url) || url.length > 11_200_000) throw Error('encoding');
    return { url, data: url.slice(url.indexOf(',') + 1), bytes: Math.floor((url.length - url.indexOf(',') - 1) * 3 / 4) };
  } finally { bitmap?.close?.(); if (objectURL) URL.revokeObjectURL(objectURL); }
}
function pickPics(id) {
  if (picBusy.has(id) || picPending[id]) return;
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = async () => {
    const files = [...inp.files].slice(0, 6);
    const process = async list => { clearPicError(id); const failed = [];
      for (const f of list) { if ((pics[id] ||= []).length >= 6) { toast('6 pictures max'); break; } try { pics[id].push(await shrink(f)); } catch { failed.push(f); } }
      if (failed.length) picError(id, 'Picture could not be read/shrunk', () => process(failed));
      redrawThumbs(id); haptic('light');
    }; await process(files);
  };
  inp.click();
}
async function uploadAll(id, retry) {
  const a = pics[id] || []; if (!a.length) return [];
  toast('Uploading ' + a.length + ' picture' + (a.length > 1 ? 's' : '') + '…', 8000);
  for (const p of a) {
    if (p.uploadId) continue;
    try { const result = await api('/api/upload', 'POST', { data: p.data }); if (!result.id) throw Error('missing upload id'); p.uploadId = result.id; }
    catch (e) { picError(id, `Upload failed (${e.status ? 'HTTP ' + e.status : 'network error'}, ${(p.bytes / 1048576).toFixed(2)} MB)`, retry); return null; }
  }
  return a.map(p => p.uploadId);
}
async function pictureCommand(id, kind, args, retry) {
  if (picBusy.has(id)) return false; picBusy.add(id); clearPicError(id);
  try {
    let sent = picPending[id];
    const ids = sent ? (pics[id] || []).map(p => p.uploadId) : await uploadAll(id, retry); if (ids === null) return false;
    if (!sent) sent = await command(kind, { ...args, ...(ids.length ? { attach: ids } : {}) }, { okText: ids.length ? 'Waiting for the Mac…' : 'Sent to the Mac' });
    if (!sent) { if (ids.length) picError(id, 'Mac did not pick the picture up', retry); return false; }
    if (!ids.length) return true;
    picPending[id] = sent;
    const result = await waitResult(sent);
    if (result) delete picPending[id];
    if (!result || result.code) { if (result?.out?.includes('missing or expired')) for (const p of pics[id] || []) delete p.uploadId; const message = result?.out?.includes('Could not type the path into the window') ? 'Could not type the path into the window' : 'Mac did not pick the picture up'; picError(id, message, retry); return false; }
    pics[id] = []; clearPicError(id); return true;
  } finally { picBusy.delete(id); }
}
function grow(t) {
  if (!t?.classList?.contains('grow')) return;
  t.style.height = 'auto'; const max = Math.round(innerHeight * 0.4);
  t.style.height = Math.min(t.scrollHeight, max) + 'px'; t.style.overflowY = t.scrollHeight > max ? 'auto' : 'hidden';
}
function slashAc(t) {
  const box = $('#' + t.id + '-ac'); if (!box) return;
  const v = t.value; if (!/^\/\S*$/.test(v)) { box.hidden = true; return; }
  const hits = SLASH_ALL.filter(([c]) => c.startsWith(v.toLowerCase())).slice(0, 6);
  box.hidden = !hits.length;
  box.innerHTML = hits.map(([c, h]) => `<button data-ac="${c}" data-for="${t.id}"><b>${c}</b><span>${esc(h)}</span></button>`).join('');
}
document.addEventListener('input', e => { grow(e.target); if (e.target.id === 'tin' || e.target.id === 'rtext') slashAc(e.target); });
function offerSendNow() {
  const w = curWin(); if (!w || w.status !== 'working') return;
  confirmSheet('Send now?', `Stops ${winName(w) || 'Window ' + w.letter}'s current step and sends this now`, 'Send now', false, () => sendTerm(true, w));
}
let sendHold, sendHoldFired = false;
document.addEventListener('touchstart', e => {
  if (!e.target.closest('[data-send="tin"]') || curWin()?.status !== 'working') return;
  sendHoldFired = false; sendHold = setTimeout(() => { sendHoldFired = true; haptic('medium'); offerSendNow(); }, 500);
}, { passive: true });
document.addEventListener('touchmove', () => clearTimeout(sendHold), { passive: true });
document.addEventListener('touchcancel', () => clearTimeout(sendHold), { passive: true });
document.addEventListener('touchend', e => { clearTimeout(sendHold); if (sendHoldFired) { e.preventDefault(); sendHoldFired = false; } }, { passive: false });
async function sendTerm(now = false, target = null) {
  const el = $('#tin'); const t = el?.value.trim(); const hasPics = termMode !== 'shell' && pics.tin?.length; if (!t && !hasPics) return;
  if (termMode === 'shell') { el.value = '';  command('shell', { cmd: t }, { okText: 'Running on the Mac…' }); }
  else {
    const w = target || curWin(); if (!w) return;
    const sent = await pictureCommand('tin', 'send', { sessionId: w.sessionId, letter: w.letter, text: t, ...(now ? { interrupt: true } : {}) }, () => sendTerm(now, w));
    if (!sent) return;
    pics.tin = [];
    const current = $('#tin'); if (curWin()?.sessionId === w.sessionId && current) current.value = '';
    drafts[w.sessionId] = ''; sessionStorage.drafts = JSON.stringify(drafts);
  }
  el.blur(); render.jump = true; render();
}

let recording = false;
async function voice() {
  const mic = $('#mic');
  if (recording) { N.call('voiceStop').catch(() => {}); return; }
  recording = true; assistantMood = 'listening'; assistantBadge(); mic.classList.add('rec'); haptic('medium');
  const targetSel = !$('#sheet').hidden && sheet.voiceTarget ? sheet.voiceTarget : null;
  if (!targetSel && tab !== 'terminal') go('terminal');
  window.onVoicePartial = t => { const el = $(targetSel || '#tin'); if (el) { el.value = t; grow(el); } mic.classList.remove('hear'); void mic.offsetWidth; mic.classList.add('hear'); };
  try {
    const r = await N.call('voiceStart');
    const el = $(targetSel || '#tin'); if (el && r.text) { el.value = r.text; grow(el); el.focus(); }
    if (r.text) toast('Check it, then tap send');
  } catch (e) { toast(e.message, 3500); }
  recording = false; assistantMood = 'ok'; assistantBadge(); mic.classList.remove('rec', 'hear');
}

// ------------------------------------------------------------ assistant
const assistantChips = ['Open Sky Racer playtest', 'How much can I use per day?', 'What happened while I was gone?', 'Who needs me?', 'Which window is stuck?', 'Is anything broken?', 'How are my games doing this week?', 'Where do Sky Racer players quit?', 'Free up my Mac', 'Tell everyone to use Codex', 'Start Codex on Tiny Tavern: fix the shop button', 'Remind me at 6 to playtest', 'Read me my summary', "Draft a post about today's numbers", 'What should I do next?', 'Any new notes from players?', 'Compare Claude and Codex this week'];
let assistantTurns; try { assistantTurns = JSON.parse(sessionStorage.assistantTurns || '[]'); if (!Array.isArray(assistantTurns)) assistantTurns = []; } catch { assistantTurns = []; }
let assistantMood = 'ok', assistantBusy = false, tipNow = null;
function saveAssistant() { sessionStorage.assistantTurns = JSON.stringify(assistantTurns.slice(-40)); }
const assistantClean = v => typeof v === 'string' ? v.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[email]').replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]').slice(0,500) : Array.isArray(v) ? v.slice(0,40).map(assistantClean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k,x]) => [k,assistantClean(x)])) : v;
function assistantBadge() {
  const L = S?.claudeLimits, down = (S?.games || []).find(g => g.site?.up === false), w = (S?.windows || []).find(x => x.status === 'working' && x.agent !== 'codex' && x.agent !== null);
  tipNow = L?.weekPct >= 90 ? { id: 'usage-' + L.weekPct, text: `Claude is at ${L.weekPct}%.${w ? ` Switch ${w.letter} to Codex?` : ''}`, actions: w ? [{ label: `Tell ${w.letter} to use Codex`, kind: 'send', args: { sessionId: w.sessionId, text: 'Please use Codex for bulk work to save Claude usage.' } }] : [] } : down ? { id: 'site-' + down.id, text: `${down.name} looks down.`, actions: [] } : null;
  const button = $('#mic'); if (!button) return; button.innerHTML = face(assistantMood) + (tipNow && sessionStorage.assistantDismiss !== tipNow.id ? '<span class="assistant-badge" aria-label="New tip">!</span>' : '');
}
function assistantOpen() {
  const tip = tipNow && sessionStorage.assistantDismiss !== tipNow.id ? tipNow : null;
  if (!assistantTurns.length || tip) { const greeting = tip ? tip.text : `Hi. ${(S?.waiting || []).length ? `${S.waiting.length} windows need your attention.` : S?.totals?.playersToday != null ? `${fmt(S.totals.playersToday)} players have visited today.` : 'I’m ready to help.'}`; assistantTurns.push({ role: 'assistant', text: greeting, actions: tip?.actions || [] }); if (tip) { sessionStorage.assistantDismiss = tip.id; assistantBadge(); } saveAssistant(); }
  sheet(`<div class="assistant-shell"><div class="assistant-head">${face('happy')}<div><b>Assistant</b><small>Here with you</small></div><button id="assistantClose" aria-label="Close">×</button></div><div id="assistantMessages" class="assistant-messages"></div><div class="assistant-chips">${assistantChips.map((c,i) => `<button data-assistant-chip="${i}">${esc(c)}</button>`).join('')}</div><div class="assistant-compose"><textarea id="assistantInput" rows="1" placeholder="Ask me anything…"></textarea><button id="assistantSend" aria-label="Send">${ICON.up}</button></div></div>`);
  sheet.voiceTarget = '#assistantInput'; assistantDraw();
  $('#assistantClose').onclick = closeSheet; $('#assistantSend').onclick = () => assistantSubmit($('#assistantInput').value);
  $('#assistantInput').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); assistantSubmit(e.target.value); } };
  document.querySelectorAll('[data-assistant-chip]').forEach(b => b.onclick = () => assistantSubmit(assistantChips[+b.dataset.assistantChip]));
}
function assistantDraw() {
  const el = $('#assistantMessages'); if (!el) return;
  el.innerHTML = assistantTurns.map((m,i) => `<div class="assistant-msg ${m.role}">${m.role === 'assistant' ? face(m.thinking ? 'thinking' : 'ok', 'sm') : ''}<div><p>${esc(m.text)}</p>${(m.actions || []).map((a,j) => `<button class="assistant-action" data-ai-action="${i}:${j}">${esc(a.label)} →</button>`).join('')}</div></div>`).join('');
  el.querySelectorAll('[data-ai-action]').forEach(b => b.onclick = () => { const [i,j] = b.dataset.aiAction.split(':').map(Number); assistantConfirm(assistantTurns[i].actions[j]); }); el.scrollTop = el.scrollHeight;
}
function assistantAdd(text, actions = [], thinking = false) { const m = { role: 'assistant', text, actions, thinking }; assistantTurns.push(m); saveAssistant(); assistantDraw(); return m; }
function allowedAction(a) {
  if (!a || typeof a.label !== 'string' || typeof a.args !== 'object' || !a.args) return null;
  const k = a.kind, x = a.args, ws = S?.windows || [], projects = S?.projects || [];
  if (k === 'send' && ws.some(w => w.sessionId === x.sessionId) && typeof x.text === 'string' && x.text.length <= 2000) return { label: a.label.slice(0,80), kind:k, args:{sessionId:x.sessionId,text:x.text} };
  if (['interrupt','closewindow'].includes(k) && ws.some(w => w.sessionId === x.sessionId)) return {label:a.label.slice(0,80),kind:k,args:{sessionId:x.sessionId}};
  if (k === 'openlocal' && (S?.localSites || []).some(v => +v.port === +x.port)) return {label:a.label.slice(0,80),kind:k,args:{port:+x.port}};
  if (k === 'startdev' && projects.includes(x.project)) return {label:a.label.slice(0,80),kind:k,args:{project:x.project}};
  if (k === 'newwindow' && projects.includes(x.project) && (!x.cmd || x.cmd === 'codex') && typeof (x.text || '') === 'string') return {label:a.label.slice(0,80),kind:k,args:{project:x.project,cmd:'codex',text:(x.text || '').slice(0,2000)}};
  return null;
}
async function assistantSubmit(text) {
  text = String(text || '').trim(); if (!text || assistantBusy) return;
  if ($('#assistantInput')) $('#assistantInput').value = ''; const history = assistantTurns.slice(); assistantTurns.push({role:'user',text}); assistantMood = 'thinking'; assistantBadge(); const msg = assistantAdd('Thinking…', [], true);
  const local = assistantIntent(text, S || {}, history);
  if (local) { msg.text = local.text; msg.actions = local.actions || []; msg.thinking = false; assistantMood = 'happy'; assistantBadge(); saveAssistant(); assistantDraw(); return; }
  assistantBusy = true;
  const id = await command('ask', { text, turns: history.slice(-8).map(({role,text}) => ({role,text})), snapshot: assistantClean({ mac:S?.mac, macSeen:S?.macSeen, totals:S?.totals, money:S?.money && {connected:S.money.connected,todayCents:S.money.todayCents,salesToday:S.money.salesToday}, usage:S?.usage, claudeLimits:S?.claudeLimits, games:(S?.games || []).map(g => ({name:g.name,site:g.site,players:g.players,money:g.money,notes:g.notes})), windows:(S?.windows || []).map(w => ({letter:w.letter,sessionId:w.sessionId,project:w.project,status:w.status,job:w.job,ask:w.ask})), localSites:(S?.localSites || []).map(x => ({port:x.port,project:x.project,title:x.title})), visitors:S?.visitors && { newReturning:S.visitors.newReturning, sources:S.visitors.sources, countries:S.visitors.countries, liveNow:(S.visitors.liveNow || []).map(x => ({game:x.game,count:x.count,note:x.note})) } }) });
  if (!id) { msg.text = 'I could not reach the Mac.'; msg.thinking = false; assistantBusy = false; assistantMood = 'alert'; assistantBadge(); assistantDraw(); return; }
  const start = Date.now(); let result;
  while (Date.now() - start < 70000) { await new Promise(r => setTimeout(r, 1200)); try { const d = await api('/api/results?ids=' + id); result = d.results?.find(x => x.id === id); if (result?.out && !result.done) { msg.text = result.out; assistantDraw(); } if (result?.done) break; } catch {} }
  let out = result?.out || 'The Mac did not answer in time.'; const match = out.match(/(?:```json\s*)?(\{\s*"actions"\s*:\s*\[[\s\S]*?\]\s*\})(?:\s*```)?\s*$/); if (match) { try { msg.actions = JSON.parse(match[1]).actions.map(allowedAction).filter(Boolean); } catch {} out = out.slice(0, match.index).trim(); }
  msg.text = out || 'Here is an action you can review.'; msg.thinking = false; assistantBusy = false; assistantMood = result?.code ? 'alert' : 'happy'; assistantBadge(); saveAssistant(); assistantDraw();
}
function assistantConfirm(a) {
  if (!a) return; const label = a.label; confirmSheet(label + '?', a.kind === 'broadcast' ? 'Send to the selected windows: Please use Codex for bulk work to save Claude usage.' : a.kind === 'send' ? 'Send to window ' + ((S?.windows || []).find(w => w.sessionId === a.args.sessionId)?.letter || '?') + ': ' + a.args.text : a.kind === 'newwindow' ? 'Start Codex in ' + a.args.project + ' with task: ' + (a.args.text || '(none)') : a.kind === 'remind' ? 'Reminder: ' + a.args.text + ' at ' + new Date(a.args.at).toLocaleString() : 'This will run on your Mac after you confirm.', 'Confirm', a.kind === 'closewindow', async () => { assistantOpen(); await assistantRun(a); });
}
async function assistantRun(a) {
  const progress = assistantAdd('Working…');
  const update = t => { progress.text = t; saveAssistant(); assistantDraw(); };
  if (a.kind === 'speak') { const text = assistantTurns.filter(x => x.role === 'assistant' && x !== progress).at(-1)?.text || ''; try { if (!N.real) throw Error(); await N.call('speak', {text}); } catch { if (!window.speechSynthesis) return update('Speech is unavailable here.'); speechSynthesis.speak(new SpeechSynthesisUtterance(text)); } assistantMood = 'talking'; assistantBadge(); return update('Reading your summary.'); }
  if (a.kind === 'remind' && N.real) { try { await N.call('remind', a.args); return update('Reminder set on this phone.'); } catch (e) { if (!/unknown op/i.test(e.message)) return update(e.message); } }
  if (a.kind === 'broadcast') { let ok = 0; for (const sessionId of a.args.ids) { const id = await command('send', {sessionId,text:'Please use Codex for bulk work to save Claude usage.'}); const r = id && await waitResult(id); if (r && !r.code) ok++; } return update(`Sent to ${ok} of ${a.args.ids.length} windows.`); }
  if (a.kind === 'playtest') { let port = a.args.port; if (!port) { update('Starting playtest…'); const id = await command('startdev', {project:a.args.project}); const r = id && await waitResult(id, 40000); if (!r || r.code) return update(r?.out || 'The dev server did not answer.'); try { port = JSON.parse(r.out).port; } catch {} } if (!port) return update('I could not find the playtest port.'); update(`Port ${port} is up… opening.`); return openLocal(port, `${a.args.project} playtest`); }
  if (a.kind === 'openlocal') { update('Opening the site…'); return openLocal(a.args.port, a.label); }
  const id = await command(a.kind, a.args, {reauth:a.kind === 'closewindow'}); if (!id) return update('Could not send that to the Mac.'); const r = await waitResult(id, 40000); update(r?.out || 'The Mac did not answer in time.');
}
assistantBadge();
// ------------------------------------------------------------ pairing
function showPair(msg) {
  $('#tabs').style.display = 'none';
  $('#view').innerHTML = `<div class="pair"><h1>Connect to your Mac</h1><p>Type the pairing code from the Mac setup.<br>You only do this once.</p>
    <input id="code" maxlength="11" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXXX-XXXXX">
    <div class="row2"><button class="go ink" id="pairgo" style="flex:1;padding:14px">Connect</button></div><p id="perr" style="color:var(--bad)">${esc(msg || '')}</p></div>`;
  $('#pairgo').onclick = async () => {
    try { const r = await N.call('pair', { code: $('#code').value }); if (!r.ok) throw new Error(r.error);
      $('#tabs').style.display = ''; toast('Connected'); refresh();
    } catch (e) { $('#perr').textContent = e.message; }
  };
}


// ------------------------------------------------------------ local sites: dev servers on the Mac, opened through the helper's signed proxy + tunnel
function localSection() {
  const L = S?.localSites;
  if (!L) return '';
  return `<div class="lbl2">Local sites on the Mac · ${L.length}</div><div class="set">${L.map(x => `<button class="row" data-local="${x.port}" data-ltitle="${esc(x.title || x.project || '')}"><div>${esc(x.title || x.project || x.proc || 'localhost')}<small>localhost:${x.port}${x.proc ? ' · ' + esc(x.proc) : ''}${x.project && x.title ? ' · ' + esc(x.project) : ''}</small></div><i class="chev">›</i></button>`).join('') || `<div class="empty">${face('sleepy')} No dev servers running.</div>`}</div>`;
}
async function waitResult(id, ms = 45000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await new Promise(r => setTimeout(r, 1200));
    try { const d = await api('/api/results?ids=' + id); const r = d.results?.[0]; if (r?.done) return r; } catch {}
  }
  return null;
}
const plain = e => { const t = String(e || ''); if (/429|rate/i.test(t)) return 'Cloudflare is limiting new links right now. Try again in a minute.'; if (/not listening|ECONNREFUSED|no such port|not in|not a local site/i.test(t)) return 'DEAD'; if (/kill switch|REMOTE_OFF|remote off/i.test(t)) return 'Phone control is off on the Mac.'; return t ? 'The Mac said: ' + t.slice(0, 160) : 'The Mac did not answer in time. Is it awake?'; };
async function openLocal(port, title) {
  closeSheet(); browser(null, port, title, 'Asking the Mac to open a private link…');
  const id = await command('openlocal', { port: +port }, { okText: 'Opening localhost:' + port + '…' });
  if (!id) return browser(null, port, title, null, 'Could not reach the Mac. Check that it is online.');
  const slow = setTimeout(() => $('#web .wload span') && ($('#web .wload span').textContent = 'Starting the link… this can take 15 s the first time.'), 6000);
  const r = await waitResult(id); clearTimeout(slow);
  let info = null; try { info = JSON.parse(r?.out || ''); } catch {}
  if (!r || r.code || !info?.url) { const m = plain(r?.out); return browser(null, port, title, null, m === 'DEAD' ? "This page isn't running anymore. Ask Claude to start it again." : m, m === 'DEAD'); }
  if (N.real) { try { await N.call('browser', { url: info.url, port: +port, title: info.title || title || '' }); closeBrowser(); return; } catch {} }
  browser(info.url, port, info.title || title);
}
function browser(url, port, title, status, err, dead) {
  let el = $('#web');
  if (!el) { el = document.createElement('div'); el.id = 'web'; document.body.appendChild(el); }
  el.innerHTML = `<div class="wbar"><button id="wclose" aria-label="Close">✕</button><div class="addr"><b>localhost:${esc(port)}</b>${title ? '<span>' + esc(title) + '</span>' : ''}</div><button id="wreload" aria-label="Reload">↻</button></div>
    ${url ? `<iframe src="${esc(url)}" allow="clipboard-write; fullscreen" referrerpolicy="no-referrer"></iframe>`
      : err ? `<div class="wload">${face('alert', 'lg')}<span>${esc(err)}</span>${dead ? '<button class="go" id="wsites">See running sites</button>' : '<button class="go" id="wretry">Try again</button>'}</div>`
      : `<div class="wload">${face('ok', 'lg typing')}<i class="spin"></i><span>${esc(status || 'Opening…')}</span></div>`}`;
  el.hidden = false; el.dataset.url = url || '';
  $('#wclose').onclick = closeBrowser;
  if ($('#wretry')) $('#wretry').onclick = () => openLocal(port, title);
  if ($('#wsites')) $('#wsites').onclick = () => { closeBrowser(); go('home'); };
  $('#wreload').onclick = () => { const f = el.querySelector('iframe'); if (f) { f.src = 'about:blank'; setTimeout(() => f.src = el.dataset.url, 30); } else openLocal(port, title); };
}
// "Claude is showing you X": the newest show alert stays as a banner until dismissed; a fresh one opens by itself once.
const portLive = p => !S?.localSites || S.localSites.some(x => +x.port === +p);
const showAlert = () => alertList.find(a => a.kind === 'show' && a.target?.port && portLive(a.target.port) && Date.now() - a.at < 3 * 3600e3 && a.n > +(localStorage.showDismiss || 0));
function showBanner() { const a = showAlert(); if (!a) return ''; return `<div class="showbar">${face('happy', 'sm')}<span>Claude is showing you <b>${esc(a.target.title || 'localhost:' + a.target.port)}</b></span><button class="go" data-showopen="${a.n}">Open</button><button class="x" data-showx="${a.n}" aria-label="Dismiss">✕</button></div>`; }
function autoShow() { const a = alertList.find(x => x.kind === 'show'); if (a && a.target?.port && portLive(a.target.port) && Date.now() - a.at < 5 * 60e3 && a.n > +(localStorage.showAuto || 0)) { localStorage.showAuto = a.n; openLocal(a.target.port, a.target.title); } }
function closeBrowser() { const el = $('#web'); if (el) { el.hidden = true; el.innerHTML = ''; } }
// ------------------------------------------------------------ World: a spinnable globe of real player places (aggregated by the Mac: no ids)
// Color = game, brightness = how recently someone there played. Three.js is bundled (vendor/) and loaded only when World opens.
const agoMin = m => m < 2 ? 'playing now' : m < 60 ? Math.round(m) + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago';
const wFilter = new Set(JSON.parse(localStorage.wFilter || '[]'));
let globe = null, globeKey = '';
const gInfo = id => (S?.games || []).find(g => g.id === id) || { name: id, color: '#3dff7a' };
function wPoints() { return (S?.geo?.points || []).filter(p => p && isFinite(p.lat) && isFinite(p.lon)); }
function wShown(p) { return !wFilter.size || wFilter.has(p.g); }
function worldUpdate() {
  const P = wPoints(), tracked = [...new Set(P.map(p => p.g))];
  const gs = (S?.games || []).filter(g => tracked.includes(g.id));
  for (const f of [...wFilter]) if (!tracked.includes(f)) wFilter.delete(f);
  $('#chips').innerHTML = `<button class="chip ${wFilter.size ? '' : 'on'}" data-wf="all">All</button>` + gs.map(g => `<button class="chip ${wFilter.has(g.id) || !wFilter.size ? 'on' : ''}" data-wf="${g.id}" style="color:${g.color}"><i style="background:${g.color};box-shadow:0 0 6px ${g.color}"></i><span>${esc(g.name)}</span></button>`).join('');
  const sh = P.filter(wShown);
  $('#wCount').textContent = fmt(sh.reduce((a, p) => a + (p.n || 1), 0));
  $('#wNow').textContent = fmt(sh.reduce((a, p) => a + (p.h1 || 0), 0));
  $('#wPlaces').textContent = fmt(new Set(sh.map(p => p.g + p.place)).size);
  $('#wnote').textContent = !P.length ? (S?.geo?.note || (S?.geo ? 'No player places in the last 7 days yet.' : 'Waiting for the Mac to send player places…')) : '';
  const key = JSON.stringify(P) + [...wFilter].join();
  if (!globe) startGlobe().then(() => { globeKey = ''; worldUpdate(); }).catch(e => { $('#wnote').textContent = 'Globe could not start: ' + e.message; });
  else { if (key !== globeKey) { globeKey = key; globe.set(P); } globe.run(); }
}
function worldFilter(f) {
  const ids = [...new Set(wPoints().map(p => p.g))];
  if (f === 'all') wFilter.clear();
  else if (!wFilter.size) wFilter.add(f);
  else wFilter.has(f) ? wFilter.delete(f) : wFilter.add(f);
  if (wFilter.size >= ids.length) wFilter.clear();
  localStorage.wFilter = JSON.stringify([...wFilter]); $('#pick').classList.remove('on'); globe?.unpick(); worldUpdate();
}
async function startGlobe() {
  const T = await import('./vendor/three.module.min.js');
  if (globe) return;
  const cv = $('#globe');
  const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
  const dpr = Math.min(devicePixelRatio, 2); R.setPixelRatio(dpr);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(32, 1, .1, 50); cam.position.set(0, 0, 5);
  const size = () => { const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return; R.setSize(W, H, false); cam.aspect = W / H; cam.position.z = W / H < .8 ? 5.0 * Math.max(1, .8 / (W / H)) : 5.0; cam.updateProjectionMatrix(); };
  const toXYZ = (lon, lat, r = 1) => { const a = lat * Math.PI / 180, o = lon * Math.PI / 180; return new T.Vector3(r * Math.cos(a) * Math.sin(o), r * Math.sin(a), r * Math.cos(a) * Math.cos(o)); };
  const G = new T.Group(); scene.add(G);
  G.add(new T.Mesh(new T.SphereGeometry(.992, 64, 48), new T.MeshBasicMaterial({ color: 0x010d06 })));
  const lm = new T.LineBasicMaterial({ color: 0x3dff7a, transparent: true, opacity: .07 });
  for (let lat = -60; lat <= 60; lat += 30) { const pts = []; for (let o = 0; o <= 360; o += 4) pts.push(toXYZ(o, lat, 1.001)); G.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), lm)); }
  for (let o = 0; o < 360; o += 30) { const pts = []; for (let a = -80; a <= 80; a += 4) pts.push(toXYZ(o, a, 1.001)); G.add(new T.Line(new T.BufferGeometry().setFromPoints(pts), lm)); }
  const D = window.LAND || [], lp = new Float32Array(D.length / 2 * 3);
  for (let i = 0; i < D.length / 2; i++) toXYZ(D[i * 2], D[i * 2 + 1], 1.003).toArray(lp, i * 3);
  const lg = new T.BufferGeometry(); lg.setAttribute('position', new T.BufferAttribute(lp, 3));
  G.add(new T.Points(lg, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: { value: 2.3 * dpr } },
    vertexShader: `uniform float px; varying float f; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vec3 n = normalize(mat3(modelViewMatrix)*position); f = clamp(dot(n, normalize(-mv.xyz)),0.,1.); gl_PointSize = px*(.55+.45*f); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float f; void main(){ vec2 c = gl_PointCoord-.5; if(dot(c,c)>.25) discard; gl_FragColor = vec4(.24,1.,.48, .18+.55*f); }` })));
  scene.add(new T.Mesh(new T.SphereGeometry(1.13, 64, 48), new T.ShaderMaterial({ side: T.BackSide, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
    vertexShader: `varying vec3 n; void main(){ n = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying vec3 n; void main(){ float i = pow(clamp(.72 - dot(n, vec3(0,0,1.)),0.,1.), 6.); gl_FragColor = vec4(.24,1.,.48,1.)*i*.9; }` })));
  const pMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { t: { value: 0 }, px: { value: dpr } },
    vertexShader: `attribute vec3 color; attribute float alpha, live, shown, big; uniform float t, px; varying vec3 c; varying float a, l;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vec3 n = normalize(mat3(modelViewMatrix)*position); float f = smoothstep(.06,.3,dot(n, normalize(-mv.xyz)));
        c = color; l = live; a = alpha*f*shown; float pulse = live*(.5+.5*sin(t*3.)); gl_PointSize = px*(7.+9.*alpha+4.*big+10.*pulse)*step(.01,shown); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying vec3 c; varying float a, l; void main(){ vec2 q = gl_PointCoord-.5; float d = length(q)*2.; if(d>1.) discard;
      float core = smoothstep(.42,.2,d), halo = pow(1.-d,2.)*.55; float ring = l*smoothstep(.1,0.,abs(d-.85))*.6;
      gl_FragColor = vec4(c*(core*1.25+halo)+vec3(1.)*core*a*.35, (core+halo+ring)*a); }` });
  let pts = null, P = [], pp = new Float32Array(0);
  const sel = new T.Mesh(new T.RingGeometry(.05, .062, 48), new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: .9, depthTest: false }));
  sel.visible = false; G.add(sel);
  function set(list) {
    if (pts) { G.remove(pts); pts.geometry.dispose(); }
    P = list; const n = P.length; pp = new Float32Array(n * 3); const pc = new Float32Array(n * 3), pa = new Float32Array(n), pn = new Float32Array(n), ps = new Float32Array(n), pb = new Float32Array(n);
    P.forEach((p, i) => { toXYZ(p.lon, p.lat, 1.012).toArray(pp, i * 3); new T.Color(gInfo(p.g).color).toArray(pc, i * 3);
      const m = p.m ?? 1e4; pa[i] = Math.max(.16, Math.exp(-m / (60 * 24 * 1.6))); pn[i] = m < 15 ? 1 : 0; ps[i] = wShown(p) ? 1 : 0; pb[i] = Math.min(1, Math.log10(Math.max(1, p.n || 1)) / 2); });
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pp, 3)); g.setAttribute('color', new T.BufferAttribute(pc, 3));
    g.setAttribute('alpha', new T.BufferAttribute(pa, 1)); g.setAttribute('live', new T.BufferAttribute(pn, 1)); g.setAttribute('shown', new T.BufferAttribute(ps, 1)); g.setAttribute('big', new T.BufferAttribute(pb, 1));
    pts = new T.Points(g, pMat); G.add(pts);
  }
  // Start facing the most recent player, tilted so the north shows.
  const first = (S?.geo?.points || []).slice().sort((a, b) => (a.m ?? 1e9) - (b.m ?? 1e9))[0];
  let ry = first ? -first.lon * Math.PI / 180 : 100 * Math.PI / 180, rx = .42, vy = 0, vx = 0, drag = null, moved = 0, running = false, last = 0;
  let swipeStart = null;
  cv.addEventListener('pointerdown', e => { swipeStart = { x: e.clientX, y: e.clientY }; drag = { x: e.clientX, y: e.clientY }; moved = 0; vy = vx = 0; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => { if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy);
    vy = dx * .006; vx = dy * .004; ry += vy; rx = Math.max(-.9, Math.min(.9, rx + vx)); drag = { x: e.clientX, y: e.clientY }; });
  cv.addEventListener('pointerup', e => { const was = drag; drag = null; if ($('#world').classList.contains('expanded') && swipeStart && e.clientY - swipeStart.y > 100 && Math.abs(e.clientX - swipeStart.x) < 65) { $('#world').classList.remove('expanded'); size(); return; } if (was && moved < 8) { if (!$('#world').classList.contains('expanded')) { $('#world').classList.add('expanded'); size(); } else pickAt(e.clientX, e.clientY); } });
  cv.addEventListener('pointercancel', () => { drag = null; });
  function pickAt(x, y) {
    const r = cv.getBoundingClientRect(), v = new T.Vector3(); let best = -1, bd = 28;
    G.updateMatrixWorld();
    P.forEach((p, i) => { if (!wShown(p)) return; v.fromArray(pp, i * 3).applyMatrix4(G.matrixWorld); if (v.z < .15) return;
      const s = v.clone().project(cam), sx = (s.x + 1) / 2 * r.width + r.left, sy = (1 - s.y) / 2 * r.height + r.top, d = Math.hypot(sx - x, sy - y); if (d < bd) { bd = d; best = i; } });
    const card = $('#pick');
    if (best < 0) { card.classList.remove('on'); sel.visible = false; return; }
    const p = P[best], g = gInfo(p.g);
    card.innerHTML = `<b style="color:${g.color}">${esc(g.name)}</b> · ${esc(p.place || p.cc || '?')} · ${agoMin(p.m ?? 1e4)}<small>${fmt(p.n || 1)} player${(p.n || 1) > 1 ? 's' : ''} here in 7 days${p.h1 ? ' · ' + p.h1 + ' in the last hour' : ''} · ${p.exact ? 'city from the visit' : 'country only, dot placed inside it'}</small>`;
    card.classList.add('on'); haptic('light');
    sel.position.fromArray(pp, best * 3); sel.lookAt(sel.position.clone().multiplyScalar(2)); sel.material.color.set(g.color); sel.visible = true;
  }
  const still = new URLSearchParams(location.search).has('still');
  function loop(now) {
    if (tab !== 'world' || document.hidden) { running = false; return; }
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!drag) { ry += vy; rx = Math.max(-.9, Math.min(.9, rx + vx)); vy *= .94; vx *= .9; if (!still && !REDUCED && Math.abs(vy) < .002) ry += dt * .09; }
    G.rotation.set(rx, ry, 0, 'XYZ'); pMat.uniforms.t.value = now / 1000;
    R.render(scene, cam); requestAnimationFrame(loop);
  }
  addEventListener('resize', size);
  globe = { set, resize: size, unpick: () => { sel.visible = false; }, run: () => { if (running) return; running = true; size(); last = performance.now(); requestAnimationFrame(loop); } };
}

// Visitors: all identifiers and activity have already been reduced on the Mac.
let visitorGame = 'all', visitorQuery = '';
const vPlace = v => [v.city, v.country].filter(Boolean).join(', ') || 'Unknown place';
function visitorRow(v) {
  return `<button class="visitor-row" data-visitor="${esc(v.game+'|'+v.id)}"><span><b>${esc(v.name)}</b><small>${esc(gInfo(v.game).name)} · ${esc(vPlace(v))}${v.source?' · '+esc(v.source):''}</small></span><span>${v.lastSeen?ago(v.lastSeen):''} ›</span></button>`;
}
function visitorsRender() {
  const data = S?.visitors, el = $('#visitors-content'); if (!el) return;
  const live = (data?.liveNow || []).filter(x => x.count != null);
  const today = (S?.games || []).map(g => g.players?.today).filter(n => n != null);
  const countries = new Set(wPoints().map(p => p.cc).filter(Boolean));
  el.innerHTML = `<div class="visitor-overview"><div><b>${live.length ? fmt(live.reduce((n,x)=>n+x.count,0)) : '—'}</b><span>LIVE NOW</span></div><div><b>${today.length ? fmt(today.reduce((a,b)=>a+b,0)) : '—'}</b><span>TODAY</span></div><div><b>${countries.size || '—'}</b><span>COUNTRIES · 7D</span></div></div>
  <div class="visitor-links"><button data-vlist="visitors">Visitor sheets <span>›</span></button><button data-vlist="countries">Countries <span>›</span></button><button data-vlist="sources">Sources <span>›</span></button></div>`;
}
function visitorList(kind) {
  const data = S?.visitors || {};
  const bars = items => items.length ? items.map(x=>`<div class="visitor-stat"><span>${esc(x.name)}</span><b>${fmt(x.count)}</b></div>`).join('') : '<p class="visitor-empty">No data yet.</p>';
  if (kind === 'visitors') {
    const live = (data.liveNow || []).map(x => `<div class="visitor-stat"><span>${esc(gInfo(x.game).name)}</span><b>${x.count == null ? '—' : fmt(x.count)}</b></div>${x.note ? `<p class="visitor-empty">${esc(x.note)}</p>` : ''}`).join('');
    sheet(`<h2>Visitors</h2><div class="sec"><span>Live now · last 5 min</span></div>${live}<div class="sec"><span>Recent · 7 days</span></div>${(data.recent || []).map(visitorRow).join('') || '<p class="visitor-empty">No visitor details yet.</p>'}`);
  } else if (kind === 'countries') {
    const m = new Map(); for (const p of wPoints()) if (p.cc) m.set(p.cc, (m.get(p.cc)||0) + (p.n||0));
    sheet(`<h2>Countries · 7 days</h2>${bars([...m].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count))}`);
  } else {
    const m = new Map(); for (const g of S?.games || []) for (const [name,count] of Object.entries(g.players?.sources || {})) m.set(name,(m.get(name)||0)+count);
    sheet(`<h2>Sources · today</h2>${bars([...m].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count))}`);
  }
}
function visitorSheet(key) {
  const d=S?.visitors; const v=[...(d?.recent||[]),...(d?.topPlayers||[]),...(d?.liveNow||[]).flatMap(x=>x.list||[])].find(v=>v.game+'|'+v.id===key); if(!v)return;
  sheet(`<div class="date">${esc(gInfo(v.game).name)} · ${esc(vPlace(v))}</div><h2>${esc(v.name)}</h2><p class="lbl">${[v.platform,v.source].filter(Boolean).map(esc).join(' · ')}</p><div class="visitor-stat"><span>First seen</span><b>${v.firstSeen?new Date(v.firstSeen).toLocaleString():'Unknown'}</b></div><div class="visitor-stat"><span>Last seen</span><b>${v.lastSeen?ago(v.lastSeen):'Unknown'}</b></div><div class="visitor-stat"><span>Visits in 7 days</span><b>${v.visits??'—'}</b></div><div class="visitor-stat"><span>Time tracked</span><b>${v.timePlayed?dur(v.timePlayed*1000):'—'}</b></div><div class="sec"><span>Timeline</span></div>${(v.timeline||[]).length?v.timeline.map(e=>`<div class="visitor-stat"><span>${esc(e.text)}</span><small>${e.at?ago(e.at):''}</small></div>`).join(''):'<p class="visitor-empty">No detailed activity available.</p>'}`);
}

// ------------------------------------------------------------ opening: boot lines → "since you were gone" → players count-up (every open, ~3 s, tap to skip)
// The last-seen snapshot lives on this phone only.
function saveSeen() {
  if (!S || !S.totals) return;
  localStorage.seen = JSON.stringify({ at: Date.now(), day: new Date().toDateString(), players: S.totals.playersToday || 0, sales: S.moneyTotal?.sales ?? null, gross: S.moneyTotal?.gross ?? null,
    working: (S.windows || []).filter(w => w.status === 'working').map(w => [w.sessionId, w.letter]) });
}
const dur = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + 'm' : m < 1440 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : Math.floor(m / 1440) + 'd ' + Math.floor(m % 1440 / 60) + 'h'; };
function recap(seen) {
  const out = [], t = S?.totals?.playersToday || 0;
  if (seen && seen.day === new Date().toDateString()) { const d = t - (seen.players || 0); out.push((d >= 0 ? '+' : '') + fmt(d) + ' players'); } else out.push(fmt(t) + ' players today');
  const sales = (S?.money?.recent || []).filter(x => seen && x.at > seen.at);
  if (sales.length) out.push(sales.length + ' sale' + (sales.length > 1 ? 's' : '') + ' ' + money(sales.reduce((a, x) => a + (x.cents || 0), 0)));
  else if (seen?.sales != null && S?.moneyTotal?.sales > seen.sales) { const n = S.moneyTotal.sales - seen.sales; out.push(n + ' sale' + (n > 1 ? 's' : '') + ' ' + money(S.moneyTotal.gross - seen.gross)); }
  const ws = S?.windows || [], done = (seen?.working || []).filter(([id]) => { const w = ws.find(x => x.sessionId === id); return !w || w.status !== 'working'; }).map(x => x[1]);
  if (done.length) out.push(done.slice(0, 3).join(' ') + ' finished');
  const wn = (S?.waiting || []).length; if (wn) out.push(wn + ' need' + (wn > 1 ? '' : 's') + ' you');
  return out.join(' · ');
}
let booting = false;
function playBoot() {
  if (booting || localStorage.boot === 'off' || !$('#bigNum')) return false;
  booting = true; render.hold = false;
  let seen = null; try { seen = JSON.parse(localStorage.seen || 'null'); } catch {}
  const B = $('#boot'), L = $('#bootLines'); B.hidden = false; $('#bootFaceBox').innerHTML = face('ok', 'xl').replace('class="face', 'id="bootFace" class="face'); B.style.display = ''; B.style.background = '#000';
  const away = seen ? 'away ' + dur(Date.now() - seen.at) + '. since then:' : 'first open. right now:';
  let got = null; const fresh = refresh().then(() => { got = loadErr ? 'offline' : 'ok'; });
  // The overlay stays fully opaque until its lines have faded (OUT); only then is it removed and Home starts.
  const CPS = 70, A = [.15, .48, .78, 1.06, 1.42], SLAM = 1.95, OUT = SLAM + .3, COUNT_END = OUT + .8, END = COUNT_END + .45;
  const dots = (s, n = 21) => s + ' ' + '.'.repeat(Math.max(3, n - s.length)) + ' ';
  const line = i => [ 'VIBECODING HQ  v2.0', dots('link mac') + (got ? (macFresh() ? 'ok' : 'quiet') : ''), dots('mailbox') + (got || ''), away, got ? recap(seen) : '' ][i];
  const rest = () => document.querySelectorAll('#view .strip, #view .stale, .players .lbl, .players .now, .players .split, .sec2, .mline, #tabs');
  const ease = x => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  let vt = 0, prev = performance.now(), skipped = false, hap = false, target = 0, waitT = 0;
  B.onclick = () => { skipped = true; };
  const frame = t => {
    let html = '', cur = false;
    A.forEach((at, i) => { const full = line(i), n = Math.floor((t - at) * CPS); if (n < 0) return;
      let s = esc(full.slice(0, n)); if ((i === 1 || i === 2) && n >= full.length) s = s.replace(/(ok|quiet|offline)$/, '<span class="okw">$1</span>');
      const typing = i === A.length - 1 || t < A[i + 1];
      html += `<div class="${i === 4 ? 'recap' : i > 0 && i < 3 ? 'dim' : ''}">${i === 4 ? '' : '<span class="pr">› </span>'}${s}${typing && !cur ? '<span class="cur"></span>' : ''}</div>`; if (typing) cur = true; });
    if (!html) html = (t * 2.5 | 0) % 2 === 0 ? '<span class="cur"></span>' : '';
    const bf = $('#bootFace'); if (bf) { bf.classList.toggle('blink', !REDUCED && (t > .9 && t < 1.02)); bf.classList.toggle('typing', cur); }
    L.innerHTML = html;
    const out = ease((t - SLAM + .05) / .3); L.style.opacity = 1 - out; L.style.transform = `translateY(${-out * 24}px)`; const fb = $('#bootFaceBox'); fb.style.opacity = 1 - out; fb.style.transform = L.style.transform;
    B.style.background = '#000'; B.style.visibility = t < OUT ? 'visible' : 'hidden'; B.querySelector('.skip').style.opacity = t < SLAM ? 1 : 0;
    const big = $('#bigNum');
    if (big) {
      if (t < OUT) big.style.opacity = 0;
      else { const k = (t - OUT) / .14; big.style.opacity = 1;
        const sc = k < 1 ? 1.9 - .9 * ease(k) : 1 + .04 * Math.max(0, 1 - (t - OUT - .14) / .2) * Math.sin((t - OUT) * 40);
        big.style.transform = `scale(${sc})`; big.style.transformOrigin = '0 60%';
        big.textContent = fmt(Math.round(target * (1 - Math.pow(1 - Math.min(1, (t - OUT) / (COUNT_END - OUT)), 4))));
        const fl = Math.max(0, 1 - (t - OUT) / .9); big.style.textShadow = `0 0 ${24 + fl * 50}px rgba(61,255,122,${.45 + fl * .4}),0 0 3px rgba(61,255,122,.9)`; }
    }
    B.querySelector('.flash').style.opacity = 0;
    rest().forEach((el, i) => { const r = t < OUT ? 0 : ease((t - COUNT_END + .05 - i * .04) / .35); el.style.opacity = r; el.style.transform = `translateY(${(1 - r) * 10}px)`; });
    B.style.pointerEvents = t < END ? 'auto' : 'none';
  };
  const end = () => {
    booting = false; render.hold = false; B.hidden = true; B.style.visibility = ''; L.innerHTML = '';
    rest().forEach(el => { el.style.opacity = ''; el.style.transform = ''; });
    const big = $('#bigNum'); if (big) { big.style.cssText = ''; }
    render(); saveSeen();
  };
  const frz = new URLSearchParams(location.search).get('boot');
  const tick = now => {
    const dt = Math.min(.1, (now - prev) / 1000); prev = now;
    // Hold on the recap line until the fresh numbers arrive (at most 1.2 s extra), so the recap is real.
    if (!got && vt >= 1.0 && waitT < 1.2) waitT += dt; else vt += dt;
    if (!got && waitT >= 1.2) got = S ? 'offline' : 'offline';
    if (vt >= SLAM && !render.hold) { render(); render.hold = true; target = S?.totals?.playersToday || 0; rest().forEach(el => { el.style.opacity = 0; }); }
    if (frz != null) { vt = +frz; got = got || 'ok'; if (!render.hold && vt >= SLAM) { render(); render.hold = true; target = S?.totals?.playersToday || 0; } frame(vt); return; }
    if (skipped || vt > END + .3) return end();
    frame(vt);
    if (!hap && vt >= OUT) { hap = true; haptic('soft'); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return true;
}
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); saveSeen(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 30_000 && N.real !== false) { closeSheet(); if (tab !== 'home') go('home'); playBoot(); }
});

// ------------------------------------------------------------ start
async function start() {
  const st = await N.call('status').catch(() => ({ paired: false }));
  if (new URLSearchParams(location.search).has('demo') && !window.__dashboardNativeDemo) return import('./cloud.js').then(m => m.startCloud(true));
  const cloudStatus = await fetch('/api/cloud/status').then(r => r.json()).catch(() => null);
  if (!new URLSearchParams(location.search).has('mac') && cloudStatus && !cloudStatus.macConnected) return import('./cloud.js').then(m => m.startCloud(false));
  if (!st.paired) {
    if (!new URLSearchParams(location.search).has('mac') && cloudStatus?.configured) return import('./cloud.js').then(m => m.startCloud(false));
    return showPair();
  }
  const q = new URLSearchParams(location.search);
  if (q.get('screen')) { tab = q.get('screen'); }
  else if (localStorage.boot !== 'off') tab = 'home';
  render(false);
  if (q.get('screen') || !playBoot()) { render(true); firstLoad = true; refresh(); } else hadState = true;
  pollResults(); loadAlerts().then(() => tab === 'home' && render());
  setInterval(() => { if (!document.hidden) refresh(); }, 8000);
  setInterval(() => { if (!document.hidden) pollResults(); }, 2500);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); pollResults(); } });
}
// Keep the command box above the keyboard; hide the tab bar while typing.
if (window.visualViewport) {
  const fit = () => { const kb = Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop);
    document.documentElement.style.setProperty('--kb', kb + 'px'); document.body.classList.toggle('typing', kb > 80); };
  visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit);
}
setInterval(() => document.querySelectorAll('[data-since]').forEach(el => { if (el.dataset.since) el.textContent = since(+el.dataset.since); }), 1000);
window.appResume = () => { refresh(); pollResults(); };
window.openTab = t => { go(t); deepLink(); };
start();

// ------------------------------------------------------------ preview data (browser ?demo only)
function demoState() {
  const now = Date.now(), H = 3600e3;
  return { now, pushedAt: now - 20e3, macSeen: now - 5e3, killSwitch: false,
    mac: { ramPct: 61, battery: 84, charging: false, load: '2.1' },
    totals: { playersToday: 1284, playersSameTimeYesterday: 1088 },
    money: { connected: true, todayCents: 2700, salesToday: 5 },
    waiting: [{ letter: 'C', sessionId: 's3', title: 'Release 2 ready', ask: 'Want it on TestFlight?' }, { letter: 'F', sessionId: 's4', title: 'Cave Quest lobby art', ask: 'Pick A or B' }],
    games: [
      { id: 'sky-racer', name: 'Sky Racer', color: '#5ad1ff', line: 'push 12 live', site: { up: true, ms: 182 }, players: { today: 812, week: 4120, days: [380, 420, 390, 520, 600, 690, 812], dayLabels: ['T', 'F', 'S', 'S', 'M', 'T', 'W'], sources: { website: 410, app: 22, OpenGame: 80, RUN: 300 } }, money: { todayCents: 0, weekCents: 0 }, details: [['Live push', '12'], ['Summits today', '41']], notes: [{ text: 'great background', where: 'level-1', at: now - 2 * H }, { text: 'the ice wall jump feels too far', where: 'level-2', at: now - 5 * H }, { text: 'DemoPlayer2 was here', where: 'level-3', at: now - 26 * H }] },
      { id: 'tiny-tavern', name: 'Tiny Tavern', color: '#ff5a7a', line: '$20 today', site: { up: true, ms: 240 }, players: { today: 341, week: 2200, days: [300, 280, 330, 300, 350, 320, 341], dayLabels: ['T', 'F', 'S', 'S', 'M', 'T', 'W'] }, money: { todayCents: 2000, weekCents: 11000 } },
      { id: 'cave-quest', name: 'Cave Quest', color: '#ffb547', line: '$7 today', site: { up: true, ms: 120 }, players: { today: 131, week: 800, days: [120, 130, 110, 125, 140, 118, 131], dayLabels: ['T', 'F', 'S', 'S', 'M', 'T', 'W'] }, money: { todayCents: 700, weekCents: 3100 } }],
    windows: [
      { letter: 'A', sessionId: 's1', project: 'Dashboard', job: 'Phone dashboard build', status: 'working', since: now - 95e3, last: [{ role: 'user', text: 'build it', at: now - H }, { role: 'assistant', text: 'Building the worker now.', at: now - 50e3 }],
        convo: [{ role: 'user', text: 'make the terminal screen simple', at: now - 20 * 60e3 }, { role: 'assistant', text: 'On it. I will keep only your messages and my replies, with big buttons for the keys.', at: now - 19 * 60e3 }, { role: 'user', text: 'and add /btw', at: now - 3 * 60e3 }, { role: 'tools', count: 5, at: now - 2.5 * 60e3, steps: [{ n: 'Read', d: 'app.js' }, { n: 'Edit', d: 'app.js' }, { n: 'Edit', d: 'style.css' }, { n: 'Bash', d: 'node --check web/app.js' }, { n: 'Bash', d: 'npx wrangler deploy' }] }, { role: 'assistant', text: 'Added. /btw opens the box with "/btw " already typed.', at: now - 50e3 }] },
      { letter: 'B', sessionId: 's2', project: 'Tiny Tavern', job: 'Welcome bundle', status: 'working', since: now - 30e3, last: [], convo: Array.from({ length: 400 }, (_, i) => ({ role: i % 3 === 0 ? 'user' : i % 3 === 1 ? 'tools' : 'assistant', text: 'Message ' + i + ': ' + 'the welcome bundle step '.repeat(1 + i % 4), count: 3, steps: [{ n: 'Read', d: 'x.js' }, { n: 'Edit', d: 'x.js' }, { n: 'Bash', d: 'npm test' }], at: now - (400 - i) * 60e3 })) },
      { letter: 'C', sessionId: 's3', project: 'Sky Racer', job: 'Lead: release 2', status: 'waiting', prompt: 'Allow Bash: npx wrangler deploy?', last: [{ role: 'assistant', text: 'Release 2 is ready. Want it on TestFlight?', at: now - 6e5 }],
        convo: [{ role: 'user', text: 'how is release 2 going', at: now - 40 * 60e3 },
          { role: 'assistant', text: 'Release 2 is built and checked. The new level and menu improvements are ready for review.', at: now - 36 * 60e3 },
          { role: 'user', text: 'nice. deploy it to the website', at: now - 9 * 60e3 },
          { role: 'assistant', text: 'Deploying release 2 to sky-racer.example now. I need your OK to run the deploy.', at: now - 6e5 }] },
      { letter: 'D', sessionId: 's5', project: '', job: '', status: 'idle', last: [] }, { letter: 'E', sessionId: 's6', project: 'Cave Quest', agent: 'codex', status: 'working', last: [] }, { letter: 'F', sessionId: 's7', project: 'Home', agent: null, status: 'open', last: [] }],
    localSites: [{ port: 4173, proc: 'node', project: 'sky-racer', title: 'Sky Racer Playtest HQ' }, { port: 5173, proc: 'node', project: 'tiny-tavern', title: 'Tiny Tavern' }],
    projectDirs: [{ name: 'Sky Racer', dir: '~/Projects/sky-racer' }, { name: 'Tiny Tavern', dir: '~/tiny-tavern' }, { name: 'phone-dashboard', dir: '~/Projects/phone-dashboard' }, { name: 'Home', dir: '~' }],
    usage: { claude: { today: 182e6, week: 1.1e9, byDay: Array.from({length: 35}, (_, i) => [new Date(now - (34-i)*864e5).toISOString().slice(0,10), (i%7+1)*30e6]), byProject: [['Sky Racer', 90e6], ['Tiny Tavern', 50e6]], byWindow: [['A', 87e6], ['C', 70e6]], sessions: 12, byModel: [['Claude Sonnet', 600e6], ['Claude Opus', 500e6]] }, codex: { today: 20e6, week: 140e6, weeklyAverage: 220e6, byDay: Array.from({length: 35}, (_, i) => [new Date(now - (34-i)*864e5).toISOString().slice(0,10), (i%7+1)*4e6]), byProject: [['Dashboard', 12e6], ['Tiny Tavern', 8e6]], byWindow: [['E', 12e6]], sessions: 8 } },
    testflight: [{ app: 'Sky Racer', game: 'sky-racer', version: '1.0', build: '5', state: 'valid', expires: 'Mar 8' }],
    quickActions: [['deploy-sky-racer', 'Deploy Sky Racer', 'rocket', 'message'], ['testflight', 'TestFlight', 'plane', 'message'], ['wake', 'Wake windows', 'sun', 'wake'], ['refresh', 'Refresh all', 'refresh', 'refresh', 'none'], ['awake', 'Keep awake', 'coffee', 'awake'], ['lock', 'Lock Mac', 'lock', 'lock'], ['restart', 'Restart helper', 'restart', 'restart'], ['stop-all', 'Stop all', 'stop', 'stop-all', 'red'], ['kill', 'Phone control off', 'power', 'kill', 'red']].map(([id, short, icon, type, confirm]) => ({ id, label: short, short, icon, type, toProject: type === 'message' ? 'Sky Racer' : undefined, confirm: confirm || 'normal', explain: 'Demo.' })),
    projects: ['Sky Racer', 'Tiny Tavern', 'Cave Quest', 'Home'],
    moneyTotal: { gross: 128450, net: 121980, netKnown: true, sales: 214, since: now - 140 * 864e5, byGame: { 'tiny-tavern': { gross: 98000, net: 93100, sales: 170 }, 'cave-quest': { gross: 24650, net: 23400, sales: 38 }, 'sky-racer': { gross: 5800, net: 5480, sales: 6 } },
      byMonth: [['2026-07', { gross: 8200 }], ['2026-08', { gross: 14900 }], ['2026-09', { gross: 22100 }], ['2026-10', { gross: 31800 }], ['2026-11', { gross: 34950 }], ['2026-12', { gross: 16500 }]] },
    claudeLimits: { weekPct: 34, resets: 'Sun', resetsAt: now + 3 * 864e5 },
    visitors: (() => { const people=[{id:'a1b2c3',game:'sky-racer',name:'DemoPlayer1',city:'',country:'US',platform:'web',source:'reddit',firstSeen:now-5*864e5,lastSeen:now-60000,visits:5,timePlayed:3420,returning:true,timeline:[{at:now-60000,text:'Finished level 1'},{at:now-3600000,text:'Session started'}]},{id:'d4e5f6',game:'tiny-tavern',name:'Guest #d4e5f6',city:'Los Angeles',country:'US',platform:'app',source:'Direct',firstSeen:now-3600000,lastSeen:now-180000,visits:1,timePlayed:900,returning:false,timeline:[{at:now-3600000,text:'Session started'},{at:now-300000,text:'Match completed'}]},{id:'112abc',game:'sky-racer',name:'Guest #112abc',city:'London',country:'GB',platform:'OpenGame',source:'creator',firstSeen:now-864e5,lastSeen:now-3600000,visits:2,timePlayed:1200,returning:true,timeline:[]}]; return {at:now,recent:people,topPlayers:people,liveNow:[{game:'sky-racer',count:1,list:[people[0]]},{game:'tiny-tavern',count:1,list:[people[1]]},{game:'cave-quest',count:null,list:[],note:'No tracking yet'}],newReturning:{new:1,returning:2,unknown:0},sources:[{name:'reddit',count:1},{name:'Direct',count:1},{name:'creator',count:1}],countries:[{name:'US',count:2},{name:'GB',count:1}]}; })(),
    geo: { days: 7, at: now, points: [['sky-racer', 39.5, -98.4, 'United States', 'US', 140, 1, 9, 0], ['sky-racer', 23.6, -102.5, 'Mexico', 'MX', 22, 90, 0, 0], ['sky-racer', 51.2, 10.4, 'Germany', 'DE', 9, 600, 0, 0], ['sky-racer', 22, 79, 'India', 'IN', 15, 3000, 0, 0], ['tiny-tavern', 34.05, -118.24, 'Los Angeles', 'US', 31, 4, 3, 1], ['tiny-tavern', 41.88, -87.63, 'Chicago', 'US', 12, 200, 0, 1], ['tiny-tavern', 40.71, -74.0, 'New York', 'US', 18, 40, 2, 1], ['tiny-tavern', 51.5, -0.12, 'London', 'GB', 8, 1300, 0, 1], ['tiny-tavern', 14.6, 121.0, 'Manila', 'PH', 6, 8000, 0, 1], ['tiny-tavern', 43.65, -79.38, 'Toronto', 'CA', 5, 600, 0, 1]].map(([g, lat, lon, place, cc, n, m, h1, exact]) => ({ g, lat, lon, place, cc, n, m, h1, exact: !!exact })) },
    summary: { lines: ['<b>1,284 players</b> so far, up 18% on this time yesterday.', 'Sky Racer push 12.2 went live at 3:10 PM.', '<b>$27</b> from 5 sales.'] } };
}

let globeSwipeY = null;
$('#globe-close').addEventListener('touchstart', e => { globeSwipeY = e.touches[0].clientY; }, { passive: true });
$('#globe-close').addEventListener('touchend', e => { if (globeSwipeY != null && e.changedTouches[0].clientY - globeSwipeY > 60) { $('#world').classList.remove('expanded'); globe?.resize(); } globeSwipeY = null; }, { passive: true });
