import http from 'node:http';
import crypto from 'node:crypto';
import WebSocket from 'ws';

const LIMIT = 20 * 1024 * 1024, IDLE = 20 * 60_000;
const random = () => crypto.randomBytes(32).toString('hex');
const stop = job => typeof job.terminate === 'function' ? job.terminate() : job.destroy();
// Only URLs for the site the owner opened are translated; other local ports stay inaccessible.
function browserShim(port) {
  return `<script>(()=>{const port=${port};function relay(value){try{const u=new URL(String(value),location.href);if((u.hostname==='localhost'||u.hostname==='127.0.0.1')&&Number(u.port|| (u.protocol==='https:'||u.protocol==='wss:'?443:80))===port&&['http:','https:','ws:','wss:'].includes(u.protocol)){u.protocol=u.protocol.startsWith('ws')?(location.protocol==='https:'?'wss:':'ws:'):location.protocol;u.hostname=location.hostname;u.port=location.port;return u.href}}catch{}return value}const f=window.fetch;window.fetch=function(input,init){if(input instanceof Request){const url=relay(input.url);if(url!==input.url)input=new Request(url,input)}else input=relay(input);return f.call(this,input,init)};const o=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(method,url,...rest){return o.call(this,method,relay(url),...rest)};const W=window.WebSocket;window.WebSocket=new Proxy(W,{construct(target,args){args[0]=relay(args[0]);return Reflect.construct(target,args,target)}})})();</script>`;
}
export class Relay {
  constructor(worker, token) { this.worker = worker; this.token = token; this.socket = null; this.connecting = null; this.until = 0; this.backoff = 1000; this.jobs = new Map(); this.registrations = new Map(); }
  send(msg) { if (this.socket?.readyState !== WebSocket.OPEN) throw Error('Local relay disconnected'); this.socket.send(JSON.stringify(msg)); }
  async connect() {
    if (this.socket?.readyState === WebSocket.OPEN) return;
    if (this.connecting) return this.connecting;
    this.connecting = new Promise((resolve, reject) => {
      const url = new URL('/api/mac/relay', this.worker); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(url, {headers:{authorization:'Bearer ' + this.token()}, handshakeTimeout:10000, maxPayload:36 * 1024 * 1024});
      this.socket = ws; let opened = false;
      ws.on('open', () => { opened = true; this.backoff = 1000; resolve(); });
      ws.on('message', data => { try { this.message(JSON.parse(data.toString())); } catch (e) { console.error('local relay message:', e.message); } });
      ws.on('error', e => { if (!opened) reject(e); });
      ws.on('close', () => {
        if (this.socket !== ws) return; this.socket = null;
        if (!opened) reject(Error('Local relay connection failed'));
        for (const job of this.jobs.values()) stop(job); this.jobs.clear();
        for (const pending of this.registrations.values()) pending.reject(Error('Local relay disconnected')); this.registrations.clear();
        if (Date.now() < this.until) { const delay = this.backoff; this.backoff = Math.min(30000, this.backoff * 2); setTimeout(() => this.connect().catch(() => {}), delay).unref(); }
      });
    }).finally(() => { this.connecting = null; });
    return this.connecting;
  }
  async open(port, base) {
    this.until = Date.now() + IDLE; await this.connect();
    const token = random(), id = crypto.randomUUID();
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.registrations.delete(id); reject(Error('Local relay registration timed out')); }, 10000);
      this.registrations.set(id, {resolve:() => {clearTimeout(timer); resolve();}, reject:e => {clearTimeout(timer); reject(e);}});
      try { this.send({type:'register', id, token, port}); } catch(e) { clearTimeout(timer); this.registrations.delete(id); reject(e); }
    });
    this.scheduleIdle(); return `${base.replace(/\/$/, '')}/__hq/enter?t=${token}`;
  }
  scheduleIdle() { clearTimeout(this.idleTimer); this.idleTimer = setTimeout(() => { if (Date.now() >= this.until) this.socket?.close(1000, 'Idle'); else this.scheduleIdle(); }, Math.max(1, this.until - Date.now())); this.idleTimer.unref(); }
  message(m) {
    if (m.type === 'registered') { const p = this.registrations.get(m.id); if (p) { this.registrations.delete(m.id); p.resolve(); } return; }
    if (m.type === 'request' || m.type === 'ws-open' || m.type === 'ws-frame') { this.until = Date.now() + IDLE; this.scheduleIdle(); }
    if (m.type === 'request') return this.request(m);
    if (m.type === 'ws-open') return this.openSocket(m);
    const job = this.jobs.get(m.id); if (!job) return;
    if (m.type === 'cancel' || m.type === 'ws-close') { this.jobs.delete(m.id); stop(job); }
    else if (m.type === 'ws-frame') { const data = m.binary ? Buffer.from(m.data, 'base64') : m.data; if (job.readyState === WebSocket.OPEN) job.send(data, {binary:!!m.binary}); else if (job.readyState === WebSocket.CONNECTING && job.pendingFrames?.length < 100) job.pendingFrames.push([data, !!m.binary]); }
  }
  headers(m) {
    const h = {...m.headers, host:`127.0.0.1:${m.port}`};
    h['accept-encoding'] = 'identity';
    if (h.origin) h.origin = `http://127.0.0.1:${m.port}`;
    if (h.referer) { try { const u = new URL(h.referer); h.referer = `http://127.0.0.1:${m.port}${u.pathname}${u.search}`; } catch { delete h.referer; } }
    delete h['sec-websocket-key']; delete h['sec-websocket-version']; delete h['sec-websocket-extensions']; delete h['sec-websocket-protocol'];
    return h;
  }
  request(m) {
    const body = Buffer.from(m.body || '', 'base64'); if (body.length > LIMIT) return;
    const req = http.request({hostname:'127.0.0.1', port:m.port, path:m.path, method:m.method, headers:this.headers(m)}, res => {
      if (res.headers.location) {
        try { const u = new URL(res.headers.location, `http://127.0.0.1:${m.port}${m.path}`); if (['localhost','127.0.0.1'].includes(u.hostname) && Number(u.port || 80) === m.port) res.headers.location = u.pathname + u.search + u.hash; } catch {}
      }
      if (m.method !== 'HEAD' && /\btext\/html\b/i.test(res.headers['content-type'] || '') && !res.headers['content-encoding'] && !res.headers['content-security-policy'] && res.statusCode === 200) {
        const chunks = []; let size = 0;
        res.on('data', chunk => { size += chunk.length; if (size > LIMIT) { req.destroy(); res.destroy(); try { this.send({type:'error', id:m.id}); } catch {} } else chunks.push(chunk); });
        res.on('end', () => {
          const html = Buffer.concat(chunks).toString('utf8'); const shim = browserShim(m.port);
          const output = Buffer.from(/<head(?:\s[^>]*)?>/i.test(html) ? html.replace(/<head(?:\s[^>]*)?>/i, '$&' + shim) : /^\s*<!doctype[^>]*>/i.test(html) ? html.replace(/^(\s*<!doctype[^>]*>)/i, '$1' + shim) : shim + html);
          delete res.headers['content-length']; delete res.headers.etag; delete res.headers['last-modified'];
          res.headers['cache-control'] = 'no-store';
          try { this.send({type:'response', id:m.id, status:res.statusCode, headers:res.headers}); this.send({type:'chunk', id:m.id, data:output.toString('base64')}); this.send({type:'end', id:m.id}); } catch {} this.jobs.delete(m.id);
        });
        res.on('error', () => { this.jobs.delete(m.id); try { this.send({type:'error', id:m.id}); } catch {} });
        return;
      }
      this.send({type:'response', id:m.id, status:res.statusCode, headers:res.headers}); let size = 0;
      res.on('data', chunk => { size += chunk.length; if (size > LIMIT) { req.destroy(); res.destroy(); try {this.send({type:'error', id:m.id});} catch {} return; } try {this.send({type:'chunk', id:m.id, data:chunk.toString('base64')});} catch {req.destroy();} });
      res.on('end', () => { this.jobs.delete(m.id); try {this.send({type:'end', id:m.id});} catch {} });
      res.on('error', () => {this.jobs.delete(m.id); try {this.send({type:'error', id:m.id});} catch {}});
    });
    this.jobs.set(m.id, req); req.setTimeout(30000, () => req.destroy());
    req.on('error', () => {this.jobs.delete(m.id); try {this.send({type:'error', id:m.id});} catch {}}); req.end(body);
  }
  openSocket(m) {
    const protocols = (m.protocols || '').split(',').map(s => s.trim()).filter(Boolean);
    let ws; try { ws = new WebSocket(`ws://127.0.0.1:${m.port}${m.path}`, protocols, {headers:this.headers(m), handshakeTimeout:10000, maxPayload:LIMIT}); } catch { try {this.send({type:'ws-close', id:m.id});} catch {} return; }
    this.jobs.set(m.id, ws); ws.pendingFrames = [];
    ws.on('open', () => { for (const [data, binary] of ws.pendingFrames) ws.send(data, {binary}); ws.pendingFrames = []; });
    ws.on('message', (data, binary) => { this.until = Date.now() + IDLE; this.scheduleIdle(); try {this.send({type:'ws-frame', id:m.id, binary, data:binary ? data.toString('base64') : data.toString()});} catch {ws.terminate();} });
    ws.on('error', () => {}); ws.on('close', () => {this.jobs.delete(m.id); try {this.send({type:'ws-close', id:m.id});} catch {}});
  }
}
