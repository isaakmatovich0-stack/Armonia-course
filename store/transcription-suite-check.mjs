import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM, VirtualConsole } from 'jsdom';

const html = await readFile('public/transcription/index.html', 'utf8');
const script = await readFile('public/transcription/suite.js', 'utf8');
const liveCatalog = JSON.parse(await readFile('public/transcription/catalog.json', 'utf8'));
assert.equal(liveCatalog.pieces.length, 5);
assert.equal(liveCatalog.featuredId, 'popurri-boleros');
assert(liveCatalog.pieces.every(p => p.sample === false && !p.checkoutUrl));
assert.deepEqual(liveCatalog.pieces.map(p=>[p.id,p.priceLabel]),[
  ['popurri-boleros','$100'], ['cascabel-ii','$50'], ['la-bruja-de-la-huasteca','$50'], ['no-discutamos','$50'], ['popurri-huapangos','$100']
]);
assert.match(html, /mariachisoldemexico\.com\/epk/, 'press-kit photo is credited');
assert(!/THE SPOTLIGHT|A CLOSER LOOK|href="#featured"/i.test(html));
assert.doesNotMatch(html + script, /for the music\.\s*for the musicians|for the music · for the musicians|the music lives on/i, 'retired phrases do not appear in the transcription suite');
const css = await readFile('public/transcription/suite.css', 'utf8');
assert.match(css, /\.ticker-group\{[^}]*min-width:100vw/);
assert.match(css, /animation:marquee 64s linear infinite/);
assert.match(css, /@keyframes marquee\{to\{transform:translateX\(-50%\)\}\}/);
const catalog = {media:{defaultCover:'/transcription/images/instruments-editorial.webp'}, featuredId:'sample-vihuela', news:[], pieces:[
  {id:'sample-vihuela',title:'Your first transcription',instrument:'Vihuela',sample:true,cover:'/transcription/images/suite-editorial.webp'},
  {id:'sample-guitarra',title:'Another favorite',instrument:'Guitarra',sample:true},
  {id:'sample-guitarron',title:'The next piece',instrument:'Guitarrón',sample:true},
  {id:'sample-ensemble',title:'Made to be played',instrument:'Ensemble',sample:true}
]};
const errors = [];
const console = new VirtualConsole();
console.on('jsdomError', error => errors.push(error));
const dom = new JSDOM(html, { url: 'https://example.test/transcription/', runScripts: 'outside-only', virtualConsole: console });
const { window } = dom;
window.fetch = async () => ({ ok: true, json: async () => ({config: catalog}) });
window.matchMedia = () => ({ matches: true });
window.HTMLElement.prototype.scrollIntoView = () => {};
window.eval(script);
await new Promise(resolve => setTimeout(resolve, 10));
const $ = selector => window.document.querySelector(selector);
const $$ = selector => [...window.document.querySelectorAll(selector)];
assert.equal($('.announcement .home-link').getAttribute('href'), '/', 'a visible home link is available above the suite');
assert.equal($('.site-header .brand').getAttribute('href'), '/', 'top-left logo returns to Armonia Connect');
assert.equal($('.record-custom-image').hidden,true,'default record logo remains when no custom artwork is supplied');
const tickerGroups = $$('main > .ticker .ticker-group');
assert.equal(tickerGroups.length, 2);
assert.equal(tickerGroups[0].innerHTML, tickerGroups[1].innerHTML, 'ticker repeats identical full-width groups for a seamless loop');
assert.equal(tickerGroups[0].children.length, 8);
assert.equal($$('.quote-collage span').length, 4, 'quote background has four photo panels');
assert.equal($('#showcase'), null, 'separate showcase was removed');
assert.match($('#hero-title').textContent, /TRANSCRIPTION/);
assert.equal($('.hero-description').textContent, 'Purchase mariachi arrangements, Commission your next set, or Request a transcription.');
assert.equal($('#hero-feature-label').hidden, false);
assert.equal($('#hero-feature-title').textContent, 'Your first transcription');
for (const selector of ['#hero-record-link','#hero-feature-label']) assert.match($(selector).href, /[?]piece=sample-vihuela/);
assert.equal($$('.product-card').length, 4);
assert.match($('#results-count').textContent, /4 PIECES/);
assert.equal($('.filters'), null); assert.equal($('.collection-guide'), null);
$('#search').value = 'Vihuela'; $('#search').dispatchEvent(new window.Event('input', { bubbles: true }));
assert.equal($$('.product-card').length, 1); assert.match($('#results-count').textContent,/1 PIECE/);
$('#search').value = 'no matches'; $('#search').dispatchEvent(new window.Event('input', { bubbles: true }));
assert.equal($('#empty-state').hidden, false);
$('#clear-filters').click();
assert.equal($('#search').value, ''); assert.equal($$('.product-card').length, 4);
$('#search').value = 'another'; $('#search').dispatchEvent(new window.Event('input', {bubbles:true}));
assert.equal($$('.product-card').length, 1); $('#clear-filters').click();
assert.match($('.product-image').href, /[?]piece=sample-vihuela/);
assert.match($('.product-details').href, /[?]piece=sample-vihuela/);
assert.equal($$('.sleeve-record').length, 4);
for (const card of $$('.product-card')) {
  const cover = card.querySelector('.product-image img');
  const label = card.querySelector('.sleeve-record-art');
  assert.equal(label.src, cover.src, 'record label uses the same product or default cover');
  assert.equal(label.alt, '', 'record art is decorative');
  cover.dispatchEvent(new window.Event('error')); label.dispatchEvent(new window.Event('error'));
  assert.equal(label.src, cover.src, 'broken art falls back to the same image');
}

