import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { JSDOM, VirtualConsole } from 'jsdom';
import jwt from 'jsonwebtoken';
import { validateTranscriptionConfig } from '../lib/transcription-config.js';
import { supabase } from '../lib/supabase.js';
import adminHandler from '../api/admin/[...slug].js';
import publicHandler from '../api/[...slug].js';

const catalog = JSON.parse(await fs.readFile('public/transcription/catalog.json', 'utf8'));
assert.equal(validateTranscriptionConfig(catalog), null);
assert.equal(validateTranscriptionConfig({...catalog,media:{...catalog.media,heroRecordImage:'https://example.test/art.png'}}),null);
assert.match(validateTranscriptionConfig({...catalog,media:{...catalog.media,heroRecordImage:'javascript:alert(1)'}}),/HTTPS/);
assert.match(validateTranscriptionConfig({...catalog,media:{...catalog.media,heroRecordImage:{}}}),/heroRecordImage/);
assert.equal(validateTranscriptionConfig({...catalog,pieces:catalog.pieces.map((p,i)=>i ? p : {...p,comingSoon:true})}),null);
assert.match(validateTranscriptionConfig({...catalog,pieces:catalog.pieces.map((p,i)=>i ? p : {...p,comingSoon:'true'})}),/coming soon/);
assert.equal(validateTranscriptionConfig({...catalog,media:{...catalog.media,quotePanel1:'/images/example.jpg',quotePhotoCreditText:'PHOTO: ARTIST',quotePhotoCreditUrl:'https://example.test/photo'}}), null);
assert.match(validateTranscriptionConfig({...catalog,media:{...catalog.media,quotePanel2:'javascript:alert(1)'}}), /HTTPS/);
assert.equal(validateTranscriptionConfig({...catalog,pieces:catalog.pieces.map((p,i)=>i ? p : {...p,packageItems:'Full Score\nViolines'})}),null);
assert.match(validateTranscriptionConfig({...catalog,pieces:catalog.pieces.map((p,i)=>i ? p : {...p,packageItems:{bad:true}})}),/packageItems/);
assert.match(validateTranscriptionConfig({...catalog,media:{...catalog.media,quotePhotoCreditUrl:'/relative'}}), /HTTPS/);
assert.match(validateTranscriptionConfig({...catalog, pieces:[{id:'a', title:'X', sample:false, cover:'javascript:alert(1)'}]}), /HTTPS/);
assert.match(validateTranscriptionConfig({...catalog, pieces:[{id:'a', title:'X', sample:false, youtubeUrl:'https://youtube.com.evil.example/watch?v=abcdefghijk'}]}), /YouTube/);
const detailed = structuredClone(catalog); detailed.pieces[0].year='2024'; detailed.pieces[0].arrangement='Arranger'; detailed.pieces[0].youtubeUrl='https://youtu.be/abcdefghijk';
assert.equal(validateTranscriptionConfig(detailed),null);
detailed.pieces[0].year = {}; assert.match(validateTranscriptionConfig(detailed), /year/);
detailed.pieces[0].year='2024'; detailed.pieces[0].arrangement='x'.repeat(2049); assert.match(validateTranscriptionConfig(detailed), /arrangement/);
assert.match(validateTranscriptionConfig({...catalog, pieces:[{id:'a', title:'X', sample:false}, {id:'a', title:'X', sample:false}]}), /unique/);

