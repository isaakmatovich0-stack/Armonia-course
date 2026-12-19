import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
for (const file of ['public/index.html','public/course/index.html','public/course/dashboard.html','public/store/index.html']) {
  const dom = new JSDOM(await readFile(file, 'utf8'));
  const links = [...dom.window.document.querySelectorAll('a[href]')].map(a => a.getAttribute('href'));
  assert(links.includes('/transcriptions'), `${file} must link to suite`);
  const own = file === 'public/index.html' ? '/' : file.startsWith('public/course/') ? '/course/' : '/store/';
  for (const target of ['/', '/course/', '/store/']) if (target !== own) assert(links.includes(target), `${file} is missing ${target}`);
  dom.window.close();
}
const vercel = JSON.parse(await readFile('vercel.json', 'utf8'));
assert(vercel.rewrites.some(r => r.source === '/transcriptions' && r.destination === '/transcription/index.html'));
for (const source of ['/transcription', '/transcription/']) assert(vercel.redirects.some(r => r.source === source && r.destination === '/transcriptions' && r.permanent));
assert((await readFile('store/build-store.mjs','utf8')).includes('href="/transcriptions"'));
assert(!(await readFile('public/admin/transcription-admin.js','utf8')).includes('temporarily hidden'));
console.log('Suite navigation and release routing passed.');
