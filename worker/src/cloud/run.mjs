// RUN export formats are defensive: the request shape has not been verified live.
export function parseCSV(text) {
 const rows=[]; let row=[], field='', quoted=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'&&text[i+1]==='"'){field+='"';i++}else if(c==='"')quoted=false;else field+=c}else if(c==='"'){if(field)throw Error('Invalid CSV');quoted=true}else if(c===','){row.push(field);field=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(Boolean))rows.push(row);row=[];field=''}else field+=c}
 if(quoted)throw Error('Invalid CSV');if(field||row.length){row.push(field);rows.push(row)}
 if(rows.length<2 || rows[0].some(x=>!x.trim()) || new Set(rows[0]).size!==rows[0].length)throw Error('Invalid CSV');
 const headers=rows.shift().map(x=>x.trim());return rows.map(r=>{if(r.length!==headers.length)throw Error('Invalid CSV');return Object.fromEntries(headers.map((h,i)=>[h,r[i]]))});
}
export function parseRun(text){let value;try{value=JSON.parse(text)}catch{return parseCSV(text)}if(value?.reportVersion!==2||!Array.isArray(value.rows)||typeof value.query!=='string'||typeof value.status!=='string'||value.rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Unexpected RUN response');if(!['success','completed','complete','ok'].includes(value.status.toLowerCase()))throw Error('RUN report not complete');return value.rows}
export async function fetchRunDaily(env, game){
 const endpoint='https://venus-server-production-seduu7m66a-uc.a.run.app/v1/analytics/daily_activity_30d/export';
 const bodies=[{gameId:game.runGameId,format:'json'},{gameId:game.runGameId,query:'daily_activity_30d',format:'json'},{gameId:game.runGameId,query:'daily_activity_30d'}];
 try{for(let i=0;i<bodies.length;i++){const res=await (env.fetch||fetch)(endpoint,{method:'POST',headers:{authorization:`Bearer ${game.runKey}`,'content-type':'application/json'},body:JSON.stringify(bodies[i]),signal:AbortSignal.timeout(20000)});if((res.status===400||res.status===422)&&i<bodies.length-1)continue;if(res.status===401||res.status===403)return {error:'unauthorized'};if(!res.ok)return {error:'unexpected'};return {rows:parseRun(await res.text())}}}catch(e){return {error:e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':'unexpected'}}return {error:'unexpected'};
}
