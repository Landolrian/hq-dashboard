#!/usr/bin/env node
// DASH_WORKER=http://127.0.0.1:8787 DASH_TEST_MAC_TOKEN=... nice -n 19 node tools/test/attach-e2e.mjs
// Run against an isolated local wrangler dev with MAC_TOKEN set; never use a real mailbox.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pickupPictures, deliverPictures } from '../../mac-helper/attachments.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'attach-test-'));
const master = crypto.randomBytes(32), token = process.env.DASH_TEST_MAC_TOKEN || 'local-attach-test-token';
const base = process.env.DASH_WORKER || 'http://127.0.0.1:8787';
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) throw Error('Only an isolated local worker is allowed');
const der = label => crypto.createHmac('sha256', master).update(label).digest();
async function mac(p, body) { const r = await fetch(base+p, {method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)}); assert.equal(r.status,200,await r.clone().text()); return r.json(); }
async function phone(p, body) { const ts=String(Date.now()), sig=crypto.createHmac('sha256',der('read')).update(`${ts}\nPOST\n${p}`).digest('hex'); return fetch(base+p,{method:'POST',headers:{'x-ts':ts,'x-sig':sig,'content-type':'application/json'},body:JSON.stringify(body)}); }
try {
  const jpg=path.join(dir,'photo.jpg'), png=path.join(dir,'screenshot.png');
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','nullsrc=s=4000x3000,geq=random(1)*255:128+random(2)*70:128+random(3)*70','-frames:v','1','-q:v','16','-threads','1','-y',jpg]);
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','testsrc2=s=1170x2532','-frames:v','1','-threads','1','-y',png]);
  const images=[jpg,png].map(f=>fs.readFileSync(f));
  for (let i=0;i<images.length;i++) console.log(`${path.basename([jpg,png][i])} bytes=${images[i].length} requestBytes=${Buffer.byteLength(JSON.stringify({data:images[i].toString('base64')}))}`);
  const logs=[], stored=new Map(), ids=images.map(()=>crypto.randomUUID()); ids.forEach((id,i)=>stored.set(id,images[i].toString('base64')));
  const fake=async(p,b)=>p.endsWith('/done') ? (stored.delete(b.id),{ok:true}) : {data:stored.get(b.id)};
  const deps={wk:fake,directory:path.join(dir,'uploads'),log:(...a)=>logs.push(a.join(' '))};
  const files=await pickupPictures(ids,deps); assert.deepEqual(files.map(f=>fs.readFileSync(f)),images); assert.match(files[0],/\.jpg$/); assert.match(files[1],/\.png$/);
  await assert.rejects(deliverPictures(ids,files,async()=>{throw Error('simulated');},deps),/Could not type/); assert.equal(stored.size,2);
  await assert.rejects(pickupPictures([crypto.randomUUID()],deps),/Mac did not pick/);
  await deliverPictures(ids,files,async()=>{},deps); assert.equal(stored.size,0);
  assert(logs.some(x=>x.includes('pickup failed')) && logs.some(x=>x.includes('typing failed')) && logs.some(x=>x.includes('typing ok')));
  console.log('PASS: helper pickup, image types, failure retention and cleanup');
  if (process.argv.includes('--helper-only')) process.exitCode=0;
  else {
    const code='TESTATTACH', codeId=crypto.createHash('sha256').update('pair:'+code).digest('hex').slice(0,32);
    await mac('/api/mac/pairing',{codeId,blob:'test',readKey:der('read').toString('hex')});
    let r=await fetch(base+'/api/pair',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({codeId})}); assert.equal(r.status,200);
    r=await phone('/api/hello',{name:'attachment test'}); assert.equal(r.status,200,await r.clone().text());
    for (const bytes of images) {
      const data=bytes.toString('base64'), start=Date.now(); r=await phone('/api/upload',{data}); const result=await r.json(); assert.equal(r.status,200,JSON.stringify(result));
      assert.deepEqual(Buffer.from((await mac('/api/mac/upload',{id:result.id})).data,'base64'),bytes);
      await mac('/api/mac/upload/done',{id:result.id}); console.log(`PASS: signed upload and reconstruction, ${bytes.length} bytes, ${Date.now()-start} ms`);
    }
  }
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
