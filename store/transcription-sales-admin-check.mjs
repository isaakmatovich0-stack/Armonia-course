import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM,VirtualConsole } from 'jsdom';
const script=await readFile('public/admin/transcription-sales.js','utf8');
const errors=[];const vc=new VirtualConsole();vc.on('jsdomError',err=>errors.push(err));
const dom=new JSDOM('<div id="transcriptionSales"></div>',{url:'https://example.test/admin/',runScripts:'outside-only',virtualConsole:vc});
const w=dom.window;w.HTMLElement.prototype.scrollIntoView=()=>{};w.eval(script);
let saved,marked;
const api=async (url,options)=>{
  if(url.endsWith('/transcription-sales')&&!options)return {products:[],orders:[],attention:[{id:'e92336e2-66e2-4ba4-a753-3f33f36cb82a',piece_title:'Example real piece',price_cents:1450,asset_path:'manual',state:'review',customer_email:'buyer@example.test',created_at:'2026-11-04',stripe_session_id:'cs_test'}],checkoutEnabled:false};
  if(url.endsWith('/transcription-content'))return {config:{pieces:[{id:'piece-1',title:'Example real piece',sample:false}]}};
  if(url.endsWith('/transcription-mark-sent')){marked=JSON.parse(options.body);return {ok:true};}
  if(url.endsWith('/transcription-sales')&&options?.method==='PUT'){saved=JSON.parse(options.body);return {ok:true};}
  throw new Error('unexpected API call');
};
w.transcriptionSalesAdmin.open(api); await new Promise(resolve=>setTimeout(resolve,10));
const root=w.document.querySelector('#transcriptionSales');
assert.match(root.textContent,/globally OFF/);
root.querySelector('[data-price]').value='14.50';root.querySelector('[data-enabled]').checked=true;
root.querySelector('[data-sale-save]').click();await new Promise(resolve=>setTimeout(resolve,30));
assert.deepEqual(saved,{pieceId:'piece-1',priceCents:1450,enabled:true});
assert.match(root.textContent,/Paid — awaiting manual delivery/);
assert.match(root.querySelector('a[href^="mailto:"]').href,/buyer%40example.test/);
w.confirm=()=>true;root.querySelector('[data-mark-sent]').click();await new Promise(resolve=>setTimeout(resolve,30));
assert.deepEqual(marked,{orderId:'e92336e2-66e2-4ba4-a753-3f33f36cb82a'});
assert.match(root.querySelector('.ts-sales-status').textContent,/marked as sent/i);assert.equal(errors.length,0);
dom.window.close();process.stdout.write('Digital sales admin controls passed (mocked storage and API).\n');
