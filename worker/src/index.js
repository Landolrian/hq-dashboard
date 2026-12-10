const parseAlertConfig = value => { try { const parsed = JSON.parse(value || '{}'); return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}; } catch { return {}; } };
import { alertText } from './alert-text.js';
import { LocalRelay } from './local-relay.js';
import { cloud, cloudCron } from './cloud.js';
// Phone dashboard "mailbox" worker.
// - Serves the app's screens (web/) as static assets.
// - Holds the latest state the Mac pushed, queues commands from the phone, keeps results.
// - Sends push alerts (APNs) when the Mac reports an event.
// The worker never sees the command key: commands are signed by the phone and checked by the Mac.
//
// Auth:
//   Mac helper -> worker : Authorization: Bearer <MAC_TOKEN>   (wrangler secret)
//   Phone/widget -> worker: X-Ts + X-Sig = hex HMAC-SHA256(readKey, ts + "\n" + METHOD + "\n" + path)
//                           readKey is registered here by the Mac at pairing time (one device at a time).
//   Pairing: the Mac stores an encrypted blob under a code id; the phone fetches it once (5 tries max, 7 days).

const J = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' },
});
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type,x-ts,x-sig,authorization',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
};

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/api/_cron') return new Response('Not found', { status: 404 });
    if (req.method === 'OPTIONS' && !url.pathname.startsWith('/mcp') && url.pathname !== '/api/t') return new Response(null, { headers: CORS });
    if (url.pathname.startsWith('/api/') || url.pathname === '/t.js' || url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) {
      const stub = env.MAILBOX.get(env.MAILBOX.idFromName('main'));
      return stub.fetch(req);
    }
    const res = await env.ASSETS.fetch(req);
    const h = new Headers(res.headers);
    h.set('cache-control', 'no-cache');
    return new Response(res.body, { status: res.status, headers: h });
  },
  async scheduled(_e, env) {
    const stub = env.MAILBOX.get(env.MAILBOX.idFromName('main'));
    await stub.fetch('https://do/api/_cron', { method: 'POST' });
  },
};