assert.equal($('#screening-records'), null, 'records appear on product sleeves rather than in a separate list');
$('.product-listen').click();
assert.match($('#screening-note').textContent, /not been added/);
$('.saved-trigger').click();
assert.match($('#saved-list').textContent, /No saved pieces/);
assert.equal($('#ask-saved').disabled, true);
$('[data-close-saved]').click();
$('.menu-toggle').click(); assert.equal($('#mobile-menu').hidden, false);
$('#mobile-menu a').click(); assert.equal($('#mobile-menu').hidden, true);
assert.equal(errors.length, 0, errors.map(e => e.message).join('\n'));
process.stdout.write('Transcription suite interactions passed.\n');
dom.window.close();

// Exercise real-content configuration without making any network requests.
const realCatalog = {
  media: { quotePanel1: 'https://example.test/photo.jpg', quotePhotoCreditText: 'PHOTO: ARTIST', quotePhotoCreditUrl: 'https://example.test/credit', screeningYoutubeUrl: 'https://youtu.be/abcdefghijk', screeningTitle: 'Performance title', screeningDescription: 'An arrangement in motion.', heroBackgroundVideo: '/transcription/images/example.mp4' },
  featuredId: 'real-one',
  pieces: [{ id: 'real-one', title: 'Real piece', instrument: 'Ensemble', sample: false, description: 'A real description', packageItems:'Full Score\nViolin', level: 'Advanced', key: 'G major', duration: '3 minutes', parts: 'Full ensemble', scorePreviewImage: '/transcription/images/preview.png', youtubeUrl: 'https://www.youtube.com/watch?v=abcdefghijk', previewUrl: '', checkoutUrl: '' }],
  news: [{ title: 'Group performance', url: 'https://youtube.com/watch?v=abcdefghijk' }, { title: 'Not YouTube', url: 'https://youtube.com.evil.example/watch?v=abcdefghijk' }]
};
const mediaDom = new JSDOM(html, { url: 'https://example.test/transcription/?piece=real-one', runScripts: 'outside-only', virtualConsole: console });
const w = mediaDom.window;
w.fetch = async url => ({ ok: true, json: async () => String(url).includes('transcription-sales') ? ({products:[{piece_id:'real-one',price_cents:1450}]}) : ({config: realCatalog}) });
w.matchMedia = () => ({ matches: false });
w.HTMLElement.prototype.scrollIntoView = () => {};
let plays = 0, pauses = 0;
w.HTMLMediaElement.prototype.play = function () { plays++; return Promise.resolve(); };
w.HTMLMediaElement.prototype.pause = function () { pauses++; };
w.eval(script);
await new Promise(resolve => setTimeout(resolve, 10));
const find = selector => w.document.querySelector(selector);
assert.equal(plays, 1, 'configured background video plays');
assert.equal(find('#home').hidden, true, 'hero is hidden on product detail pages');
assert.match(find('.quote-collage span:first-child').style.backgroundImage, /example.test\/photo.jpg/);
assert(find('.quote-collage span:first-child').classList.contains('custom-photo'));
assert(!find('.quote-collage span:nth-child(2)').classList.contains('custom-photo'), 'unchanged panels retain the original crop');
assert.equal(find('#quote-original-credit').hidden,false);
assert.equal(find('#quote-custom-credit').hidden,false);
assert.equal(find('#quote-custom-credit a').textContent,'PHOTO: ARTIST');
assert.equal(find('#quote-custom-credit a').href,'https://example.test/credit');
find('.motion-toggle').click(); assert.equal(pauses, 1); assert.equal(find('.motion-toggle').getAttribute('aria-pressed'), 'true');
find('.motion-toggle').click(); assert.equal(plays, 2);
assert.match(find('#collection-availability').textContent, /within 1–2 business days/i);
assert.equal(find('.product-availability').textContent, 'AVAILABLE');
assert.equal(find('#screening-title').textContent, 'Performance title');
assert.equal(find('#screening-player iframe'), null, 'YouTube waits for interaction');
find('#screening-player button').click();
assert.match(find('#screening-player iframe').src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefghijk\?/);
assert.equal(w.document.querySelector('#news'), null, 'performance journal section is removed');
assert.equal(find('#product-page').hidden, false);
assert.equal(find('.dialog-image-label').textContent,'Armonia Connect');
assert.equal(find('#catalog').hidden, true);
assert.doesNotMatch(find('#product-page-content').textContent, /Advanced|ARRANGEMENT \/ ARRANGER|SAVE PIECE|ASK ABOUT THIS PIECE/);
assert.match(find('#product-page-content').textContent, /BUY FOR \$14\.50/);
assert.match(find('#product-page-content').textContent, /within 1–2 business days/);
assert.deepEqual([...find('#product-page-content').querySelectorAll('.package-list li')].map(n=>n.textContent), ['Full Score','Violin']);
assert.match(find('.package-summary').textContent,/A real description/);
assert.equal(find('#product-page-content').querySelectorAll('button, a.button').length, 1);
assert.equal(find('.piece-video'), null);
assert.equal(find('.score-preview'), null);
assert.equal(errors.length, 0, errors.map(e => e.message).join('\n'));
mediaDom.window.close();
// Four replacements remove the original credit; absent custom credit is not invented.
const allPhotoDom = new JSDOM(html, { url:'https://example.test/transcription/', runScripts:'outside-only', virtualConsole:console });
const photoWindow=allPhotoDom.window; photoWindow.matchMedia=()=>({matches:true});
photoWindow.fetch=async url=>String(url).includes('transcription-sales')?{ok:true,json:async()=>({products:[]})}:{ok:true,json:async()=>({config:{...catalog,media:{quotePanel1:'/1.jpg',quotePanel2:'/2.jpg',quotePanel3:'/3.jpg',quotePanel4:'/4.jpg'}}})};
photoWindow.eval(script); await new Promise(resolve=>setTimeout(resolve,10));
assert.equal(photoWindow.document.querySelectorAll('.quote-collage .custom-photo').length,4);
assert.equal(photoWindow.document.querySelector('#quote-original-credit').hidden,true);
assert.equal(photoWindow.document.querySelector('#quote-custom-credit').hidden,true);
allPhotoDom.window.close();
process.stdout.write('Transcription media configuration passed.\n');