process.env.SESSION_SECRET = 'test-secret';
let stored = null;
const originalFrom = supabase.from.bind(supabase);
supabase.from = table => {
  assert.equal(table, 'site_content');
  let operation, value, matchRevision;
  const builder = {
    select() { return this; },
    eq(key, val) { if (key === 'updated_at') matchRevision = val; return this; },
    insert(row) { operation='insert'; value=row; return this; },
    update(row) { operation='update'; value=row; return this; },
    async maybeSingle() {
      if (operation === 'insert') { if (stored) return {data:null,error:{code:'23505'}}; stored = {...value}; return {data:{updated_at:stored.updated_at},error:null}; }
      if (operation === 'update') { if (!stored || stored.updated_at !== matchRevision) return {data:null,error:null}; stored={...stored,...value}; return {data:{updated_at:stored.updated_at},error:null}; }
      return {data:stored, error:null};
    }
  }; return builder;
};
const token = jwt.sign({admin:true}, process.env.SESSION_SECRET);
async function request(method, body, auth = true) {
  const res = {setHeader(){},status(code){this.code=code;return this},json(data){this.data=data;return this}};
  await adminHandler({url:'/api/admin/transcription-content',method,headers:auth ? {authorization:`Bearer ${token}`} : {},body},res); return res;
}
try {
  assert.equal((await request('GET', null, false)).code, 401);
  assert.equal((await request('GET')).data.config, null);
  assert.equal((await request('PUT', {config:catalog,revision:null}, false)).code, 401);
  const first = await request('PUT', {config:catalog,revision:null}); assert.equal(first.code, 200);
  const revision = first.data.revision;
  const edited = structuredClone(catalog); edited.pieces[0].title = 'Updated';
  const second = await request('PUT', {config:edited,revision}); assert.equal(second.code, 200); assert.notEqual(second.data.revision, revision);
  assert.equal((await request('PUT', {config:catalog,revision})).code, 409);
  assert.equal((await request('PUT', {config:catalog,revision:null})).code, 409);
  assert.equal((await request('GET')).data.config.pieces[0].title, 'Updated');
  process.env.VERCEL = '1';
  const publicRes = {setHeader(){},status(code){this.code=code;return this},json(data){this.data=data;return this}};
  await publicHandler({url:'/api/transcription-content',method:'GET',headers:{}},publicRes);
  assert.equal(publicRes.code,200); assert.equal(publicRes.data.config.pieces[0].title,'Updated');
  const wrongMethod = {setHeader(){},status(code){this.code=code;return this},json(data){this.data=data;return this}};
  await publicHandler({url:'/api/transcription-content',method:'PUT',headers:{}},wrongMethod); assert.equal(wrongMethod.code,405);
  delete process.env.VERCEL;
} finally { supabase.from = originalFrom; }

