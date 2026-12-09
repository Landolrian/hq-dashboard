import { Relay } from './relay.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';

const ROOT = path.join(os.homedir(), '.phone-dashboard');
const exec = (cmd, args) => new Promise(resolve => execFile(cmd, args, { timeout: 5000, maxBuffer: 2e6 }, (err, stdout) => resolve(err ? '' : stdout)));
const random = () => crypto.randomBytes(32).toString('base64url');
const titles = new Map(), tickets = new Map(), sessions = new Map();
let relay, relayConfig = {};
export function configureLocalRelay(config) { relayConfig = config; }
let sites = [], refreshed = 0, scanning, server, tunnel, tunnelStart, tunnelUrl, lastRequest = 0;
export async function localSites(force = false) {
  if (!force && Date.now() - refreshed < 30000) return sites;
  if (scanning) return scanning;
  scanning = (async () => {
    const output = await exec('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn']);
    let pid = 0, proc = ''; const found = new Map();
    for (const line of output.split('\n')) {
      if (line[0] === 'p') pid = Number(line.slice(1));
      else if (line[0] === 'c') proc = line.slice(1);
      else if (line[0] === 'n') {
        const m = line.slice(1).match(/^(?:127\.0\.0\.1|localhost|\[?::1\]?|\*):(\d+)$/); if (!m) continue;
        const port = Number(m[1]); if (port < 1024 || port > 65535 || port === 5899 || /^(ControlCenter|rapportd|sharingd|identityservicesd|AirPlayXPCHelper)$/i.test(proc)) continue;
        if (!found.has(port)) found.set(port, { port, pid, proc, project: '' });
      }
    }
    await Promise.all([...found.values()].map(async s => {
      const cwd = await exec('lsof', ['-a', '-p', String(s.pid), '-d', 'cwd', '-Fn']);
      const dir = cwd.split('\n').find(l => l.startsWith('n'))?.slice(1); s.project = dir ? path.basename(dir) : '';
      const key = `${s.port}:${s.pid}`;
      if (!titles.has(key)) {
        let title = '';
        try { const r = await fetch(`http://127.0.0.1:${s.port}/`, { signal: AbortSignal.timeout(800) }); const reader = r.body?.getReader(); let body = ''; if (reader) { while (body.length < 100000) { const part = await reader.read(); if (part.done) break; body += Buffer.from(part.value).toString('utf8'); if (/<\/title>/i.test(body)) break; } await reader.cancel(); } title = (body.slice(0, 100000).match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim().slice(0, 200); } catch {}
        titles.set(key, title);
      }
      if (titles.get(key)) s.title = titles.get(key);
    }));
    sites = [...found.values()].sort ( (a,b) => a.port-b.port ); refreshed = Date.now();
    const active = new Set(sites.map(s => `${s.port}:${s.pid}`)); for (const key of titles.keys()) if (!active.has(key)) titles.delete(key);
    return sites;
  })().finally(() => { scanning = null; });
  return scanning;
}
function authenticate(req) {
  const token = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('hqs='))?.slice(4);
  const s = sessions.get(token); const now = Date.now();
  if (!s || now - s.created > 12 * 3600000 || now - s.last > 20 * 60000) { if (token) sessions.delete(token); return null; }
  s.last = now; lastRequest = now; return s;
}
function headers(req, port) {
  const h = { ...req.headers, host: `127.0.0.1:${port}` };
  if (h.origin) h.origin = `http://127.0.0.1:${port}`;
  if (h.cookie) { h.cookie = h.cookie.split(';').filter(x => !/^\s*hqs=/.test(x)).join(';').trim(); if (!h.cookie) delete h.cookie; }
  return h;
}
function reject(res) { res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end('Open this from the Vibecoding HQ app'); }
function startProxy() {
  if (server) return server;
  server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.searchParams.has('__hq')) {
      const token = url.searchParams.get('__hq'); const t = tickets.get(token); tickets.delete(token);
      if (!t || Date.now() > t.expires) return reject(res);
      const session = random(), now = Date.now(); sessions.set(session, { port: t.port, created: now, last: now }); lastRequest = now;
      url.searchParams.delete('__hq'); res.writeHead(302, { location: url.pathname + url.search, 'set-cookie': `hqs=${session}; Path=/; Secure; HttpOnly; SameSite=None; Partitioned`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); return res.end();
    }
    const s = authenticate(req); if (!s) return reject(res);
    const upstream = http.request({ hostname: '127.0.0.1', port: s.port, method: req.method, path: req.url, headers: headers(req, s.port) }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('Local site unavailable'); }); req.pipe(upstream);
  });
  server.on('upgrade', (req, socket, head) => {
    const s = authenticate(req); if (!s) return socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    const upstream = net.connect(s.port, '127.0.0.1', () => {
      const h = headers(req, s.port); upstream.write(`${req.method} ${req.url} HTTP/${req.httpVersion}\r\n` + Object.entries(h).map(([k,v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n'); if (head.length) upstream.write(head); socket.pipe(upstream).pipe(socket);
    });
    upstream.on('error', () => socket.destroy()); socket.on('error', () => upstream.destroy());
  });
  server.on('error', e => console.error('local proxy:', e.message)); server.listen(5899, '127.0.0.1'); return server;
}
async function startTunnel() {
  if (tunnelUrl && tunnel) return tunnelUrl;
  if (tunnelStart) return tunnelStart;
  // Named-tunnel hook: when cert.pem and CFG.localTunnel.hostname are configured, add the named tunnel invocation here.
  tunnelStart = new Promise((resolve, reject) => {
    const p = spawn('/opt/homebrew/bin/cloudflared', ['tunnel', '--url', 'http://127.0.0.1:5899', '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'] }); tunnel = p;
    let output = '', settled = false;
    const timeout = setTimeout(() => { if (!settled) { settled = true; p.kill(); reject(new Error('quick tunnel timed out')); } }, 30000);
    const data = chunk => { output = (output + chunk).slice(-10000); const match = output.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i); if (match && !settled) { settled = true; clearTimeout(timeout); tunnelUrl = match[0]; lastRequest = Date.now(); resolve(tunnelUrl); } };
    p.stdout.on('data', data); p.stderr.on('data', data);
    p.on('error', e => { if (!settled) { settled = true; clearTimeout(timeout); reject(e); } });
    p.on('close', () => { if (tunnel === p) { tunnel = null; tunnelUrl = null; } if (!settled) { settled = true; clearTimeout(timeout); reject(new Error('quick tunnel exited')); } });
  }).finally(() => { tunnelStart = null; });
  return tunnelStart;
}
export async function openLocal(port) {
  port = Number(port); if (!Number.isInteger(port) || !(await localSites(true)).some(s => s.port === port)) throw new Error('port is not a local site');
  const site = sites.find(s => s.port === port);
  if (relayConfig.mode === 'quick') {
    startProxy(); const base = await startTunnel(); const token = random(); tickets.set(token, { port, expires: Date.now() + 120000 });
    return { url: `${base}/?__hq=${token}`, port, title: site.title || '' };
  }
  if (!relay) relay = new Relay(relayConfig.worker, relayConfig.token);
  const url = await relay.open(port, relayConfig.url || 'https://phone-dashboard-local.YOUR-SUBDOMAIN.workers.dev');
  return { url, port, title: site.title || '' };
}
export function startLocalSites(onShow) {
  const dir = path.join(ROOT, 'show'); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.chmodSync(dir, 0o700);
  const tick = async () => {
    await localSites();
    for (const file of fs.readdirSync(dir).filter(x => /^[a-f0-9-]+\.json$/.test(x))) {
      const f = path.join(dir, file); let request; try { request = JSON.parse(fs.readFileSync(f, 'utf8')); fs.unlinkSync(f); } catch { continue; }
      const port = Number(request.port); if (!Number.isInteger(port) || !(await localSites(true)).some(s => s.port === port)) continue;
      const title = String(request.title || '').trim().slice(0, 100); if (!title || /^(?:test(?:\s+alert)?|relay\s+test|this site)$/i.test(title)) continue;
      await onShow(title, port, sites.find(s => s.port === port)?.project || '');
    }
    const now = Date.now(); for (const [k,v] of tickets) if (v.expires < now) tickets.delete(k); for (const [k,v] of sessions) if (now-v.created > 12*3600000 || now-v.last > 20*60000) sessions.delete(k);
    if (tunnel && now - lastRequest > 20 * 60000) { tunnel.kill(); tunnel = null; tunnelUrl = null; }
  };
  let ticking = false; const safeTick = async () => { if (ticking) return; ticking = true; try { await tick(); } catch (e) { console.error('local sites:', e.message); } finally { ticking = false; } };
  safeTick(); setInterval(safeTick, 5000);
  process.on('exit', () => { if (tunnel) tunnel.kill(); });
}
