// App Store Connect helper (API key from config). node tools/asc.mjs <GET|POST|PATCH> <path> [json]
import fs from 'node:fs'; import os from 'node:os'; import crypto from 'node:crypto';
const c = JSON.parse(fs.readFileSync(new URL('../config/dashboard.config.json', import.meta.url))).appStoreConnect;
const key = fs.readFileSync(c.apiKeyFile.replace('~', os.homedir()), 'utf8'), b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const h = b({ alg: 'ES256', kid: c.apiKeyId, typ: 'JWT' }), now = Math.floor(Date.now() / 1000), p = b({ iss: c.issuerId, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' });
const jwt = `${h}.${p}.${crypto.sign('sha256', Buffer.from(h + '.' + p), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
const [m, path, body] = process.argv.slice(2);
const r = await fetch('https://api.appstoreconnect.apple.com' + path, { method: m, headers: { authorization: 'Bearer ' + jwt, 'content-type': 'application/json' }, body });
console.log(r.status, (await r.text()).slice(0, process.env.FULL ? 1e8 : 3000));