const html = await fs.readFile('public/admin/index.html','utf8');
const script = await fs.readFile('public/admin/transcription-admin.js','utf8');
const errors = []; const console = new VirtualConsole(); console.on('jsdomError', e => errors.push(e));
const dom = new JSDOM(html,{url:'https://example.test/admin/',runScripts:'outside-only',virtualConsole:console});
const w=dom.window; w.confirm=()=>true; w.fetch=async()=>({ok:true,json:async()=>structuredClone(catalog)}); w.eval(script);
let saved;
const api=async (url, options) => { if (url.endsWith('transcription-content') && !options) return {config:null,revision:null}; if (options?.method==='PUT') { saved=JSON.parse(options.body); return {ok:true,revision:'v2'}; } throw new Error('Unexpected call'); };
w.transcriptionAdmin.open(api); await new Promise(resolve=>setTimeout(resolve,10));
const root=w.document.querySelector('#transcriptionAdmin');
assert.match(root.textContent,/Transcription products \(5\)/);
assert.match(root.textContent,/Hero record: featured arrangement/);
const featureSelect=root.querySelector('[data-featured]'); featureSelect.value='cascabel-ii'; featureSelect.dispatchEvent(new w.Event('input',{bubbles:true}));
const recordImage=root.querySelector('[data-group=media][data-key=heroRecordImage]'); recordImage.value='https://example.test/record.png';recordImage.dispatchEvent(new w.Event('input',{bubbles:true}));
assert(root.querySelector('[data-upload-key=heroRecordImage]'),'hero record image upload is available');
assert.match(root.textContent,/Mariachi Sol de México quote photos/);
assert.equal(root.querySelectorAll('[data-group=media][data-key^=quotePanel]').length,4);
const quotePanel=root.querySelector('[data-group=media][data-key=quotePanel1]');
quotePanel.value='https://example.test/photo.jpg';quotePanel.dispatchEvent(new w.Event('input',{bubbles:true}));
const quoteCredit=root.querySelector('[data-group=media][data-key=quotePhotoCreditText]'); quoteCredit.value='PHOTO: ARTIST';quoteCredit.dispatchEvent(new w.Event('input',{bubbles:true}));
const quoteUrl=root.querySelector('[data-group=media][data-key=quotePhotoCreditUrl]'); quoteUrl.value='https://example.test/credit';quoteUrl.dispatchEvent(new w.Event('input',{bubbles:true}));
root.querySelector('[data-action="add-piece"]').click();
const newTitle=root.querySelector('[data-group="pieces"][data-index="5"][data-key="title"]'); newTitle.value='A new piece'; newTitle.dispatchEvent(new w.Event('input',{bubbles:true}));
const comingSoon=root.querySelector('[data-group=pieces][data-index=5][data-key=comingSoon]'); comingSoon.checked=true;comingSoon.dispatchEvent(new w.Event('input',{bubbles:true}));
const packageField=root.querySelector('[data-group=pieces][data-index=5][data-key=packageItems]'); packageField.value='Full Score\nGuitarra';packageField.dispatchEvent(new w.Event('input',{bubbles:true}));
const year=root.querySelector('[data-group="pieces"][data-index="5"][data-key="year"]'); year.value='2024';year.dispatchEvent(new w.Event('input',{bubbles:true}));
const arranger=root.querySelector('[data-group="pieces"][data-index="5"][data-key="arrangement"]'); arranger.value='An arranger';arranger.dispatchEvent(new w.Event('input',{bubbles:true}));
const video=root.querySelector('[data-group="pieces"][data-index="5"][data-key="youtubeUrl"]'); video.value='https://youtu.be/abcdefghijk';video.dispatchEvent(new w.Event('input',{bubbles:true}));
const newCategory=root.querySelector('[data-group="pieces"][data-index="5"][data-key="instrument"]'); newCategory.value='Violin';newCategory.dispatchEvent(new w.Event('input',{bubbles:true}));
root.querySelector('[data-action="delete-piece"][data-index="0"]').click();
const hero=root.querySelector('[data-group="media"][data-key="heroBackgroundImage"]'); hero.value='https://example.test/cover.jpg';hero.dispatchEvent(new w.Event('input',{bubbles:true}));
root.querySelector('[data-action="save"]').click();await new Promise(resolve=>setTimeout(resolve,10));
assert.equal(saved.config.pieces.at(-1).comingSoon,true);
assert.equal(saved.config.media.heroRecordImage,'https://example.test/record.png');
assert.equal(saved.config.media.quotePanel1,'https://example.test/photo.jpg'); assert.equal(saved.config.media.quotePhotoCreditText,'PHOTO: ARTIST'); assert.equal(saved.config.media.quotePhotoCreditUrl,'https://example.test/credit'); assert.equal(saved.config.pieces.at(-1).packageItems,'Full Score\nGuitarra'); assert.equal(saved.config.pieces.at(-1).year,'2024'); assert.equal(saved.config.pieces.at(-1).arrangement,'An arranger'); assert.equal(saved.config.pieces.at(-1).youtubeUrl,'https://youtu.be/abcdefghijk'); assert.equal(saved.config.pieces.length,5); assert.equal(saved.config.pieces.at(-1).title,'A new piece'); assert.equal(saved.config.media.heroBackgroundImage,'https://example.test/cover.jpg'); assert.equal(saved.config.featuredId,'cascabel-ii'); assert.equal(saved.revision,null); assert.match(root.querySelector('.ts-status').textContent,/Saved/);
assert.equal(errors.length,0,errors.map(e=>e.message).join('\n'));
dom.window.close();
process.stdout.write('Transcription admin, validation and stale-write checks passed.\n');

// The manual-delivery completion endpoint is admin-only and cannot mark
// unpaid or legacy automatic-delivery orders as sent.
const manualId='e92336e2-66e2-4ba4-a753-3f33f36cb82a';
let order={id:manualId,asset_path:'manual',state:'review'};
supabase.from = table => {
  assert.equal(table,'transcription_sale_orders');
  let payload, filters=[];
  const q={update(v){payload=v;return q},eq(k,v){filters.push([k,v]);return q},select(){return q},async maybeSingle(){
    if (!filters.every(([k,v])=>order[k]===v)) return {data:null,error:null};
    Object.assign(order,payload);return {data:{id:order.id},error:null};
  }}; return q;
};
async function mark(body, auth=true){const res={status(code){this.code=code;return this},json(data){this.data=data;return this}};await adminHandler({url:'/api/admin/transcription-mark-sent',method:'POST',headers:auth?{authorization:`Bearer ${token}`}:{},body},res);return res;}
try {
  assert.equal((await mark({orderId:manualId},false)).code,401);
  assert.equal((await mark({orderId:'bad'})).code,400);
  order.state='awaiting_payment';assert.equal((await mark({orderId:manualId})).code,409);
  order.state='review';order.asset_path='legacy/file.pdf';assert.equal((await mark({orderId:manualId})).code,409);
  order.asset_path='manual';assert.equal((await mark({orderId:manualId})).code,200);assert.equal(order.state,'sent');
  assert.equal((await mark({orderId:manualId})).code,409);
} finally {supabase.from=originalFrom;}
process.stdout.write('Manual fulfillment authorization and state checks passed (mocked database).\n');
