#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {collectHealth,collectSites,collectUsage} from './collectors.mjs';
import {verifyCommand} from './protocol.mjs';
import {Sessions,loadPty} from './sessions.mjs';

export async function runHelper({home=os.homedir(),fetcher=fetch,platform=process.platform,pty,interval=5000}={}){
 const root=path.join(home,'.hq'),config=JSON.parse(fs.readFileSync(path.join(root,'helper.json'),'utf8').replace(/^\uFEFF/,''));
 const url=new URL(config.worker);if(url.protocol!=='https:'&&url.hostname!=='localhost')throw Error('Worker must use HTTPS');
 if(!/^[a-f0-9]{64}$/i.test(config.token||'')||!/^[a-f0-9]{64}$/i.test(config.commandKey||''))throw Error('Invalid helper credentials');
 const sessions=new Sessions(pty===undefined?await loadPty():pty,home,platform),seenPath=path.join(root,'seen-commands.json');let seen={};try{seen=JSON.parse(fs.readFileSync(seenPath,'utf8'))}catch{}
 const post=async(endpoint,body)=>{const r=await fetcher(new URL('/api/helper/'+endpoint,url),{method:'POST',headers:{authorization:'Bearer '+config.token,'content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('Worker '+endpoint+': '+r.status);return r.json()};
 let ticks=0;for(;;){try{if(ticks++%6===0){const [mac,localSites]=await Promise.all([collectHealth(platform),collectSites(platform)]);await post('state',{platform,mac,localSites,windows:sessions.list(),...collectUsage(home),terminalAvailable:!!sessions.pty})}else await post('state',{platform,mac:await collectHealth(platform),localSites:await collectSites(platform),windows:sessions.list(),...collectUsage(home),terminalAvailable:!!sessions.pty});const {cmds=[]}=await post('pull',{});for(const row of cmds){const check=verifyCommand(row,config.commandKey,seen,fs.existsSync(path.join(root,'REMOTE_OFF')));let out,code=0;if(check.error){out='Refused: '+check.error;code=1}else{seen[check.command.id]=Date.now();for(const id of Object.keys(seen))if(Date.now()-seen[id]>2*864e5)delete seen[id];fs.writeFileSync(seenPath,JSON.stringify(seen),{mode:0o600});try{out=sessions.execute(check.command)}catch(e){out=e.message;code=1}}await post('result',{id:row.id,out,code,done:true})}}catch(e){console.error(new Date().toISOString(),e.message)}await new Promise(r=>setTimeout(r,interval))}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))runHelper().catch(e=>{console.error(e.message);process.exitCode=1});
