// Game detail data: the numbers behind each game's own admin dashboard, boiled down on the Mac into one compact
// JSON per game for the phone. Read-only. No emails, IPs or raw visitor ids ever leave here (ids are keyed hashes).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DAY = 864e5, MIN = 6e4;
const sum = (a, f = x => x) => a.reduce((s, x) => s + (+f(x) || 0), 0);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const count = (a, f) => { const m = {}; for (const x of a) { const k = f(x); if (k != null && k !== '') m[k] = (m[k] || 0) + 1; } return m; };
const top = (o, n = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
const clean = x => { const s = String(x ?? '').replace(/[\r\n]/g, ' ').slice(0, 60); return /@|\b(?:\d{1,3}\.){3}\d{1,3}\b|:.*:/.test(s) ? '' : s; };
const pctOf = (a, b) => b ? Math.round(1000 * a / b) / 10 : null;
const pday = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const dayList = n => { const o = []; for (let i = n - 1; i >= 0; i--) o.push(pday(Date.now() - i * DAY)); return o; };
const hid = (ctx, game, raw) => { const salt = ctx.salt(); return salt ? crypto.createHmac('sha256', salt).update(game + '|' + raw).digest('hex').slice(0, 8) : null; };

// ------------------------------------------------------------------ money (from the cached Stripe total file)
export function moneyFor(gameId, ctx) {
  const T = ctx.readJson(path.join(ctx.ROOT, 'stripe-total.json')); const days = dayList(30), per = days.map(() => 0);
  let all = 0, n = 0; const recent = [];
  if (!T) return { connected: false };
  for (const [t, g, gross] of Object.values(T.charges || {})) { if (g !== gameId) continue; all += gross; n++; const i = days.indexOf(pday(t * 1000)); if (i >= 0) per[i] += gross; recent.push({ at: t * 1000, cents: gross }); }
  recent.sort((a, b) => b.at - a.at);
  return { connected: true, days: per, today: per[29], d7: sum(per.slice(23)), d30: sum(per), all, orders: n, recent: recent.slice(0, 8) };
}

// ------------------------------------------------------------------ admin-API games (x-admin-key header)
const MTN = {};
const lvName = lv => MTN[lv] || (/^trial-/.test(lv) ? 'Trial: ' : '') + String(lv).replace(/^trial-/, '').replace(/-v\d+$/, '').replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const PAGE = { menu: 'Title screen', play: 'On a mountain', village: 'Base Camp', mountains: 'Island map' };
const BUILD = { web: 'Website', opengame: 'OpenGame', ios: 'iPhone app', playtest: 'Playtest copy', dev: 'This Mac' };
const DEVN = { phone: 'Phone', tablet: 'Tablet', computer: 'Computer' };
const STEPS = [['T', 'Saw the title'], ['P', 'Pressed Climb'], ['S', 'Started a climb'], ['C', 'Reached a camp'], ['U', 'Reached the top']];
const tlCache = {};

function say(n, d = {}) {
  const m = d.lv ? lvName(d.lv) : '';
  switch (n) {
    case 'visit': return 'Arrived' + (d.tag ? ' via link ' + clean(d.tag) : d.ref ? ' from ' + clean(d.ref) : '') + (d.ret ? ' (been before)' : ' (first time)');
    case 'go': return d.from === 'menu' && /^(play|mountains)$/.test(d.to) ? 'Pressed Climb' : null;
    case 'climb_start': return 'Started climbing ' + m;
    case 'camp': return 'Reached camp ' + (d.c || '?') + ' on ' + m;
    case 'fall': return 'Fell ' + d.tiles + ' tiles';
    case 'summit': return 'Reached the top of ' + m + (d.first ? ' (first time)' : '');
    case 'climb_end': return 'Left ' + m + ' (' + (d.pct || 0) + '% up)';
    case 'trial_start': return 'Started a trial: ' + m.replace('Trial: ', '');
    case 'trial_end': return 'Finished a trial';
    case 'lesson': return 'Tutorial: ' + clean(d.k);
    case 'tutorial_done': return 'Finished the tutorial';
    case 'placed': return 'Placed a ' + clean(d.item);
    case 'signin': return 'Signed in with Google';
    case 'name_set': return 'Chose a climber name';
    case 'purchase': return 'Purchase';
    case 'note': return 'Sent a playtest note';
    case 'leave': return 'Closed the game after ' + Math.round((d.s || 0) / 60) + ' min of play';
    case 'error': return 'Hit an error';
    default: return null;
  }
}

export async function adminApiDetail(g, ctx) {
  const key = ctx.readKeyFile(g.adapter.keyFile); if (!key) throw new Error('Admin key missing');
  const H = { 'x-admin-key': key }, base = g.adapter.base, days = dayList(30);
  const get = async p => { const r = await fetch(base + '/api/admin/' + p, { headers: H, signal: AbortSignal.timeout(25000) }); if (!r.ok) throw new Error('admin api ' + r.status); return r.json(); };
  const d = await get(`days?from=${days[0]}&to=${days[29]}`);
  const byDay = Object.fromEntries((d.days || []).map(x => [x.day, x])), now = Date.now();
  const excluded = new Set((d.days || []).flatMap(x => (x.brief || []).filter(v => v.me).map(v => v.h)));
  // each visitor once over the days, like the admin page merges them
  const V = new Map();
  for (const day of d.days || []) for (const b of day.brief || []) {
    if (b.me || excluded.has(b.h)) continue;
    const v = V.get(b.h);
    if (!v) V.set(b.h, { ...b, dayset: new Set([day.day]), fls: new Set(b.fl || ''), tags: [...(b.tags || [])], mt: [...(b.mt || [])], tp: [...(b.tp || [])] });
    else { v.dayset.add(day.day); for (const c of b.fl || '') v.fls.add(c); v.a += b.a || 0; v.visits += b.visits || 0; v.f = Math.min(v.f, b.f); v.ret = v.ret || b.ret || +b.vn > 1;
      for (const t of b.tags || []) if (!v.tags.includes(t)) v.tags.push(t); for (const m of b.mt || []) if (!v.mt.includes(m)) v.mt.push(m); for (const m of b.tp || []) if (!v.tp.includes(m)) v.tp.push(m);
      if (b.l > v.l) { for (const k of ['l', 'lp', 'm', 'city', 'cc', 'q', 'nm', 'src', 'dv', 'os', 'br']) if (b[k] != null) v[k] = b[k]; v.tag = b.tag || v.tag; v.ref = v.ref || b.ref; v.rawLast = day.day; } }
    const x = V.get(b.h); x.rawLast ||= day.day; x.vn = b.vn;
  }
  const list = [...V.values()].map(v => { v.ret = v.ret || v.dayset.size > 1 || +v.vn > 1; return v; });
  const inWin = n => { const from = days[30 - n]; return list.filter(v => [...v.dayset].some(x => x >= from)); };
  const win = n => { const L = inWin(n), p = L.filter(v => v.a > 0);
    return { visitors: L.length, fresh: L.filter(v => !v.ret).length, back: L.filter(v => v.ret).length, climbed: L.filter(v => v.fls.has('S')).length, tops: L.filter(v => v.fls.has('U')).length, avgPlay: p.length ? Math.round(sum(p, v => v.a) / p.length) : null }; };
  // per-day series (the numbers the owner can scrub)
  const dayRows = days.map(k => { const x = byDay[k]; if (!x) return { day: k, visitors: 0, fresh: 0, back: 0, started: 0, tops: 0, play: 0 };
    const bs = (x.brief || []).filter(b => !b.me && !excluded.has(b.h)); const vis = Math.max(0, (x.visitors || 0) - (x.mine || 0));
    return { day: k, visitors: vis, fresh: bs.filter(b => !b.ret).length, back: bs.filter(b => b.ret).length, started: x.funnel?.started || 0, tops: x.funnel?.summit || 0, summits: x.summits || 0, play: x.playN ? Math.round(x.play / x.playN) : 0 }; });
  const todayRow = byDay[days[29]], hereNow = (todayRow?.now || []).filter(v => !v.me && !excluded.has(v.h));
  const live = { count: hereNow.length, climbing: hereNow.filter(v => v.lp === 'play').length, where: top(count(hereNow, v => (v.lp === 'play' && v.m ? lvName(v.m) : PAGE[v.lp] || 'Loading')), 6) };

  // visitor step-by-step timelines for the most recent people (cached, only refetched when they were seen again)
  const sorted = [...list].sort((a, b) => b.l - a.l), top30 = sorted.slice(0, 30);
  await Promise.all(top30.map(async v => { const ck = v.h + '|' + v.l; if (tlCache[ck]) return; try {
    const r = await get(`visitor?day=${encodeURIComponent(v.rawLast)}&id=${encodeURIComponent(v.h)}`), row = r.row; if (!row || row.me) return;
    const out = []; for (const e of row.e || []) { const t = say(e[2], e[3] || {}); if (t) out.push([(+row.b || 0) + (+e[0] || 0) * 100, t]); }
    tlCache[ck] = out.slice(-40); } catch {} }));
  for (const k of Object.keys(tlCache)) if (!top30.some(v => v.h + '|' + v.l === k)) delete tlCache[k];

  const players = sorted.slice(0, 300).map(v => { const id = hid(ctx, g.id, v.h); if (!id) return null; const named = v.nm && /^[A-Za-z0-9 _-]{1,40}$/.test(v.nm);
    return { id, name: named ? v.nm : 'Guest #' + id.slice(0, 4), first: v.f, last: v.l, days: v.dayset.size, visits: v.visits, play: v.a, ret: !!v.ret, build: BUILD[v.src] || clean(v.src), device: DEVN[v.dv] || clean(v.dv), os: clean(v.os), browser: clean(v.br),
      cc: v.cc === '??' ? '' : clean(v.cc), city: clean(v.city), from: v.tags[0] ? 'link: ' + clean(v.tags[0]) : clean(v.ref) || 'direct', steps: [...'TPSCU'].filter(c => v.fls.has(c)).join(''), reached: v.mt.slice(0, 8).map(lvName), summited: v.tp.slice(0, 8).map(lvName),
      leftOn: v.q?.lv ? lvName(v.q.lv) : '', tl: tlCache[v.h + '|' + v.l] || null }; }).filter(Boolean);

  // gameplay: the funnel, where people left, mountains, trials
  const F = { visit: list.length }; for (const [k] of STEPS) F[k] = list.filter(v => v.fls.has(k)).length;
  const sum30 = days.map(k => byDay[k]).filter(Boolean), add = (o, k, n) => { o[k] = (o[k] || 0) + n; };
  const leftOn = {}, did = {}, probs = {}, hours = Array(24).fill(0), loads = {}, shown = {}, M = {}, T = {};
  const didMap = { rope: 'Ropes placed', ladder: 'Ladders placed', sign: 'Signs placed' };
  for (const x of sum30) {
    for (const k in x.leftOn || {}) add(leftOn, PAGE[k] || 'Before the game showed', x.leftOn[k]);
    for (const k in x.items || {}) add(did, didMap[k] || k, x.items[k]);
    for (const [k, l] of [['used', 'Used a rope or ladder'], ['thanks', 'Thank-yous sent'], ['letters', 'Letters read'], ['signins', 'Google sign-ins'], ['pads', 'Controllers plugged in'], ['tutDone', 'Finished the tutorial']]) if (x[k]) add(did, l, x[k]);
    for (const k in x.errors || {}) add(probs, clean(k), x.errors[k]); for (const k in x.apiFail || {}) add(probs, 'Server call failed: ' + clean(k), x.apiFail[k]);
    (x.hours || []).forEach((v, i) => { hours[i] += v; });
    for (const [p, ms] of x.loads || []) (loads[p] ||= []).push(ms); for (const [p, ms] of x.shown || []) (shown[p] ||= []).push(ms);
    for (const lv in x.mtn || {}) { const m = x.mtn[lv], t = M[lv] ||= { st: 0, stV: 0, up: 0, upV: 0, cp: {}, ht: {}, q: [], fa: [], ti: [] };
      t.st += m.st; t.stV += m.stV; t.up += m.up; t.upV += m.upV; for (const c in m.cp) add(t.cp, c, m.cp[c]); for (const h in m.ht) add(t.ht, h, m.ht[h]); t.q.push(...(m.q || [])); t.fa.push(...(m.fa || [])); t.ti.push(...(m.ti || [])); }
    for (const lv in x.trials || {}) { const m = x.trials[lv], t = T[lv] ||= { st: 0, stV: 0, fin: 0, ti: [] }; t.st += m.st; t.stV += m.stV; t.fin += m.fin; t.ti.push(...(m.ti || [])); }
  }
  const mapDir = g.adapter.levelsDir ? ctx.tilde(g.adapter.levelsDir) : null, fmt1 = n => Math.round(n * 10) / 10;
  const mountains = Object.entries(M).filter(([lv, m]) => m.st || m.q.length || m.fa.length).sort((a, b) => (/^trial-/.test(a[0]) - /^trial-/.test(b[0])) || b[1].st - a[1].st).map(([lv, m]) => {
    const o = { id: lv, name: lvName(lv), main: !/^trial-/.test(lv), started: m.stV, climbs: m.st, tops: m.upV, summits: m.up, quits: m.q.length, falls: m.fa.length, camps: Object.keys(m.cp).sort((a, b) => a - b).map(c => [+c, m.cp[c]]), height: [25, 50, 75].map(k => [k, m.ht[k] || 0]),
      time: m.ti.length ? { fast: Math.min(...m.ti), mid: median(m.ti), slow: Math.max(...m.ti), n: m.ti.length } : null, quitAt: m.q.slice(-250).map(([x, y, l]) => [fmt1(x / 8 + .4), fmt1(y / 8 + .8), l ? 1 : 0]), fallAt: m.fa.slice(-200).map(([x, y, t]) => [fmt1(x / 8 + .4), fmt1(y / 8 + .8), t]) };
    try { if (mapDir) { const rows = fs.readFileSync(path.join(mapDir, lv + '.txt'), 'utf8').split('\n').filter(r => r.length), W = Math.max(...rows.map(r => r.length)), f = Math.max(1, Math.ceil(W / 160)), grid = [], marks = { c: [], f: [] };
      for (let y = 0; y < rows.length; y += f) { let s = ''; for (let x = 0; x < W; x += f) { let solid = 0; for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) { const ch = (rows[y + dy] || '')[x + dx] || '.'; if (ch !== '.' && !'CFS '.includes(ch)) solid = 1; } s += solid; } grid.push(s); }
      rows.forEach((r, y) => { for (let x = 0; x < r.length; x++) { if (r[x] === 'C') marks.c.push([x, y]); if (r[x] === 'F') marks.f.push([x, y]); } });
      o.map = { w: W, h: rows.length, f, rows: grid, camps: marks.c.sort((a, b) => b[1] - a[1]), top: marks.f }; } } catch {}
    return o; });
  const trials = Object.entries(T).sort((a, b) => b[1].st - a[1].st).slice(0, 14).map(([lv, t]) => ({ name: lvName(lv).replace('Trial: ', ''), players: t.stV, finishes: t.fin, fast: t.ti.length ? Math.min(...t.ti) : null, mid: t.ti.length ? median(t.ti) : null }));
  const speed = Object.keys({ ...loads, ...shown }).map(p => ({ name: PAGE[p] || p, loaded: loads[p] ? Math.round(median(loads[p])) : null, ready: shown[p] ? Math.round(median(shown[p])) : null, n: (shown[p] || loads[p]).length }));

  // growth
  const from = count(list, v => v.tags.length ? 'Tracked link: ' + clean(v.tags[0]) : v.ref ? clean(v.ref) : v.br === 'Reddit app' ? 'Reddit app' : 'Typed it in / no link info');
  const growth = { sources: top(from, 14), countries: top(count(list, v => v.cc === '??' ? '' : v.cc), 16), cities: top(count(list, v => v.city ? clean(v.city) + (v.cc ? ', ' + v.cc : '') : ''), 12), devices: top(count(list, v => DEVN[v.dv] || v.dv), 5),
    systems: top(count(list, v => clean(v.os) + ' · ' + clean(v.br)), 8), builds: top(count(list, v => BUILD[v.src] || v.src), 5), hours, newRet: { fresh: list.filter(v => !v.ret).length, back: list.filter(v => v.ret).length },
    retention: { back: list.filter(v => v.ret).length, of: list.length }, tags: top(count(list.flatMap(v => v.tags), t => clean(t)), 12) };
  let social = []; try { const s = await get('social'); social = (s.links || []).slice(0, 12).map(l => { const st = (s.stats || {})[l.tag] || {}, tagged = list.filter(v => v.tags.includes(l.tag));
    return { tag: clean(l.tag), kind: clean(l.kind), title: clean(st.title || l.title || '').slice(0, 60), where: clean(st.where), came: tagged.length, climbed: tagged.filter(v => v.fls.has('S')).length, tops: tagged.filter(v => v.fls.has('U')).length, views: st.views ?? st.ups ?? null }; }); } catch {}
  return { game: g.id, kind: 'adminapi', at: now, days, summary: { today: win(1), d7: win(7), d30: win(30), live }, series: dayRows,
    players: { total: list.length, shown: players.length, list: players, steps: STEPS },
    gameplay: { funnel: [['Visited', F.visit], ...STEPS.map(([k, w]) => [w, F[k] || 0])], leftOn: top(leftOn, 8), did: top(did, 12), problems: top(probs, 8), speed, mountains, trials },
    growth: { ...growth, social }, money: moneyFor(g.id, ctx) };
}

