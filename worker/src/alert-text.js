// The helper and worker both import these templates. Keep notification text here.
const plain = (v, fallback = '') => {
  const s = typeof v === 'string' ? v.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '').replace(/[\u0000-\u001f\u007f\u2500-\u259f]/g, ' ').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim() : '';
  return !s || /[{}<>]|(?:^|\s)(?:\/Users\/|~\/|https?:\/|\w+:\\)|\bat\s+\S+\s*\([^)]*:\d+/i.test(s) ? fallback : s;
};
export function questionText(input) {
  const lines = String(input || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '').split(/\n/).map(x => x.replace(/[\u2500-\u259f]/g, ' ').replace(/^\s*(?:[❯>●•*\-]\s*)?(?:\d+[.)]\s*)?/, '').trim()).filter(Boolean);
  const candidates = lines.flatMap(line => line.split(/(?<=[.!?])\s+/)).filter(line => line.includes('?'));
  let q = plain(candidates.pop());
  if (!q) return '';
  q = q.slice(0, q.indexOf('?') + 1).replace(/^\s*(?:\d+[.)]\s*)/, '');
  if (q.length > 140) q = q.slice(0, 136).replace(/\s+\S*$/, '') + '…?';
  return q;
}
const projectName = (project, words = {}, names = {}) => {
  const value = String(project || '').toLowerCase();
  const match = Object.entries(words).find(([word]) => word && value.includes(word.toLowerCase()));
  return match ? plain(names[match[1]], plain(match[1])) : '';
};
export function alertText(type, data = {}, words = {}, names = {}) {
  if (/(?:phone-dashboard|vibecoding-hq)/i.test(`${data.project || ''} ${data.dir || ''}`)) return null;
  const game = plain(data.game, 'Your game');
  switch (type) {
    case 'deploy': {
      if (/(?:phone-dashboard|vibecoding-hq)/i.test(JSON.stringify(data)) || /git\s+push/i.test(String(data.what || ''))) return null;
      const name = projectName(data.project || data.dir, words, names); if (!name || !/^(?:ok|success|finished|done|live)$/i.test(String(data.result || ''))) return null;
      if (!/\b(?:release|deploy|publish|upload)\b/i.test(String(data.what || ''))) return null;
      const n = String(data.what || '').match(/\bpush\s*(\d+)\b/i)?.[1];
      return { title: `${name} is live`, body: `${name}${n ? ` push ${n}` : ''} is now live for players.`, kind: 'deploy' };
    }
    case 'waiting': {
      const letter = /^[A-Z]$/i.test(data.letter || '') ? String(data.letter).toUpperCase() : '';
      const who = letter ? `Window ${letter}` : 'A window';
      const project = plain(data.project); const label = who + (project ? ` (${project})` : '');
      const q = questionText(data.question);
      return { title: `${who} needs your answer`, body: q ? `${label} is asking: ${q.charAt(0).toLowerCase() + q.slice(1)}` : `${label} is waiting for your answer.`, kind: 'waiting' };
    }
    case 'siteDown': return { title: `${game} is unavailable`, body: `Players may not be able to open ${game} right now.`, kind: 'site' };
    case 'siteUp': return { title: `${game} is back`, body: `Players can open ${game} again.`, kind: 'site' };
    case 'usage': return { title: 'Claude usage is high', body: 'Your Claude usage passed the weekly amount you set.', kind: 'usage' };
    case 'show': { const title = plain(data.title); if (!title || /^(?:test(?:\s+alert)?|relay\s+test|this site)$/i.test(title)) return null; return { title: 'A page is ready to view', body: `${title} is ready to open on your phone.`, kind: 'show' }; }
    case 'macOffline': return { title: 'Your Mac is offline', body: 'Your Mac has not checked in for 15 minutes. It may be asleep or offline.', kind: 'mac' };
    case 'sale': { const amount = '$' + ((Number(data.cents) || 0) / 100).toFixed(2), total = '$' + ((Number(data.todayCents) || 0) / 100).toFixed(2); const item = plain(data.item, 'an item'); const name = plain(data.gameName); return { title: `You made a ${amount} sale`, body: `Someone bought ${item}${name ? ` in ${name}` : ''}. You have made ${total} today.`, kind: 'sale' }; }
    case 'test': return { title: 'Test alert', body: 'Alerts reach your phone. Nothing to do.', kind: 'test' };
    default: return null;
  }
}