// A browser may start a fresh attempt only after the server confirms that its
// previous Stripe session expired unpaid; generic errors retain the same ID.
for (const expired of [true,false]) {
  const checkoutDom=new JSDOM(html,{url:'https://example.test/transcription/?piece=real-one',runScripts:'outside-only',virtualConsole:console});
  const x=checkoutDom.window;x.matchMedia=()=>({matches:true});x.HTMLElement.prototype.scrollIntoView=()=>{};
  Object.defineProperty(x.crypto,'randomUUID',{value:()=> 'a1111111-1111-4111-8111-111111111111'});
  const key='armonia-transcription-checkout/real-one';x.sessionStorage.setItem(key,'b1111111-1111-4111-8111-111111111111');
  x.fetch=async url=>String(url).endsWith('transcription-sales')?{ok:true,json:async()=>({products:[{piece_id:'real-one',price_cents:1450}]})}:String(url).endsWith('transcription-checkout')?{ok:false,json:async()=>expired?({code:'checkout_expired',error:'Expired'}):({error:'Unknown failure'})}:{ok:true,json:async()=>({config:realCatalog})};
  x.eval(script);await new Promise(resolve=>setTimeout(resolve,10));
  [...x.document.querySelectorAll('#product-page-content button')].find(b=>b.textContent.includes('BUY FOR')).click();await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(x.sessionStorage.getItem(key),expired?null:'b1111111-1111-4111-8111-111111111111');checkoutDom.window.close();
}
process.stdout.write('Expired checkout browser reset safety passed.\n');

