// Acts like the iPhone app (same crypto) to test the mailbox + Mac helper end to end.
// node tools/test/fake-phone.mjs pair CODE | state | upload <file.jpg> | cmd <kind> '<json args>'
// DASH_MASTER_FILE=~/.phone-dashboard/keys/device-master.txt signs as the paired phone without re-pairing.
import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const W = process.env.DASH_WORKER || JSON.parse(fs.readFileSync(new URL('../../config/dashboard.config.json', import.meta.url))).worker.url;
const F = process.env.DASH_MASTER_FILE || path.join(os.tmpdir(), 'fake-phone-master.txt');
const der = (m, l) => crypto.createHmac('sha256', m).update(l).digest();
const signed = (p, method = 'GET', body) => { const m = Buffer.from(fs.readFileSync(F, 'utf8'), 'hex'); const ts = String(Date.now());
  const sig = crypto.createHmac('sha256', der(m, 'read')).update(`${ts}\n${method}\n${new URL(p, W).pathname}`).digest('hex');
  return fetch(W + p, { method, headers: { 'x-ts': ts, 'x-sig': sig, 'content-type': 'application/json' }, body: body && JSON.stringify(body) }).then(r => r.json()); };
const [op, a, b] = process.argv.slice(2);
if (op === 'pair') {
  const code = a.toUpperCase().replace(/[^0-9A-Z]/g, '');
  const codeId = crypto.createHash('sha256').update('pair:' + code).digest('hex').slice(0, 32);
  const r = await (await fetch(W + '/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ codeId }) })).json();
  if (!r.blob) { console.log(r); process.exit(1); }
  const blob = Buffer.from(r.blob, 'base64'), key = Buffer.from(crypto.hkdfSync('sha256', Buffer.from(code), Buffer.from('phone-dashboard-pair'), Buffer.from('v1'), 32));
  const d = crypto.createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12)); d.setAuthTag(blob.subarray(-16));
  fs.writeFileSync(F, Buffer.concat([d.update(blob.subarray(12, -16)), d.final()]).toString('hex'));
  console.log(await signed('/api/hello', 'POST', { name: 'fake' }));
} else if (op === 'state') { const s = await signed('/api/state'); console.log(process.env.FULL ? JSON.stringify(s) : JSON.stringify(s).slice(0, 1500)); }
else if (op === 'upload') console.log(JSON.stringify(await signed('/api/upload', 'POST', { data: fs.readFileSync(a).toString('base64') })));
else if (op === 'cmd') {
  const m = Buffer.from(fs.readFileSync(F, 'utf8'), 'hex'), id = crypto.randomUUID();
  const cmd = JSON.stringify({ args: JSON.parse(b || '{}'), id, kind: a, ts: Date.now() });
  const sig = process.env.BADSIG ? 'x'.repeat(64) : crypto.createHmac('sha256', der(m, 'cmd')).update(cmd).digest('hex');
  console.log(await signed('/api/cmd', 'POST', { cmd, sig }));
  for (let i = 0; i < 30; i++) { await new Promise(r => setTimeout(r, 2000)); const r = await signed('/api/results?ids=' + id); const x = r.results[0]; if (x?.done) { console.log(x.code, x.out.slice(0, 1500)); break; } }
} else if (op === 'raw') { console.log(JSON.stringify(await signed(b && b.startsWith('/') ? b : a, a === 'POST' ? 'POST' : 'GET', process.argv[5] ? JSON.parse(process.argv[5]) : (a === 'POST' ? {} : undefined)))); }
else if (op === 'replay') { console.log(await signed('/api/cmd', 'POST', JSON.parse(fs.readFileSync(a, 'utf8')))); }
