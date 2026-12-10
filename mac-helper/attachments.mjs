import fs from 'node:fs';
import path from 'node:path';

// Dependencies are injected so pickup and delivery can be tested without iTerm or a live mailbox.
export async function pickupPictures(ids, { wk, directory, log }) {
  if (!Array.isArray(ids) || !ids.length) return [];
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const files = [];
  for (const id of ids.slice(0, 6)) {
    try {
      if (!/^[a-f0-9-]{16,64}$/.test(String(id))) throw Error('invalid id');
      const r = await wk('/api/mac/upload', { id });
      if (!r.data) throw Error('missing or expired');
      const bytes = Buffer.from(r.data, 'base64');
      const ext = bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? '.png' : bytes[0] === 0xff && bytes[1] === 0xd8 ? '.jpg' : null;
      if (!ext) throw Error('invalid image');
      const file = path.join(directory, new Date().toISOString().slice(0, 10) + '-' + id + ext);
      fs.writeFileSync(file, bytes, { mode: 0o600 }); fs.chmodSync(file, 0o600);
      files.push(file); log('picture pickup ok', 'bytes=' + bytes.length);
    } catch (e) { log('picture pickup failed', 'bytes=0'); throw Error('Mac did not pick the picture up' + (e.message === 'missing or expired' ? ' (missing or expired)' : '')); }
  }
  return files;
}
export async function deliverPictures(ids, files, send, { wk, log }) {
  try { await send(); log('picture typing ok', 'count=' + files.length, 'bytes=' + files.reduce((n, f) => n + fs.statSync(f).size, 0)); }
  catch (e) { log('picture typing failed', 'count=' + files.length, 'bytes=' + files.reduce((n, f) => n + fs.statSync(f).size, 0)); throw Error('Could not type the path into the window'); }
  for (const id of ids || []) wk('/api/mac/upload/done', { id }).catch(e => log('picture cleanup failed'));
}