const liveDom = new JSDOM(html, { url:'https://example.test/transcription/',runScripts:'outside-only',virtualConsole:console });
const l = liveDom.window; l.matchMedia=()=>({matches:true}); l.HTMLElement.prototype.scrollIntoView=()=>{};
l.fetch=async url=>String(url).includes('transcription-sales')?{ok:true,json:async()=>({products:[]})}:{ok:true,json:async()=>({config:liveCatalog})};
l.eval(script);await new Promise(resolve=>setTimeout(resolve,10));
assert.equal(l.document.querySelectorAll('.product-card').length,5);
assert.match(l.document.querySelector('.product-card .card-badge').textContent,/MOST POPULAR/);
assert.deepEqual([...l.document.querySelectorAll('.product-price')].map(n => n.textContent), ['$100','$50','$50','$50','$100']);
assert([...l.document.querySelectorAll('.product-availability')].every(n => n.textContent === 'COMING SOON'));
assert.match(l.document.querySelector('#collection-availability').textContent,/cannot be purchased yet/i);
assert.equal(l.document.querySelector('#product-page').hidden,true);
liveDom.window.close();
const detailDom = new JSDOM(html, { url:'https://example.test/transcription/?piece=popurri-boleros',runScripts:'outside-only',virtualConsole:console });
const d = detailDom.window; d.matchMedia=()=>({matches:true}); d.HTMLElement.prototype.scrollIntoView=()=>{}; d.fetch=l.fetch; d.eval(script); await new Promise(resolve=>setTimeout(resolve,10));
assert.match(d.document.querySelector('#product-page-content').textContent,/not available yet/i);
assert.deepEqual([...d.document.querySelectorAll('.package-list li')].map(n=>n.textContent), ['Full Score','Trios','Vocals','Violines I, II y III','Trompetas I, II y III','Arpa','Vihuela','Guitarra','Guitarrón']);
assert.match(d.document.querySelector('#product-page-content').textContent,/\$100/);
assert(![...d.document.querySelectorAll('#product-page-content button,a')].some(x=>/BUY FOR|PURCHASE PIECE/.test(x.textContent)));
assert.equal(d.document.querySelectorAll('#recommendation-grid .product-card').length,3);
assert(![...d.document.querySelectorAll('#recommendation-grid a')].some(a=>a.href.includes('piece=popurri-boleros')));
assert.equal(d.document.querySelector('.product-return a').getAttribute('href'),'/transcription/#catalog');
assert(d.document.querySelector('#recommendations').compareDocumentPosition(d.document.querySelector('.product-return')) & d.Node.DOCUMENT_POSITION_FOLLOWING);
const productTickers=[...d.document.querySelectorAll('#product-page .product-ticker')];
assert.equal(productTickers.length,2); for(const ticker of productTickers) { assert.equal(ticker.getAttribute('aria-hidden'),'true'); assert.equal(ticker.querySelectorAll('.ticker-group').length,2); assert.equal(ticker.children[0].children[0].innerHTML,ticker.children[0].children[1].innerHTML); }
detailDom.window.close();
process.stdout.write('Live catalog, featured and unavailable checkout checks passed.\n');

// A marked piece stays visible but cannot expose either Stripe or external checkout.
for (const sales of [[], [{piece_id:'real-one',price_cents:1450}]]) {
  for (const path of ['/transcription/','/transcription/?piece=real-one']) {
    const soonDom = new JSDOM(html,{url:`https://example.test${path}`,runScripts:'outside-only',virtualConsole:console});
    const z=soonDom.window; z.matchMedia=()=>({matches:true}); z.HTMLElement.prototype.scrollIntoView=()=>{};
    const soonCatalog={...realCatalog,media:{},pieces:[{...realCatalog.pieces[0],comingSoon:true,checkoutUrl:'https://example.test/pay'}]};
    z.fetch=async url=>String(url).includes('transcription-sales')?{ok:true,json:async()=>({products:sales})}:{ok:true,json:async()=>({config:soonCatalog})};
    z.eval(script); await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(z.document.querySelector('.card-badge').textContent,'COMING SOON');
    assert.equal(z.document.querySelector('.product-availability').textContent,'COMING SOON');
    if(path.includes('?')) {
      assert.match(z.document.querySelector('#product-page-content').textContent,/Coming soon/);
      assert(![...z.document.querySelectorAll('#product-page-content button,a')].some(x=>/BUY FOR|PURCHASE PIECE/.test(x.textContent)));
    }
    soonDom.window.close();
  }
}
process.stdout.write('Per-piece coming-soon display and checkout suppression passed.\n');