// ------------------------------------------------------------------ database games (Supabase tables, read-only)
const FIGHTERS = {};
const fname = f => FIGHTERS[f] || (f ? f[0].toUpperCase() + f.slice(1) : '?');
const PACKS = {};
const SURVEY_Q = [['fun', 'How fun'], ['fairness', 'How fair'], ['my_strength', 'Own fighter strength'], ['rival_op', 'Rival felt overpowered']];
const srcLabel = s => !s ? null : s.c ? 'Creator · ' + clean(s.c) : s.utm_source ? clean(s.utm_source) + (s.utm_campaign ? ' · ' + clean(s.utm_campaign) : '') : s.ref ? clean(s.ref) : 'Direct';
const scoreOf = m => { try { const s = typeof m.score === 'string' ? JSON.parse(m.score) : m.score; return s && typeof s === 'object' ? s : null; } catch { return null; } };
const COIN_WORDS = [[/^win 2.0/, 'Win 2-0'], [/^win 2.1/, 'Win 2-1'], [/^loss$/, 'Loss (consolation)'], [/^reward$/, 'Rewards and events'], [/daily limit/, 'Daily bonus']];

export async function databaseDetail(g, ctx) {
  const env = Object.fromEntries(ctx.readKeyFile(g.adapter.envFile).split('\n').map(l => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map(m => [m[1], m[2].replace(/^["']|["']$/g, '')]));
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Error('Database key missing');
  const H = { apikey: env.SUPABASE_SECRET_KEY, authorization: 'Bearer ' + env.SUPABASE_SECRET_KEY };
  const all = async (p, max = 60000) => { const rows = []; for (let off = 0; off < max; off += 1000) { const r = await fetch(`${env.SUPABASE_URL}/rest/v1/${p}${p.includes('?') ? '&' : '?'}limit=1000&offset=${off}`, { headers: H, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error('database ' + p.split('?')[0] + ' ' + r.status); const pg = await r.json(); rows.push(...pg); if (pg.length < 1000) break; } return rows; };
  const opt = p => p.catch(() => null);
  const since = new Date(Date.now() - 31 * DAY).toISOString();
  const [profiles, matches, purchases, coinLog, owned, items, surveys, sessions, creators, creatorSales, links, starts, acts] = await Promise.all([
    all('profiles?select=*&order=created_at'), all('matches?select=id,user_id,mode,fighter,rival,started_at,ended_at,result,score,coins,opponent_id&order=started_at'), opt(all('purchases?select=*&order=created_at')),
    all('coin_log?select=user_id,amount,reason,ref,at&order=at'), all('owned?select=user_id,item_id,bought_at&order=bought_at'), all('items?select=id,fighter,kind,name,price,rarity,on_sale'),
    opt(all('balance_surveys?select=*&order=created_at')), opt(all('play_sessions?select=user_id,started_at,last_seen_at,platform,pages&order=started_at')), opt(all('creators?select=code,name')), opt(all('creator_sales?select=*&order=created_at')),
    opt(all('visitor_players?select=visitor,player')), opt(all(`visitor_events?select=visitor,at,page,country,city,device,browser,os,platform,data&name=eq.visit_start&at=gte.${since}&order=id`)),
    opt(all(`visitor_events?select=visitor,name,page&name=in.(click,rage,field,form,scroll,rotate,gamepad,setting,match_start,match_end,tutorial_step,tutorial_skip,tutorial_complete,starter_pick,sign_up,login,purchase,begin_checkout,page)&at=gte.${since}&order=id`)),
  ]);
  // auth users: only used here to find the owner's own accounts (and plus-addresses). Emails never leave this function.
  const users = []; try { for (let page = 1; page < 40; page++) { const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers: H, signal: AbortSignal.timeout(30000) }); if (!r.ok) break; const j = await r.json(), l = Array.isArray(j) ? j : j.users || []; users.push(...l); if (l.length < 1000) break; } } catch {}
  const base = e => e ? String(e).toLowerCase().replace(/\+[^@]*@/, '@') : null, ownerBases = new Set((g.adapter.ownerEmails || []).map(base));
  const team = new Set(users.filter(u => ownerBases.has(base(u.email))).map(u => u.id));
  for (const id of g.adapter.extraTesterIds || []) team.add(id);
  const prov = Object.fromEntries(users.map(u => [u.id, u.app_metadata?.provider || null])), conf = Object.fromEntries(users.map(u => [u.id, !!(u.email_confirmed_at || u.confirmed_at)]));
  const now = Date.now(), ts = s => s ? Date.parse(s) : NaN, ok = r => r.user_id && !team.has(r.user_id);
  const itemBy = new Map(items.map(i => [i.id, i]));
  const P = new Map(); for (const p of profiles) if (!team.has(p.id)) P.set(p.id, { id: p.id, user: p.username || null, joined: ts(p.created_at), coins: p.coins || 0, tokens: p.skin_tokens || 0, marketing: !!p.marketing_opt_in, source: p.first_touch, platform: p.last_platform, provider: prov[p.id] || null, confirmed: !!conf[p.id], m: [], buys: [], own: [], cl: [], ses: [] });
  for (const m of matches.filter(ok)) { m.t0 = ts(m.started_at); m.t1 = ts(m.ended_at); P.get(m.user_id)?.m.push(m); }
  const buysAll = (purchases || []).filter(ok); for (const x of buysAll) { x.t = ts(x.created_at); P.get(x.user_id)?.buys.push(x); }
  const seen = new Set(); for (const o of owned.filter(ok)) { const k = o.user_id + o.item_id; if (seen.has(k)) continue; seen.add(k); o.t = ts(o.bought_at); P.get(o.user_id)?.own.push(o); }
  for (const x of coinLog.filter(ok)) { x.t = ts(x.at); P.get(x.user_id)?.cl.push(x); }
  for (const s of (sessions || []).filter(ok)) { s.t0 = ts(s.started_at); s.t1 = ts(s.last_seen_at); P.get(s.user_id)?.ses.push(s); }
  const players = [...P.values()];
  for (const p of players) {
    p.acts = [p.joined, ...p.m.flatMap(m => [m.t0, m.result ? m.t1 : NaN]), ...p.ses.flatMap(s => [s.t0, s.t1]), ...p.buys.map(x => x.t), ...p.cl.map(x => x.t)].filter(isFinite).sort((a, b) => a - b);
    p.last = p.acts.at(-1) || p.joined; p.dayset = new Set(p.acts.map(pday));
    const fin = p.m.filter(m => m.result); p.played = p.m.length; p.fin = fin.length; p.wins = fin.filter(m => m.result === 'win').length;
    let run = 0; p.streak = 0; for (const m of fin) { run = m.result === 'win' ? run + 1 : 0; p.streak = Math.max(p.streak, run); }
    p.flawless = fin.filter(m => m.result === 'win' && scoreOf(m)?.theirs === 0).length;
    const fc = count(p.m, m => m.fighter), mainE = Object.entries(fc).sort((a, b) => b[1] - a[1])[0]; p.main = mainE?.[0] || null; p.fc = fc;
    p.spent = sum(p.buys, x => x.amount_cents); p.itemsOwned = p.own.filter(o => itemBy.get(o.item_id)?.kind !== 'fighter'); p.fightersOwned = p.own.filter(o => itemBy.get(o.item_id)?.kind === 'fighter');
    p.playMs = sum(p.ses, s => Math.max(0, s.t1 - s.t0) + MIN);
    const quiet = (now - p.last) / DAY; p.status = now - p.joined < 7 * DAY ? 'new' : quiet <= 3 ? 'active' : quiet <= 14 ? 'cooling' : 'gone';
    p.id8 = hid(ctx, g.id, p.id);
  }
  const days = dayList(30), dk = t => pday(t), idx = Object.fromEntries(days.map((k, i) => [k, i]));
  const z = () => days.map(() => 0);
  const S = { active: z(), signups: z(), cpu: z(), online: z(), revenue: z(), earned: z(), spent: z(), visitors: z() };
  const activeDay = days.map(() => new Set());
  for (const p of players) { for (const t of p.acts) { const i = idx[dk(t)]; if (i != null) activeDay[i].add(p.id); } const i = idx[dk(p.joined)]; if (i != null) S.signups[i]++; for (const m of p.m) { const j = idx[dk(m.t0)]; if (j != null) S[m.mode === 'online' ? 'online' : 'cpu'][j]++; } }
  activeDay.forEach((s, i) => { S.active[i] = s.size; });
  for (const x of buysAll) { const i = idx[dk(x.t)]; if (i != null) S.revenue[i] += x.amount_cents || 0; }
  for (const x of coinLog.filter(ok)) { const i = idx[dk(ts(x.at))]; if (i != null) { if (x.amount > 0) S.earned[i] += x.amount; else S.spent[i] -= x.amount; } }

  // anonymous visitors (the game's own admin page): bots and the owner's own devices left out with the same rules
  const linkOf = {}; for (const l of links || []) (linkOf[l.visitor] ||= []).push(l.player);
  const actedBy = {}, pagesBy = {}; for (const e of acts || []) { if (e.name === 'page') (pagesBy[e.visitor] ||= new Set()).add(e.page); else actedBy[e.visitor] = 1; }
  const low = s => String(s ?? '').trim().toLowerCase(), plc = v => v.city ? low(v.city) + '|' + low(v.country) : '';
  const NO_CHIP = /^(google|no webgl)$|swiftshader|llvmpipe|softpipe|basic render/i, SERVER_CLOCK = new Set(['', 'utc', 'unknown', 'etc/utc', 'etc/unknown', 'etc/gmt', 'gmt']);
  const V = new Map(); for (const s of starts || []) { const v = V.get(s.visitor); const at = ts(s.at); if (!v) V.set(s.visitor, { ...s, t0: at, t1: at, n: 1, start: s.data || {} }); else { v.t1 = Math.max(v.t1, at); v.n++; } }
  const homeCount = {}; for (const [id, v] of V) if ((linkOf[id] || []).some(u => team.has(u)) && plc(v)) homeCount[plc(v)] = (homeCount[plc(v)] || 0) + 1;
  const home = Object.entries(homeCount).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const appPublic = !!g.adapter.appPublic, realV = [];
  for (const [id, v] of V) {
    const s = v.start, ln = linkOf[id] || [], gpu = String(s.gpu ?? '').trim(), pages = pagesBy[id]?.size || 0, acted = pages > 1 || actedBy[id];
    if (ln.some(u => team.has(u))) continue; if (low(v.platform) === 'ios' && !appPublic) continue;
    if (!ln.length) { let bot = '';
      if (!acted) { if (NO_CHIP.test(gpu)) bot = 1; else if (SERVER_CLOCK.has(low(s.tz)) && !s.touch) bot = 1; else if (low(v.os) === 'ios' && (+s.memory > 0 || s.net)) bot = 1; else if (low(v.device) === 'phone' && +s.cores > 12) bot = 1; else if (low(v.city) === 'boardman') bot = 1; }
      if (bot) continue; if (home && plc(v) === home) continue; if (pagesBy[id] && [...pagesBy[id]].every(x => x === 'login') && !s.utm_source) continue; }
    realV.push({ id, t0: v.t0, t1: v.t1, device: v.device, browser: v.browser, os: v.os, platform: v.platform, country: v.country, city: v.city, from: clean(s.utm_source || s.from || s.landing || 'direct'), ret: +s.visit_no > 1, linked: ln.length > 0 });
  }
  for (const v of realV) { const i = idx[dk(v.t0)]; if (i != null) S.visitors[i]++; }

  // windows
  const win = n => { const a = Date.now() - 0, from = days[30 - n], inW = t => dk(t) >= from, act = players.filter(p => p.acts.some(inW)), fresh = act.filter(p => inW(p.joined));
    const ms = players.flatMap(p => p.m).filter(m => inW(m.t0)), rev = sum(buysAll.filter(x => inW(x.t)), x => x.amount_cents), vis = realV.filter(v => inW(v.t0));
    return { players: act.length, fresh: fresh.length, back: act.length - fresh.length, signups: players.filter(p => inW(p.joined)).length, matches: ms.length, revenue: rev, visitors: vis.length, buyers: new Set(buysAll.filter(x => inW(x.t)).map(x => x.user_id)).size }; };
  const liveS = (sessions || []).filter(s => ok(s) && now - ts(s.last_seen_at) < 5 * MIN);
  const live = { count: new Set(liveS.map(s => s.user_id)).size, web: liveS.filter(s => s.platform !== 'ios').length, app: liveS.filter(s => s.platform === 'ios').length };

  // gameplay
  const fin = players.flatMap(p => p.m).filter(m => m.result), rng = n => players.flatMap(p => p.m).filter(m => n > 30 || dk(m.t0) >= days[30 - n]);
  const fstats = n => { const mm = rng(n), ff = mm.filter(m => m.result); return Object.keys(FIGHTERS).map(f => { const a = mm.filter(m => m.fighter === f), d = ff.filter(m => m.fighter === f), w = d.filter(m => m.result === 'win').length, cpu = d.filter(m => m.mode === 'cpu'), on = d.filter(m => m.mode === 'online');
    return { f, name: fname(f), picks: a.length, done: d.length, wr: pctOf(w, d.length), cpuWr: pctOf(cpu.filter(m => m.result === 'win').length, cpu.length), cpuN: cpu.length, onWr: pctOf(on.filter(m => m.result === 'win').length, on.length), onN: on.length,
      mains: players.filter(p => p.main === f).length, owners: players.filter(p => p.fightersOwned.some(o => o.item_id === 'fighter-' + f)).length }; }).filter(x => x.picks || x.owners).sort((a, b) => b.picks - a.picks); };
  const mf = Object.keys(FIGHTERS).filter(f => fin.some(m => m.fighter === f)), mr = [...new Set(fin.map(m => m.rival).filter(Boolean))];
  const matrix = { rows: mf.map(fname), cols: mr.map(fname), cells: mf.map(f => mr.map(r => { const ms = fin.filter(m => m.fighter === f && m.rival === r); return ms.length ? [Math.round(100 * ms.filter(m => m.result === 'win').length / ms.length), ms.length] : null; })) };
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0)); for (const m of fin) { const d = new Date(m.t0); heat[d.getDay()][d.getHours()]++; }
  const sv = (surveys || []).filter(s => !s.user_id || !team.has(s.user_id)), avgQ = k => { const v = sv.map(s => +s.answers?.[k]).filter(x => x >= 1 && x <= 5); return { avg: v.length ? Math.round(sum(v) / v.length * 10) / 10 : null, n: v.length }; };
  const opV = {}; for (const s of sv) { const v = +s.answers?.rival_op; if (v >= 1) (opV[s.rival] ||= []).push(v); }
  const best = (f, min = 1) => { const s = [...players].sort((a, b) => f(b) - f(a))[0]; return s && f(s) >= min ? { id: s.id8, name: nameOf(s), v: f(s) } : null; };
  const nameOf = p => p.user || 'Player #' + p.id8.slice(0, 4);
  const hall = [['Most dedicated', best(p => p.played), 'matches'], ['Win streak', best(p => p.streak, 2), 'wins in a row'], ['Flawless wins (2-0)', best(p => p.flawless), 'wins'], ['Biggest supporter', best(p => p.spent), 'cents'], ['Most coins unspent', best(p => p.coins, 500), 'coins'], ['Collector', best(p => p.itemsOwned.length), 'skins']].filter(x => x[1]);
  const mm = rng(30); const tutorial = {}; for (const e of acts || []) if (e.name.startsWith('tutorial')) tutorial[e.name] = (tutorial[e.name] || 0) + 1;
  const gameplay = { matches: { total: players.reduce((a, p) => a + p.played, 0), finished: fin.length, cpu: fin.filter(m => m.mode === 'cpu').length, online: fin.filter(m => m.mode === 'online').length, abandoned: players.flatMap(p => p.m).filter(m => !m.result && now - m.t0 > 20 * MIN).length },
    fighters: { d7: fstats(7), d30: fstats(30), all: fstats(365) }, matrix, heat, surveys: { n: sv.length, q: SURVEY_Q.map(([k, l]) => [l, avgQ(k).avg, avgQ(k).n]), op: Object.entries(opV).map(([f, v]) => [fname(f), Math.round(sum(v) / v.length * 10) / 10, v.length]).sort((a, b) => b[1] - a[1]),
      comments: sv.filter(s => s.comment?.trim()).slice(-5).reverse().map(s => ({ text: clean(s.comment).slice(0, 160), fighter: fname(s.fighter), rival: fname(s.rival), won: !!s.won })) }, hall, tutorial };

  // growth
  const stepPool = [['Signed up', () => true], ['Picked a fighter', p => p.fightersOwned.length > 0], ['Played a match', p => p.played > 0], ['Won a match', p => p.wins > 0], ['Played 5+ matches', p => p.played >= 5], ['Got a skin with coins', p => p.cl.some(x => x.amount < 0) || p.itemsOwned.length > 0], ['Paid real money', p => p.spent > 0]];
  let pool = players; const funnel = stepPool.map(([l, t]) => { pool = pool.filter(t); return [l, pool.length]; });
  const ret = n => { const el = players.filter(p => now - p.joined >= n * DAY); return { n: el.length, back: el.filter(p => p.acts.some(t => t >= p.joined + n * DAY)).length }; };
  const startWeek = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() - d.getDay() * DAY; };
  const weeks = {}; for (const p of players) (weeks[startWeek(p.joined)] ||= []).push(p);
  const cohort = Object.entries(weeks).sort((a, b) => b[0] - a[0]).slice(0, 8).map(([w, ps]) => ({ week: pday(+w), n: ps.length, cells: Array.from({ length: 8 }, (_, k) => { const a = +w + k * 7 * DAY, b = a + 7 * DAY; if (a > now) return null; return Math.round(100 * ps.filter(p => p.acts.some(t => t >= Math.max(a, k ? a : p.joined) && t < b && (k || t > p.joined + 10 * MIN))).length / ps.length); }) }));
  const srcC = count(players, p => srcLabel(p.source) || 'Not tracked'), perSrc = Object.keys(srcC).map(l => { const gp = players.filter(p => (srcLabel(p.source) || 'Not tracked') === l); return { name: l, avg: Math.round(sum(gp, p => p.played) / gp.length * 10) / 10, spent: sum(gp, p => p.spent) }; }).sort((a, b) => b.avg - a.avg).slice(0, 8);
  const growth = { funnel, retention: [1, 7, 30].map(n => ({ days: n, ...ret(n) })), cohort, sources: top(srcC), providers: top(count(players, p => p.provider === 'google' ? 'Google' : p.provider === 'email' ? 'Email and password' : p.provider || 'Unknown')), platforms: top(count(players, p => p.platform === 'ios' ? 'iPhone app' : p.platform === 'web' ? 'Web' : '')),
    perSource: perSrc, promo: { yes: players.filter(p => p.marketing).length, of: players.length },
    visitors: { total: realV.length, countries: top(count(realV, v => v.country), 16), sources: top(count(realV, v => v.from), 12), devices: top(count(realV, v => v.device), 5), systems: top(count(realV, v => v.os + ' · ' + v.browser), 8), builds: top(count(realV, v => v.platform === 'ios' ? 'iPhone app' : 'Web'), 3), newRet: { fresh: realV.filter(v => !v.ret).length, back: realV.filter(v => v.ret).length }, signedIn: realV.filter(v => v.linked).length } };

  // money
  const byPack = {}; for (const x of buysAll) { const c = byPack[x.pack] ||= { n: 0, c: 0 }; c.n++; c.c += x.amount_cents || 0; }
  const faucet = {}, sink = {}; for (const x of coinLog.filter(ok)) { if (x.amount > 0) { const k = (COIN_WORDS.find(([re]) => re.test(x.reason || ''))?.[1]) || 'Other'; faucet[k] = (faucet[k] || 0) + x.amount; } else { const it = itemBy.get(x.ref), k = !it ? 'Other' : it.kind === 'fighter' ? 'Fighter unlocks' : it.kind === 'skin' ? 'Skins' : 'Cosmetics'; sink[k] = (sink[k] || 0) - x.amount; } }
  const ownCount = {}; for (const p of players) for (const o of p.itemsOwned) ownCount[o.item_id] = (ownCount[o.item_id] || 0) + 1;
  const sup = [...players].filter(p => p.spent > 0).sort((a, b) => b.spent - a.spent).slice(0, 8);
  const money = { revenueDays: S.revenue, all: sum(buysAll, x => x.amount_cents), orders: buysAll.length, payers: new Set(buysAll.map(x => x.user_id)).size, perPlayer: players.length ? Math.round(sum(buysAll, x => x.amount_cents) / players.length) : 0,
    packs: Object.entries(byPack).sort((a, b) => b[1].c - a[1].c).map(([k, v]) => ({ name: PACKS[k] || k, n: v.n, cents: v.c })), supporters: sup.map(p => ({ id: p.id8, name: nameOf(p), cents: p.spent, n: p.buys.length })),
    latest: [...buysAll].sort((a, b) => b.t - a.t).slice(0, 10).map(x => ({ at: x.t, name: nameOf(P.get(x.user_id) || { id8: '0000' }), id: P.get(x.user_id)?.id8, pack: PACKS[x.pack] || x.pack, cents: x.amount_cents })),
    creators: (creators || []).map(c => ({ name: clean(c.code) + ' · ' + clean(c.name), cents: sum((creatorSales || []).filter(s => s.code === c.code && ok(s)), s => s.amount_cents), n: (creatorSales || []).filter(s => s.code === c.code && ok(s)).length })),
    coinFlow: { earned: S.earned, spent: S.spent }, faucet: top(faucet, 8), sink: top(sink, 8), topItems: Object.entries(ownCount).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, n]) => ({ name: itemBy.get(id)?.name || id, rarity: itemBy.get(id)?.rarity || '', n })),
    hoard: [...players].sort((a, b) => b.coins - a.coins).slice(0, 5).map(p => ({ id: p.id8, name: nameOf(p), coins: p.coins })) };

  const list = [...players].sort((a, b) => b.last - a.last).slice(0, 300).map(p => { const recent = [...p.m].sort((a, b) => b.t0 - a.t0).slice(0, 12);
    return { id: p.id8, name: nameOf(p), status: p.status, joined: p.joined, last: p.last, visits: p.ses.length, play: Math.round(p.playMs / 1000), played: p.played, finished: p.fin, wins: p.wins, wr: pctOf(p.wins, p.fin), main: p.main ? fname(p.main) : '', streak: p.streak, flawless: p.flawless,
      coins: p.coins, items: p.itemsOwned.length, spent: p.spent, platform: p.platform === 'ios' ? 'iPhone app' : p.platform === 'web' ? 'Web' : '', provider: p.provider === 'google' ? 'Google' : p.provider === 'email' ? 'Email' : p.provider || '', from: srcLabel(p.source) || '', daysActive: p.dayset.size,
      fighters: Object.entries(p.fc).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([f, n]) => [fname(f), n, p.m.filter(m => m.fighter === f && m.result === 'win').length, p.m.filter(m => m.fighter === f && m.result).length]),
      recent: recent.map(m => [m.t0, m.mode, fname(m.fighter), fname(m.rival), m.result || (now - m.t0 > 20 * MIN ? 'left' : ''), (scoreOf(m)?.mine != null ? scoreOf(m).mine + '-' + scoreOf(m).theirs : '')]),
      buys: p.buys.slice(-6).map(x => [x.t, PACKS[x.pack] || x.pack, x.amount_cents]), owns: p.itemsOwned.slice(-12).map(o => itemBy.get(o.item_id)?.name || o.item_id), fightersOwned: p.fightersOwned.map(o => fname(itemBy.get(o.item_id)?.fighter)) }; });
  return { game: g.id, kind: 'database', at: now, days, summary: { today: win(1), d7: win(7), d30: win(30), live }, series: Object.fromEntries(Object.entries(S).map(([k, v]) => [k, v])),
    players: { total: players.length, shown: list.length, list, statuses: top(count(players, p => p.status), 5) }, gameplay, growth, money: { ...money, stripe: moneyFor(g.id, ctx) },
    note: 'Your own accounts and plus-addresses are left out. Testers you marked by hand in the admin page are stored only in the browser of that admin page, so they cannot be left out here.' };
}
