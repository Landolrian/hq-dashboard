// Payload-free Web Push: the service worker displays a generic alert, keeping data off the push service.
const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export async function publicKey(box) {
 let keys = box.get('cloud:vapid');
 if (!keys) {
  const pair = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign','verify']);
  keys = {privateKey:await crypto.subtle.exportKey('jwk', pair.privateKey), publicKey:b64(await crypto.subtle.exportKey('raw', pair.publicKey))};
  box.put('cloud:vapid', keys);
 }
 return keys.publicKey;
}
export function validSubscription(s) {
 try { const u = new URL(s.endpoint); return u.protocol === 'https:' && (u.hostname === 'web.push.apple.com' || u.hostname.endsWith('.push.apple.com') || u.hostname === 'fcm.googleapis.com' || u.hostname.endsWith('.push.services.mozilla.com')) && typeof s.keys?.p256dh === 'string' && typeof s.keys?.auth === 'string'; } catch { return false; }
}
export async function notifySubscribers(box) {
 const keys = box.get('cloud:vapid'); if (!keys) return;
 const privateKey = await crypto.subtle.importKey('jwk', keys.privateKey, {name:'ECDSA', namedCurve:'P-256'}, false, ['sign']);
 const subs = box.get('cloud:pushSubscriptions') || [], retained = [];
 for (const sub of subs) {
  try {
   if (!validSubscription(sub)) continue;
   const origin = new URL(sub.endpoint).origin, header = b64(enc.encode(JSON.stringify({typ:'JWT',alg:'ES256'}))), payload = b64(enc.encode(JSON.stringify({aud:origin,exp:Math.floor(Date.now()/1000)+43200,sub:'https://example.com'}))), input = header+'.'+payload;
   const signature = b64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'}, privateKey, enc.encode(input)));
   const res = await fetch(sub.endpoint,{method:'POST',headers:{authorization:`vapid t=${input}.${signature}, k=${keys.publicKey}`,ttl:'300'},signal:AbortSignal.timeout(8000)});
   if (res.status !== 404 && res.status !== 410) retained.push(sub);
  } catch { retained.push(sub); }
 }
 box.put('cloud:pushSubscriptions',retained);
}
