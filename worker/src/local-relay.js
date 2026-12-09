const LIMIT = 20 * 1024 * 1024, IDLE = 20 * 60_000, LIFE = 12 * 3600_000;
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), x => x.toString(16).padStart(2, '0')).join('');
const fail = () => new Response('Open this from the Vibecoding HQ app', { status: 401, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s); };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hop = new Set(['connection', 'upgrade', 'transfer-encoding', 'keep-alive', 'proxy-authorization', 'proxy-authenticate', 'te', 'trailer', 'host']);
function cleanHeaders(headers) {
  const out = {};
  for (const [k, v] of headers) {
    if (hop.has(k) || k.startsWith('cf-') || k === 'x-forwarded-for' || k === 'x-real-ip') continue;
    if (k === 'cookie') { const c = v.split(';').filter(x => !/^\s*hql=/.test(x)).join(';').trim(); if (c) out[k] = c; }
    else out[k] = v;
  }
  return out;
}
async function readLimited(req) {
  if (Number(req.headers.get('content-length')) > LIMIT) throw Error('too large');
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader(), chunks = []; let n = 0, timedOut = false;
  const timer = setTimeout(() => { timedOut = true; reader.cancel().catch(() => {}); }, 30000);
  try { while (true) { const {value, done} = await reader.read(); if (timedOut) throw Error('timed out'); if (done) break; n += value.length; if (n > LIMIT) { reader.cancel().catch(() => {}); throw Error('too large'); } chunks.push(value); } }
  finally { clearTimeout(timer); reader.releaseLock(); }
  const all = new Uint8Array(n); let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; } return all;
}
export class LocalRelay {
  constructor(owner) { this.owner = owner; this.helper = null; this.pending = new Map(); this.sockets = new Map(); }
  send(message) { if (!this.helper) throw Error('relay offline'); this.helper.send(JSON.stringify(message)); }
  connect(req) {
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket required', {status: 426});
    const pair = new WebSocketPair(), client = pair[0], socket = pair[1];
    if (this.helper) { this.helper.close(1012, 'Replaced'); for (const p of this.pending.values()) p.abort(); for (const s of this.sockets.values()) { clearTimeout(s.timer); try { s.ws.close(1011, 'Relay replaced'); } catch {} } this.sockets.clear(); }
    this.helper = socket; socket.accept();
    socket.addEventListener('message', e => { if (this.helper === socket) this.message(e.data); });
    const close = () => { if (this.helper !== socket) return; this.helper = null; for (const p of this.pending.values()) p.abort(); for (const s of this.sockets.values()) { clearTimeout(s.timer); try { s.ws.close(1011, 'Relay disconnected'); } catch {} } this.sockets.clear(); };
    socket.addEventListener('close', close); socket.addEventListener('error', close);
    return new Response(null, {status: 101, webSocket: client});
  }
  message(data) {
    let m; try { m = JSON.parse(data); } catch { return; }
    if (m.type === 'register' && /^[a-f0-9]{64}$/.test(m.token) && Number.isInteger(m.port) && m.port >= 1024 && m.port <= 65535) {
      this.owner.put('localTicket:' + m.token, {port: m.port, expires: Date.now() + 120000});
      this.send({type:'registered', id:m.id}); return;
    }
    const s = this.sockets.get(m.id);
    if (s) {
      try { if (m.type === 'ws-frame') { s.touch(); s.ws.send(m.binary ? un64(m.data) : m.data); } else if (m.type === 'ws-close') { clearTimeout(s.timer); this.sockets.delete(m.id); s.ws.close(1000, 'Upstream closed'); } } catch { this.sockets.delete(m.id); }
      return;
    }
    const p = this.pending.get(m.id); if (!p) return;
    try {
      if (m.type === 'response') {
        if (p.started) throw Error('duplicate response'); p.started = true;
        const h = new Headers(m.headers); h.delete('transfer-encoding'); h.delete('connection');
        // The local app cannot replace the relay's authentication cookie.
        if ((h.get('set-cookie') || '').match(/(?:^|,\s*)hql=/i)) h.delete('set-cookie');
        p.resolve(new Response(p.noBody || [204, 205, 304].includes(m.status) ? null : p.stream.readable, {status: m.status, headers: h}));
      } else if (m.type === 'chunk') {
        const bytes = un64(m.data); p.size += bytes.length; if (p.size > LIMIT) throw Error('too large'); p.writer.write(bytes).catch(() => {});
      } else if (m.type === 'end') { this.finish(m.id); }
      else if (m.type === 'error') p.abort();
    } catch { p.abort(); }
  }
  finish(id) { const p = this.pending.get(id); if (!p) return; clearTimeout(p.timer); this.pending.delete(id); p.writer.close().catch(() => {}); }
  async fetch(req) {
    const url = new URL(req.url), now = Date.now();
    if (url.pathname === '/__hq/enter') {
      const token = url.searchParams.get('t') || '', key = 'localTicket:' + token;
      if (!/^[a-f0-9]{64}$/.test(token)) return fail();
      const ticket = this.owner.get(key); this.owner.sql.exec('delete from kv where k=?', key);
      if (!ticket || ticket.expires < now) return fail();
      const session = random(); this.owner.put('localSession:' + session, {port:ticket.port, created:now, last:now});
      return new Response(null, {status:302, headers:{location:'/', 'set-cookie':`hql=${session}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=43200`, 'cache-control':'no-store', 'referrer-policy':'no-referrer'}});
    }
    const token = (req.headers.get('cookie') || '').split(';').map(x => x.trim()).find(x => x.startsWith('hql='))?.slice(4) || '';
    if (!/^[a-f0-9]{64}$/.test(token)) return fail();
    const key = 'localSession:' + token, session = this.owner.get(key);
    if (!session || now - session.created > LIFE || now - session.last > IDLE) { this.owner.sql.exec('delete from kv where k=?', key); return fail(); }
    session.last = now; this.owner.put(key, session);
    if (!this.helper) return new Response('Local relay offline', {status:503});
    const id = crypto.randomUUID(), path = url.pathname + url.search, headers = cleanHeaders(req.headers);
    if (req.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair(), client = pair[0], ws = pair[1]; ws.accept();
      const expire = () => { this.sockets.delete(id); try { ws.close(1000, 'Idle'); this.send({type:'ws-close', id}); } catch {} };
      const remaining = () => Math.max(1, Math.min(IDLE, session.created + LIFE - Date.now()));
      const entry = {ws, timer:setTimeout(expire, remaining())}; this.sockets.set(id, entry);
      const touch = () => { session.last = Date.now(); this.owner.put(key, session); clearTimeout(entry.timer); entry.timer = setTimeout(expire, remaining()); }; entry.touch = touch;
      ws.addEventListener('message', e => { try { touch(); const binary = typeof e.data !== 'string'; this.send({type:'ws-frame', id, binary, data:binary ? b64(new Uint8Array(e.data)) : e.data}); } catch { ws.close(1011, 'Relay error'); } });
      const close = () => { clearTimeout(entry.timer); if (this.sockets.delete(id)) try { this.send({type:'ws-close', id}); } catch {} };
      ws.addEventListener('close', close); ws.addEventListener('error', close);
      this.send({type:'ws-open', id, port:session.port, path, headers, protocols:req.headers.get('sec-websocket-protocol') || ''});
      const protocol = (req.headers.get('sec-websocket-protocol') || '').split(',')[0].trim();
      return new Response(null, {status:101, webSocket:client, headers: protocol ? {'sec-websocket-protocol':protocol} : {}});
    }
    let bytes; try { bytes = await readLimited(req); } catch (e) { return new Response(e.message === 'timed out' ? 'Request timed out' : 'Request too large', {status:e.message === 'timed out' ? 408 : 413}); }
    return new Promise(resolve => {
      const stream = new TransformStream(), writer = stream.writable.getWriter();
      const p = {stream, writer, resolve, noBody:req.method === 'HEAD', size:0, started:false, abort:() => { if (!this.pending.has(id)) return; clearTimeout(p.timer); this.pending.delete(id); if (!p.started) resolve(new Response('Local relay unavailable', {status:502})); else writer.abort('Relay failed').catch(() => {}); try { this.send({type:'cancel', id}); } catch {} }};
      p.timer = setTimeout(p.abort, Math.max(1, 30000 - (Date.now() - now))); this.pending.set(id, p);
      try { this.send({type:'request', id, method:req.method, path, headers, port:session.port, body:b64(bytes)}); } catch { p.abort(); }
    });
  }
}