// Listening selection and drop accept only known products and validated video IDs.
const listenDom = new JSDOM(html,{url:'https://example.test/transcription/',runScripts:'outside-only',virtualConsole:console});
const q=listenDom.window; q.matchMedia=()=>({matches:true}); q.HTMLElement.prototype.scrollIntoView=()=>{};
const listenCatalog={...realCatalog,media:{},pieces:[realCatalog.pieces[0],{id:'missing',title:'No recording',sample:false,youtubeUrl:'https://youtube.com.evil.example/watch?v=abcdefghijk'}]};
q.fetch=async url=>String(url).includes('transcription-sales')?{ok:true,json:async()=>({products:[]})}:{ok:true,json:async()=>({config:listenCatalog})};
q.eval(script);await new Promise(resolve=>setTimeout(resolve,10));
const buttons=[...q.document.querySelectorAll('.sleeve-record')];
buttons[0].click(); assert.match(q.document.querySelector('#screening-player iframe').src,/youtube-nocookie\.com\/embed\/abcdefghijk/);
assert.equal(buttons[0].getAttribute('aria-pressed'),'true');
buttons[1].click(); assert.equal(q.document.querySelector('#screening-player iframe'),null); assert.match(q.document.querySelector('#screening-player').textContent,/Recording coming soon/);
const drop=new q.Event('drop',{bubbles:true,cancelable:true}); Object.defineProperty(drop,'dataTransfer',{value:{getData:()=> 'real-one'}}); q.document.querySelector('#screening-player').dispatchEvent(drop);
assert(q.document.querySelector('#screening-player iframe'));
const invalidDrop=new q.Event('drop',{bubbles:true,cancelable:true}); Object.defineProperty(invalidDrop,'dataTransfer',{value:{getData:()=> 'unknown'}}); q.document.querySelector('#screening-player').dispatchEvent(invalidDrop);
assert(q.document.querySelector('#screening-player iframe'));
const dockDrop=new q.Event('drop',{bubbles:true,cancelable:true}); Object.defineProperty(dockDrop,'dataTransfer',{value:{getData:()=> 'missing'}}); q.document.querySelector('#record-drop-dock').dispatchEvent(dockDrop);
assert.match(q.document.querySelector('#screening-player').textContent,/Recording coming soon/);
listenDom.window.close();
const unknownDom=new JSDOM(html,{url:'https://example.test/transcription/?piece=unknown',runScripts:'outside-only',virtualConsole:console});
const u=unknownDom.window;u.matchMedia=()=>({matches:true});u.HTMLElement.prototype.scrollIntoView=()=>{};u.fetch=q.fetch;u.eval(script);await new Promise(resolve=>setTimeout(resolve,10));
assert.match(u.document.querySelector('#product-page-content').textContent,/Score not found/); assert.equal(u.document.querySelector('#recommendations').hidden,true); assert.equal(u.document.querySelector('.product-return a').getAttribute('href'),'/transcription/#catalog'); unknownDom.window.close();
const formDom=new JSDOM(html,{url:'https://example.test/transcription/',runScripts:'outside-only',virtualConsole:console});
const f=formDom.window;f.matchMedia=()=>({matches:true});f.HTMLElement.prototype.scrollIntoView=()=>{};f.fetch=q.fetch;
f.eval(script.replace(/function mail\(subject, body\) \{[^\n]+\}/, 'function mail(subject, body) { window.sentMail = {subject, body}; }'));
await new Promise(resolve=>setTimeout(resolve,10)); const form=f.document.querySelector('#contact-form');
form.elements.name.value='Musician';form.elements.email.value='musician@example.test';form.elements.complexity.value='Complex';form.elements.namedItem('length').value='4 minutes';form.elements.parts.value='5 parts';form.elements.message.value='A song';
form.dispatchEvent(new f.Event('submit',{bubbles:true,cancelable:true}));
assert.match(f.sentMail.body,/Complexity: Complex/);assert.match(f.sentMail.body,/Approximate length: 4 minutes/);assert.match(f.sentMail.body,/Instruments and parts: 5 parts/);formDom.window.close();
process.stdout.write('Listening, invalid selection and request form passed.\n');

