import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { JSDOM, VirtualConsole } from 'jsdom';
import { recordAnalytics, readAnalytics } from '../lib/site-analytics.js';

const env={VERCEL:'1',VERCEL_ENV:'production',SESSION_SECRET:'test-secret'};
const req={headers:{'x-real-ip':'192.0.2.7',host:'www.armoniaconnect.com',origin:'https://www.armoniaconnect.com','user-agent':'Mozilla'}};
let calls=[];const db={rpc:async (name,args)=>{calls.push({name,args});return name==='record_site_analytics'?{data:true}:{data:{total:4,today:2,last7Days:4,sections:[],lessons:[]}}}};
assert.deepEqual(await recordAnalytics({req,db,env,section:'home',now:new Date('2026-01-01')}),{recorded:true});
const hash=calls[0].args.p_client_hash; assert.match(hash,/^[0-9a-f]{64}$/);assert(!JSON.stringify(calls).includes('192.0.2.7'));
await recordAnalytics({req,db,env,section:'home',now:new Date('2026-01-02')});assert.notEqual(hash,calls[1].args.p_client_hash);
assert.deepEqual(await recordAnalytics({req,db,env,section:'lesson',lessonId:'bad'}),{rejected:true});
assert.deepEqual(await recordAnalytics({req,db,env,section:'other',lessonId:'bad'}),{rejected:true});
assert.deepEqual(await recordAnalytics({req,db,env,section:'unknown'}),{rejected:true});
assert.deepEqual(await recordAnalytics({req:{headers:{...req.headers,origin:'https://evil.test'}},db,env,section:'home'}),{rejected:true});
assert.deepEqual(await recordAnalytics({req:{headers:{...req.headers,'sec-gpc':'1'}},db,env,section:'home'}),{ignored:true});
assert.deepEqual(await recordAnalytics({req:{headers:{...req.headers,'user-agent':'Googlebot'}},db,env,section:'home'}),{ignored:true});
assert.deepEqual(await recordAnalytics({req,db,env:{...env,VERCEL_ENV:'preview'},section:'home'}),{disabled:true});
assert.deepEqual(await recordAnalytics({req,db,env,section:'lesson',lessonId:'37b7ab58-18cd-40c5-a290-244b03ee9a6f'}),{recorded:true});
assert.equal((await readAnalytics(db)).total,4);await assert.rejects(readAnalytics({rpc:async()=>({error:'down'})}));
const source=fs.readFileSync('public/analytics.js','utf8');
function browser({path='/',dnt=false,gpc=false,visible=true}={}) {
  const calls=[],listeners=[];const document={visibilityState:visible?'visible':'hidden',addEventListener:(type,fn)=>listeners.push(fn),removeEventListener(){}};
  const window={location:{pathname:path}};window.top=window.self=window;
  vm.runInNewContext(source,{window,document,navigator:{doNotTrack:dnt?'1':'0',globalPrivacyControl:gpc},fetch:(...args)=>{calls.push(args);return Promise.resolve()}});
  return {calls,window,document,listeners};
}
let b=browser({path:'/transcription/'});assert.equal(b.calls.length,1);assert.equal(JSON.parse(b.calls[0][1].body).section,'transcription');b.listeners[0]();assert.equal(b.calls.length,1);
b=browser({visible:false,path:'/course/lesson.html'});assert.equal(b.calls.length,0);b.document.visibilityState='visible';b.listeners[0]();b.listeners[0]();assert.equal(b.calls.length,1);
b.window.armoniaRecordLessonView('37b7ab58-18cd-40c5-a290-244b03ee9a6f','token');assert.equal(b.calls.length,2);assert.equal(b.calls[1][0],'/api/analytics-lesson');
assert.equal(browser({dnt:true}).calls.length,0);assert.equal(browser({gpc:true}).calls.length,0);
for(const name of ['public/index.html','public/transcription/index.html','public/course/lesson.html','public/course/dashboard.html','public/store/index.html','public/store/shipping.html','public/store/care.html','public/store/contact.html'])assert.match(fs.readFileSync(name,'utf8'),/\/analytics\.js/);
const html=fs.readFileSync('public/admin/index.html','utf8');assert.match(html,/data-panel="analytics"/);assert.match(html,/\/api\/admin\/analytics/);
let uiCalls=0; const uiErrors=[]; const vc=new VirtualConsole(); vc.on('jsdomError', err => uiErrors.push(err));
const dom = new JSDOM(html, {url:'https://www.armoniaconnect.com/admin/',runScripts:'dangerously',virtualConsole:vc,beforeParse(w) { w.fetch=async url => { if(url==='/api/admin/analytics') { uiCalls++; return {ok:true,status:200,json:async()=>({total:12,today:2,last7Days:7,firstDay:'2026-01-01',sections:[{section:'course',views:8}],lessons:[{title:'<img src=x onerror=alert(1)>',instrument:'vihuela',views:3}]})}; } return {ok:true,status:200,json:async()=>({})}; }; }});
dom.window.document.querySelector('[data-panel=analytics]').click(); await new Promise(r=>setTimeout(r,10));
assert.match(dom.window.document.querySelector('#analyticsStatus').textContent,/Total page loads: 12/);
assert.match(dom.window.document.querySelector('#analyticsSections').textContent,/Course\s*8/);
assert.match(dom.window.document.querySelector('#analyticsLessons').textContent,/<img/);
assert.equal(dom.window.document.querySelector('#analyticsLessons img'),null);
dom.window.document.querySelector('#refreshAnalyticsBtn').click(); await new Promise(r=>setTimeout(r,10));assert.equal(uiCalls,2);assert.equal(uiErrors.length,0);dom.window.close();
process.env.SESSION_SECRET='analytics-test';
const {default:admin}=await import('../api/admin/[...slug].js');
const res=()=>({setHeader(){},status(code){this.code=code;return this},json(data){this.data=data;return this}});
let response=res();await admin({url:'/api/admin/analytics',method:'GET',headers:{}},response);assert.equal(response.code,401);
// Public lesson tracking also rejects unauthenticated requests.
const {default:api}=await import('../api/[...slug].js'); response=res();await api({url:'/api/analytics-lesson',method:'POST',headers:{},body:{lessonId:'37b7ab58-18cd-40c5-a290-244b03ee9a6f'}},response);assert.equal(response.code,401);
console.log('Site and lesson analytics privacy, counting, and auth checks passed.');