const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function hmacHex(keyHex, msg) {
  const k = await crypto.subtle.importKey('raw', fromHex(keyHex), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)));
}
const fromHex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
function safeEq(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export class Mailbox {
  constructor(state, env) {
    this.state = state; this.env = env; this.sql = state.storage.sql; this.localRelay = new LocalRelay(this);
    this.sql.exec(`create table if not exists cloud_visits (day text, game text, device text, country text, city text, lat real, lon real, source text, platform text)`);
    this.sql.exec(`create table if not exists kv (k text primary key, v text)`);
    this.sql.exec(`create table if not exists cmds (id text primary key, at integer, body text, sig text, status text, taken integer)`);
    this.sql.exec(`create table if not exists results (id text primary key, at integer, body text)`);
    this.sql.exec(`create table if not exists uploads (id text, n integer, at integer, data text, primary key (id, n))`);
    this.sql.exec(`create table if not exists alerts (n integer primary key autoincrement, at integer, body text)`);
  }
  get(k) { const r = this.sql.exec('select v from kv where k=?', k).toArray()[0]; return r ? JSON.parse(r.v) : null; }
  put(k, v) { this.sql.exec('insert into kv (k,v) values (?,?) on conflict(k) do update set v=excluded.v', k, JSON.stringify(v)); }

  macOk(req) {
    const t = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    return !!this.env.MAC_TOKEN && safeEq(t, this.env.MAC_TOKEN);
  }
  async phoneOk(req, path) {
    const dev = this.get('device'); if (!dev) return false;
    const ts = Number(req.headers.get('x-ts')), sig = req.headers.get('x-sig') || '';
    if (!ts || Math.abs(Date.now() - ts) > 300_000) return false;
    return safeEq(sig, await hmacHex(dev.readKey, `${ts}\n${req.method}\n${path}`));
  }

  async fetch(req) {
    const url = new URL(req.url), p = url.pathname, M = req.method;
    const body = async () => { try { return await req.json(); } catch { return {}; } };

    if (url.hostname === 'local-relay.internal') return this.localRelay.fetch(req);
    const cloudResponse = await cloud(this, req); if (cloudResponse) return cloudResponse;

    // ---------------- public
    if (p === '/api/ping') return J({ ok: true, now: Date.now(), v: 7 });
    if (p === '/api/stripe-webhook' && M === 'POST') return this.stripeWebhook(req);
    if (p === '/api/pair' && M === 'POST') {          // phone: fetch the encrypted pairing blob once
      const b = await body(); const pair = this.get('pair');
      if (!pair || pair.expires < Date.now()) return J({ error: 'No pairing code is waiting. Run setup on the Mac.' }, 404);
      if (!safeEq(String(b.codeId || ''), pair.codeId)) {
        pair.tries = (pair.tries || 0) + 1;
        if (pair.tries >= 5) { this.put('pair', null); return J({ error: 'Too many wrong codes. Make a new one on the Mac.' }, 403); }
        this.put('pair', pair); return J({ error: 'Wrong code.' }, 403);
      }
      this.put('pair', null);
      return J({ blob: pair.blob });
    }

    // ---------------- Mac helper
    if (p.startsWith('/api/mac/')) {
      if (!this.macOk(req)) return J({ error: 'no' }, 401);
      if (p === '/api/mac/relay' && M === 'GET') return this.localRelay.connect(req);
      if (p === '/api/mac/pairing' && M === 'POST') {  // {codeId, blob, readKey}
        const b = await body();
        this.put('pair', { codeId: b.codeId, blob: b.blob, expires: Date.now() + 7 * 864e5, tries: 0 });
        this.put('pendingDevice', { readKey: b.readKey });
        return J({ ok: true });
      }
      if (p === '/api/mac/state' && M === 'POST') {
        const b = await body(); const cur = this.get('state') || {};
        Object.assign(cur, b, { pushedAt: Date.now() });
        this.put('state', cur); this.put('macSeen', Date.now());
        if (this.get('macDownAlerted')) { this.put('macDownAlerted', false); }
        return J({ ok: true });
      }
      if (p === '/api/mac/detail' && M === 'POST') {   // {game, data}: the game detail screen's numbers, one slot per game
        const b = await body(), id = String(b.game || '');
        if (!/^[a-z0-9-]{1,32}$/.test(id) || !b.data) return J({ error: 'bad' }, 400);
        const s = JSON.stringify(b.data); if (s.length > 1_700_000) return J({ error: 'too big' }, 413);
        this.put('detail:' + id, b.data); return J({ ok: true });
      }
      if (p === '/api/mac/pull' && M === 'POST') {
        this.put('macSeen', Date.now());
        const rows = this.sql.exec(`select id, body, sig from cmds where status='queued' order by at limit 10`).toArray();
        for (const r of rows) this.sql.exec(`update cmds set status='taken', taken=? where id=?`, Date.now(), r.id);
        return J({ cmds: rows });
      }
      if (p === '/api/mac/result' && M === 'POST') {
        const b = await body(); if (!b.id) return J({ error: 'id' }, 400);
        this.sql.exec(`insert or replace into results (id, at, body) values (?,?,?)`, b.id, Date.now(), JSON.stringify(b).slice(0, 200_000));
        this.sql.exec(`update cmds set status=? where id=?`, b.done ? 'done' : 'running', b.id);
        return J({ ok: true });
      }
      if (p === '/api/mac/upload' && M === 'POST') {   // {id} -> {data: base64}
        const b = await body();
        const rows = this.sql.exec('select data from uploads where id=? order by n', String(b.id || '')).toArray();
        return J({ data: rows.length ? rows.map(r => r.data).join('') : null });
      }
      if (p === '/api/mac/upload/done' && M === 'POST') {
        const b = await body(); this.sql.exec('delete from uploads where id=?', String(b.id || '')); return J({ ok: true });
      }
      if (p === '/api/mac/alerts/clear' && M === 'POST') {   // {kind, contains}: remove test alerts from the phone's bell
        const b = await body(); const rows = this.sql.exec('select n, body from alerts').toArray(); let k = 0;
        for (const r of rows) { let a = {}; try { a = JSON.parse(r.body); } catch {} if ((!b.kind || a.kind === b.kind) && (!b.contains || JSON.stringify(a).includes(String(b.contains)))) { this.sql.exec('delete from alerts where n=?', r.n); k++; } }
        return J({ ok: true, removed: k });
      }
      if (p === '/api/mac/alert' && M === 'POST') {
        const b = await body();
        if (b.kind === 'sale' && b.sale) return J(await this.sale(b.sale));
        const message = alertText(b.type, b.data, parseAlertConfig(this.env.GAME_WORDS), parseAlertConfig(this.env.GAME_NAMES));
        if (!message || b.type === 'test') return J({ error: 'invalid alert' }, 400);
        return J(await this.alert(message.title, message.body, message.kind, { target: b.target && typeof b.target === 'object' ? { tab: String(b.target.tab || ''), win: String(b.target.win || ''), game: String(b.target.game || ''), port: Number(b.target.port) || undefined, title: String(b.target.title || '') } : null }));
      }
      return J({ error: 'unknown' }, 404);
    }

    if (p === '/api/_cron') {
      await cloudCron(this);
      this.sql.exec("delete from kv where (k like 'localTicket:%' and json_extract(v, '$.expires') < ?) or (k like 'localSession:%' and (json_extract(v, '$.last') < ? or json_extract(v, '$.created') < ?))", Date.now(), Date.now() - 20 * 60000, Date.now() - 12 * 3600000);
      const seen = this.get('macSeen') || 0;
      if (seen && Date.now() - seen > 15 * 60_000 && !this.get('macDownAlerted')) {
        this.put('macDownAlerted', true);
        await this.templateAlert('macOffline');
      }
      this.sql.exec('delete from results where at < ?', Date.now() - 3 * 864e5);
      this.sql.exec('delete from cmds where at < ?', Date.now() - 3 * 864e5);
      this.sql.exec('delete from uploads where at < ?', Date.now() - 864e5);
      this.sql.exec('delete from alerts where at < ?', Date.now() - 7 * 864e5);
      return J({ ok: true });
    }

    // ---------------- phone (signed)
    if (p === '/api/hello' && M === 'POST') {          // first signed call after pairing: promotes the pending device
      const pend = this.get('pendingDevice'); const b = await body();
      if (pend) {
        const ts = Number(req.headers.get('x-ts'));
        const want = await hmacHex(pend.readKey, `${ts}\n${M}\n${p}`);
        if (Math.abs(Date.now() - ts) < 300_000 && safeEq(req.headers.get('x-sig') || '', want)) {
          this.put('device', { readKey: pend.readKey, name: String(b.name || 'iPhone').slice(0, 40), since: Date.now() });
          this.put('pendingDevice', null);
          return J({ ok: true, paired: true });
        }
      }
      if (await this.phoneOk(req, p)) return J({ ok: true });
      return J({ error: 'not paired' }, 401);
    }
    if (!(await this.phoneOk(req, p))) return J({ error: 'not paired' }, 401);

    if (p === '/api/state') {
      const s = this.get('state') || {};
      // Sales seen by the webhook are merged in, so the app celebrates even when the Mac is off.
      const ws = this.get('sales') || [];
      if (ws.length) {
        const m = s.money ||= { connected: true, todayCents: 0, salesToday: 0 };
        const have = new Set((m.recent || []).map(x => x.id));
        m.recent = [...ws.filter(x => !have.has(x.id)), ...(m.recent || [])].sort((a, b) => b.at - a.at).slice(0, 10);
        const day = this.get('saleDay') || {};
        if (day.day === this.today() && !m.connected) { m.connected = true; m.todayCents = day.cents; m.salesToday = day.n; }
      }
      return J({ ...s, macSeen: this.get('macSeen'), now: Date.now() });
    }
    if (p === '/api/detail' && M === 'GET') {
      const id = String(new URL(req.url).searchParams.get('game') || '');
      if (!/^[a-z0-9-]{1,32}$/.test(id)) return J({ error: 'bad' }, 400);
      return J(this.get('detail:' + id) || { empty: true });
    }
    if (p === '/api/widget') {
      const s = this.get('state') || {};
      return J({ ...(s.widget || {}), macSeen: this.get('macSeen'), now: Date.now() });
    }
    if (p === '/api/cmd' && M === 'POST') {             // {cmd: "<json>", sig}
      const b = await body(); let c;
      try { c = JSON.parse(b.cmd); } catch { return J({ error: 'bad cmd' }, 400); }
      if (!c.id || !/^[a-f0-9-]{16,64}$/.test(c.id)) return J({ error: 'bad id' }, 400);
      const n = this.sql.exec(`select count(*) c from cmds where status='queued'`).one().c;
      if (n > 50) return J({ error: 'queue full' }, 429);
      this.sql.exec(`insert or ignore into cmds (id, at, body, sig, status) values (?,?,?,?, 'queued')`, c.id, Date.now(), b.cmd, String(b.sig || ''));
      return J({ ok: true, id: c.id });
    }
    if (p === '/api/upload' && M === 'POST') {          // {data: base64 image} -> {id}; the Mac picks it up and deletes it
      const b = await body(), d = String(b.data || '');
      if (!d || d.length > 11_200_000 || !/^[A-Za-z0-9+/=]+$/.test(d)) return J({ error: d ? 'picture too big (8 MB max)' : 'no picture' }, 413);
      const head = d.slice(0, 8);
      if (!head.startsWith('/9j/') && !head.startsWith('iVBOR')) return J({ error: 'only JPEG or PNG' }, 415);
      const total = this.sql.exec('select coalesce(sum(length(data)),0) t from uploads').one().t;
      if (total + d.length > 60_000_000) return J({ error: 'too many pictures waiting' }, 429);
      const id = crypto.randomUUID(), at = Date.now();
      for (let i = 0, n = 0; i < d.length; i += 1_000_000, n++) this.sql.exec('insert into uploads (id, n, at, data) values (?,?,?,?)', id, n, at, d.slice(i, i + 1_000_000));
      return J({ ok: true, id });
    }
    if (p === '/api/results') {
      const since = Number(url.searchParams.get('since') || 0);
      const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 30);
      const rows = ids.length
        ? this.sql.exec(`select id, at, body from results where id in (${ids.map(() => '?').join(',')})`, ...ids).toArray()
        : this.sql.exec(`select id, at, body from results where at > ? order by at desc limit 40`, since).toArray();
      const queued = this.sql.exec(`select id, status from cmds where status in ('queued','taken','running') order by at desc limit 40`).toArray();
      return J({ results: rows.map(r => ({ ...JSON.parse(r.body), at: r.at })), pending: queued });
    }
    if (p === '/api/alerts/prefs' && M === 'POST') {
      const b = await body(), cur = this.get('alertPrefs') || {};
      for (const k of ['waiting', 'sale', 'site', 'deploy', 'usage', 'show']) if (typeof b[k] === 'boolean') cur[k] = b[k];
      this.put('alertPrefs', cur); return J({ prefs: cur });
    }
    if (p === '/api/alerts') {
      if (url.searchParams.has('prefs')) return J({ prefs: this.get('alertPrefs') || {} });
      return J({ prefs: this.get('alertPrefs') || {}, alerts: this.sql.exec(`select n, at, body from alerts order by n desc limit 40`).toArray().map(r => ({ n: r.n, at: r.at, ...JSON.parse(r.body) })) });
    }
    if (p === '/api/push/register' && M === 'POST') {
      const b = await body();
      if (!/^[a-f0-9]{32,200}$/.test(b.token || '')) return J({ error: 'bad token' }, 400);
      this.put('apnsToken', { token: b.token, sandbox: !!b.sandbox, at: Date.now() });
      return J({ ok: true, apnsReady: !!this.env.APNS_KEY_P8 });
    }
    if (p === '/api/push/test' && M === 'POST') {
      return J(await this.templateAlert('test'));
    }
    return J({ error: 'unknown' }, 404);
  }

  today() { return new Date().toLocaleDateString('en-CA', { timeZone: this.env.OWNER_TZ || 'UTC' }); }
  gameOf(text) {
    let words = {}; try { words = JSON.parse(this.env.GAME_WORDS || '{}'); } catch {}
    const t = text.toLowerCase(); for (const [w, g] of Object.entries(words)) if (t.includes(w)) return g;
    return null;
  }
  // One push per sale, whichever path (webhook or Mac) reports it first.
  async sale(x) {
    if (!x?.id) return { error: 'no id' };
    if (this.get('sale:' + x.id)) return { dup: true };
    this.put('sale:' + x.id, Date.now());
    const list = this.get('sales') || []; list.unshift(x); this.put('sales', list.slice(0, 20));
    const d = this.today(); let day = this.get('saleDay') || {};
    if (day.day !== d) day = { day: d, cents: 0, n: 0 };
    day.cents += x.cents; day.n += 1; this.put('saleDay', day);
    return this.templateAlert('sale', { ...x, todayCents: day.cents }, { sale: x, target: { tab: 'home', sale: x.id } });
  }
  async stripeWebhook(req) {
    const raw = await req.text(), secret = this.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) return J({ error: 'webhook secret not set' }, 503);
    const sig = req.headers.get('stripe-signature') || '';
    const t = (sig.match(/t=(\d+)/) || [])[1], v1s = [...sig.matchAll(/v1=([a-f0-9]+)/g)].map(m => m[1]);
    if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return J({ error: 'stale' }, 400);
    const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const want = hex(await crypto.subtle.sign('HMAC', k, enc.encode(`${t}.${raw}`)));
    if (!v1s.some(v => safeEq(v, want))) return J({ error: 'bad signature' }, 400);
    const ev = JSON.parse(raw);
    if (ev.type === 'charge.succeeded' || ev.type === 'checkout.session.completed') {
      const o = ev.data.object;
      if (ev.type === 'checkout.session.completed' && o.payment_status !== 'paid') return J({ received: true });
      // One sale = one payment intent, whichever event arrives first.
      const c = ev.type === 'charge.succeeded' ? o : { id: o.payment_intent || o.id, payment_intent: o.payment_intent, amount: o.amount_total || 0, amount_refunded: 0,
        description: o.metadata?.item || o.metadata?.product || o.metadata?.name || '', metadata: o.metadata || {}, created: o.created, calculated_statement_descriptor: '' };
      c.id = c.payment_intent || c.id;
      const text = `${c.description || ''} ${JSON.stringify(c.metadata || {})} ${c.calculated_statement_descriptor || ''}`;
      let names = {}; try { names = JSON.parse(this.env.GAME_NAMES || '{}'); } catch {}
      const game = this.gameOf(text) || this.env.DEFAULT_GAME || '';
      await this.sale({ id: c.id, cents: c.amount - (c.amount_refunded || 0), game, gameName: names[game] || '', item: String(c.description || c.metadata?.item || c.metadata?.product || '').slice(0, 60), at: c.created * 1000 });
    }
    return J({ received: true });
  }

  async templateAlert(type, data = {}, extra = {}) {
    const message = alertText(type, data, parseAlertConfig(this.env.GAME_WORDS), parseAlertConfig(this.env.GAME_NAMES));
    return message ? this.alert(message.title, message.body, message.kind, extra) : { stored: false, pushed: false, why: 'invalid alert' };
  }
  async alert(title, text, kind = 'info', extra = {}) {
    const rec = { title: String(title || '').slice(0, 120), body: String(text || '').slice(0, 300), kind, target: extra.target || null };
    // Never re-alert the same thing within 30 min; one push per kind per 90 s (the rest still land in the in-app list).
    const now = Date.now(), recent = this.get('pushLog') || [];
    const log = recent.filter(x => now - x.at < 30 * 60_000);
    const dup = kind !== 'test' && log.some(x => x.title === rec.title && x.body === rec.body);
    const burst = kind !== 'test' && kind !== 'sale' && log.some(x => x.kind === kind && now - x.at < 90_000);
    const prefs = this.get('alertPrefs') || {};
    if (dup) return { stored: false, pushed: false, why: 'duplicate' };
    rec.quiet = burst || prefs[kind] === false;
    this.sql.exec('insert into alerts (at, body) values (?,?)', now, JSON.stringify(rec));
    const rowN = this.sql.exec('select last_insert_rowid() as n').one().n;
    const res = await this.pushOut(rec, kind, extra, now, log, burst);
    rec.push = res.pushed ? 'Delivered to Apple' : 'Not sent: ' + String(res.why || 'unknown').replace(/[{}"]/g, '').slice(0, 80);
    this.sql.exec('update alerts set body = ? where n = ?', JSON.stringify(rec), rowN);
    return res;
  }
  async pushOut(rec, kind, extra, now, log, burst) {
    if (rec.quiet) { this.put('pushLog', log.concat({ at: now, title: rec.title, body: rec.body, kind }).slice(-50)); return { stored: true, pushed: false, why: burst ? 'batched' : 'turned off' }; }
    this.put('pushLog', log.concat({ at: now, title: rec.title, body: rec.body, kind }).slice(-50));
    const t = this.get('apnsToken');
    if (!t || !this.env.APNS_KEY_P8) return { stored: true, pushed: false, why: !t ? 'phone not registered' : 'no APNs key yet' };
    try {
      const jwt = await this.apnsJwt();
      const host = t.sandbox ? 'api.sandbox.push.apple.com' : 'api.push.apple.com';
      const r = await fetch(`https://${host}/3/device/${t.token}`, {
        method: 'POST',
        headers: { authorization: `bearer ${jwt}`, 'apns-topic': this.env.BUNDLE_ID, 'apns-push-type': 'alert', 'apns-priority': '10' },
        body: JSON.stringify({ aps: { alert: { title: rec.title, body: rec.body }, sound: kind === 'sale' ? 'sale.caf' : 'default', 'thread-id': kind, ...(kind === 'waiting' ? { category: 'WAITING' } : kind === 'sale' ? { category: 'SALE' } : kind === 'show' ? { category: 'SHOW' } : {}),
          ...(kind === 'sale' || kind === 'waiting' ? { 'interruption-level': 'time-sensitive' } : {}) }, kind, target: rec.target, ...extra }),
      });
      return { stored: true, pushed: r.ok, status: r.status, why: r.ok ? '' : await r.text(), env: t.sandbox ? 'sandbox' : 'production', tokenAgeH: Math.round((Date.now() - (t.at || 0)) / 36e5), apnsId: r.headers.get('apns-id') };
    } catch (e) { return { stored: true, pushed: false, why: String(e) }; }
  }
  async apnsJwt() {
    const cached = this.get('apnsJwt');
    if (cached && Date.now() - cached.at < 40 * 60_000) return cached.jwt;
    const b64u = s => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const head = b64u(JSON.stringify({ alg: 'ES256', kid: this.env.APNS_KEY_ID }));
    const claims = b64u(JSON.stringify({ iss: this.env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }));
    const pem = this.env.APNS_KEY_P8.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
    const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`));
    const jwt = `${head}.${claims}.${b64u(String.fromCharCode(...new Uint8Array(sig)))}`;
    this.put('apnsJwt', { jwt, at: Date.now() });
    return jwt;
  }
}
