const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
let IDBFactory,JSDOM;
try{({IDBFactory}=require('fake-indexeddb'));({JSDOM}=require('./helpers/jsdom.cjs'))}catch{}
const run=(name,fn)=>test(name,{skip:!JSDOM||!IDBFactory},fn);
const source=fs.readFileSync(require.resolve('../scripts/storage-bootstrap.js'),'utf8');
const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const store=(db,mode='readonly')=>db.transaction('app-state',mode).objectStore('app-state');
async function fixture(){
 const idb=new IDBFactory(),open=idb.open('iris-local-data',2);
 open.onupgradeneeded=()=>open.result.createObjectStore('app-state');
 const db=await req(open),messages={'0-1-chat':Array.from({length:601},(_,i)=>({mine:i%2===0,text:'消息-'+i,createdAt:i,meta:{v:i}})),'0-2-chat':[{text:'第二位用户'}]};
 messages['0-1-chat'][300].imageData='data:image/png;base64,'+'A'.repeat(6000);
 const original={messages,users:[{},{}],characters:[{chatSettings:{lifeMemory:{a:{archives:[{content:'记忆'}]}}}}]};
 await req(store(db,'readwrite').put(original,'main'));db.close();
 const windows=[];
 async function boot(fail=false){
  const w=new JSDOM('<div id="irisBootScreen"></div>',{url:'http://localhost',runScripts:'outside-only'}).window;
  windows.push(w);Object.defineProperty(w,'indexedDB',{value:idb});w.structuredClone=structuredClone;
  w.IrisMediaStorage=require('../scripts/media-storage.js');w.console.error=()=>{};
  w.document.body.append=node=>queueMicrotask(()=>node.onload());
  w.eval(source);
  for(let i=0;i<200&&!w.IrisStorage&&!w.document.querySelector('button');i++)await new Promise(r=>setTimeout(r,5));
  if(fail)assert.equal(w.IRIS_BOOT_STATE,undefined);else assert.ok(w.IrisStorage,w.document.body.textContent);
  return w;
 }
 const w=await boot(),live=await req(idb.open('iris-local-data'));
 return {w,boot,original,live,close(){live.close();windows.forEach(w=>w.close())}};
}
run('v2 upgrade, incremental saves, reload, recovery snapshot and delete preserve all unrelated records',async()=>{
 const f=await fixture();
 try{
  const api=f.w.IrisStorage,state=f.w.IRIS_BOOT_STATE;
  await api.save(state);
  assert.deepEqual(await api.readBeforeMigration(),f.original);
  const raw=await req(store(f.live).get('main'));assert.equal(raw.threads[0].keys.length,4);
  const w=await f.boot(),next=w.IRIS_BOOT_STATE;
  assert.deepEqual(structuredClone(next),f.original);
  const writes=[],proto=Object.getPrototypeOf(store(f.live)),put=proto.put;
  proto.put=function(value,key){writes.push(key);return put.call(this,value,key)};
  try{
   next.messages['0-1-chat'].push({text:'新增'});
   const saved=w.IrisStorage.save(next);next.messages['0-1-chat'][0].meta.v=77;
   await saved;
   assert.deepEqual(writes.filter(k=>k.startsWith('chat-page:')),[raw.threads[0].keys[3]]);
   const reopened=await f.boot();assert.equal(reopened.IRIS_BOOT_STATE.messages['0-1-chat'][0].meta.v,0);
   await w.IrisStorage.saveRecovery(next);
   assert.deepEqual((await w.IrisStorage.readRecovery()).data,structuredClone(next));
   next.messages['0-1-chat'].splice(201,2);
   await w.IrisStorage.save(next);
   assert.deepEqual(structuredClone((await f.boot()).IRIS_BOOT_STATE),structuredClone(next));
   await assert.rejects(api.save(state),/其他页面/);
   next.messages['0-1-chat']=[];
   await w.IrisStorage.save(next);
   assert.deepEqual(structuredClone((await f.boot()).IRIS_BOOT_STATE),structuredClone(next));
   assert.deepEqual(await api.readBeforeMigration(),f.original);
  }finally{proto.put=put}
 }finally{f.close()}
});
run('aborted migration keeps the original, missing blocks fail closed',async()=>{
 const f=await fixture();
 try{
  const api=f.w.IrisStorage,proto=Object.getPrototypeOf(store(f.live)),put=proto.put;
  proto.put=function(value,key){if(key==='main')throw Error('quota');return put.call(this,value,key)};
  try{await assert.rejects(api.save(f.w.IRIS_BOOT_STATE),/quota/)}finally{proto.put=put}
  assert.deepEqual(await req(store(f.live).get('main')),f.original);
  await api.save(f.w.IRIS_BOOT_STATE);
  const raw=await req(store(f.live).get('main'));
  await req(store(f.live,'readwrite').delete(raw.threads[0].keys[0]));
  const failed=await f.boot(true);assert.match(failed.document.body.textContent,/聊天分块/);
  assert.deepEqual(await api.readBeforeMigration(),f.original);
 }finally{f.close()}
});

run('ordinary saves coalesce, explicit saves and flush preserve ordering',async()=>{
 const f=await fixture();
 try{
  const api=f.w.IrisStorage,state=f.w.IRIS_BOOT_STATE;
  const first=api.saveSoon(state);
  state.messages['0-1-chat'][0].text='一';
  assert.equal(api.saveSoon(state),first);
  await api.flush();
  assert.equal(api.diagnostics().snapshot.count,1);
  const older=api.save(state);
  state.messages['0-1-chat'][0].text='二';
  const newer=api.save(state);
  await Promise.all([older,newer]);
  assert.deepEqual(structuredClone((await f.boot()).IRIS_BOOT_STATE),structuredClone(state));
 }finally{f.close()}
});