// Hero record links to the selected piece, with safe text and a neutral empty fallback.
async function featureCheck(config, sales = []) {
  const d = new JSDOM(html, {url:'https://example.test/transcription/',runScripts:'outside-only',virtualConsole:console});
  const w = d.window; w.matchMedia = () => ({matches:true}); w.HTMLElement.prototype.scrollIntoView = () => {};
  w.fetch = async url => ({ok:true,json:async()=>String(url).includes('transcription-sales') ? {products:sales} : {config}});
  w.eval(script); await new Promise(resolve=>setTimeout(resolve,10)); return d;
}
const heroCatalog = {media:{heroRecordImage:'https://example.test/art.png',brandLogo:'https://example.test/logo.png'},news:[],featuredId:'second',pieces:[{id:'first',title:'First',sample:false},{id:'second',title:'<img src=x onerror=alert(1)>',artist:'Artist',sample:false,comingSoon:true,priceLabel:'$50'}]};
let heroDom=await featureCheck(heroCatalog,[{piece_id:'second',price_cents:5000}]);
let h=heroDom.window.document;
assert.match(h.querySelector('#hero-title').textContent,/TRANSCRIPTION/);
assert.equal(h.querySelector('#hero-feature-title').textContent,heroCatalog.pieces[1].title);
assert.equal(h.querySelector('#hero-feature-title img'),null);
for (const selector of ['#hero-record-link','#hero-feature-label']) assert.match(h.querySelector(selector).getAttribute('href'),/piece=second/);
assert.match(h.querySelector('#hero-record-link').getAttribute('aria-label'),/featured arrangement/);
assert.equal(h.querySelector('#hero-feature-label').hidden,false);
assert.equal(h.querySelector('.record-custom-image').src,'https://example.test/art.png');
assert.equal(h.querySelector('.record-custom-image').hidden,false);
assert.equal(h.querySelector('.brand img').src,'https://example.test/logo.png');
assert.equal(h.querySelector('.record-default-logo').src,'https://example.test/logo.png');
assert(h.querySelector('.record-label').classList.contains('has-custom-image'));
h.querySelector('.record-custom-image').dispatchEvent(new heroDom.window.Event('error'));
assert.equal(h.querySelector('.record-custom-image').hidden,true);
assert(!h.querySelector('.record-label').classList.contains('has-custom-image'));
heroDom.window.close();
heroDom=await featureCheck({...heroCatalog,featuredId:''});
h=heroDom.window.document;assert.equal(h.querySelector('#hero-feature-title').textContent,'First');heroDom.window.close();
heroDom=await featureCheck({...heroCatalog,featuredId:'missing',pieces:[]});
h=heroDom.window.document;assert.equal(h.querySelector('#hero-feature-label').hidden,true);assert.match(h.querySelector('#hero-record-link').getAttribute('href'),/#catalog/);heroDom.window.close();
process.stdout.write('Featured hero record link, selection, safe text and empty state passed.\n');

// The external payment link opens securely and explains manual delivery.
const externalCatalog = {...realCatalog,media:{},pieces:[{...realCatalog.pieces[0],id:'popurri-boleros',checkoutUrl:'https://buy.stripe.com/test-public-link',sample:false}]};
const externalDom = new JSDOM(html,{url:'https://example.test/transcription/?piece=popurri-boleros',runScripts:'outside-only',virtualConsole:console});
const ew=externalDom.window;ew.matchMedia=()=>({matches:true});ew.HTMLElement.prototype.scrollIntoView=()=>{};
ew.fetch=async url=>({ok:true,json:async()=>String(url).includes('transcription-sales')?{products:[]}:{config:externalCatalog}});
ew.eval(script);await new Promise(resolve=>setTimeout(resolve,10));
const externalLink=ew.document.querySelector('#product-page-content a.button');
assert.equal(externalLink.href,'https://buy.stripe.com/test-public-link');assert.equal(externalLink.target,'_blank');assert.match(externalLink.rel,/noopener/);
assert.match(ew.document.querySelector('.dialog-delivery-note').textContent,/within 1–2 business days/);
assert.match(ew.document.querySelector('#collection-availability').textContent,/within 1–2 business days/);
externalDom.window.close();
const thankYou=await readFile('public/transcription/thank-you.html','utf8');
assert.match(thankYou,/If your payment was successful/);assert.match(thankYou,/address you entered at checkout within 1–2 business days/);
process.stdout.write('External Stripe link and delivery confirmation copy passed.\n');
