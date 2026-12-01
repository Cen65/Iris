const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../scripts/app.js'),'utf8');
function fixture(){
 const user={irisLifeMemoryId:'user-a'},role={name:'角色',chatSettings:{userIndex:0,memory:{enabled:true,autoSummary:true,summaryEveryRounds:10}}};
 const thread=Array.from({length:20},(_,index)=>({mine:index%2===0,text:'原文'+index,createdAt:index+1})),slot={archives:[]};let finish,calls=0;
 const c={chars:[role],state:{users:[user],messages:{'0-0-chat':thread}},defaultOnlineMemory:{},window:{IrisLifeMemory:{sourceId:item=>String(item.createdAt)}},lifeSlot:()=>slot,lifeUserKey:user=>user.irisLifeMemoryId,messagePromptContent:item=>item.text||'',save(){},refreshVisibleOnlineMemory(){},apiConfigForFeature:()=>({url:'https://example.invalid',key:'fixture'}),apiModelForFeature:()=> 'fixture',requestConfiguredSummary:()=>{calls++;return new Promise(resolve=>finish=resolve)}};
 vm.createContext(c);
 const code=source.slice(source.indexOf('const memorySummaryPending='),source.indexOf('async function createVideoCallSummary('));
 // Keep the UI refresh outside this unit test; the browser integration suite exercises it.
 vm.runInContext(code.replace(/function refreshVisibleOnlineMemory\([^\n]+/,''),c);
 return{c,role,user,thread,slot,finish:()=>finish('测试摘要'),calls:()=>calls};
}
test('late reflection metadata does not silently discard a completed summary',async()=>{
 const f=fixture(),pending=f.c.maybeSummarizeOnlineMemory(0,0,f.thread);f.thread[1].reflection={thought:'后台心声'};f.finish();await pending;
 assert.equal(f.slot.summaryState.summaryText,'测试摘要');assert.equal(f.slot.summaryState.summaryThroughRound,10);
});
test('appended messages remain pending while the unchanged source prefix is summarized',async()=>{
 const f=fixture(),pending=f.c.maybeSummarizeOnlineMemory(0,0,f.thread);f.thread.push({mine:true,text:'新问题',createdAt:21});f.finish();await pending;
 assert.equal(f.slot.summaryState.summaryText,'测试摘要');assert.equal(f.slot.summaryState.summaryThroughRound,10);assert.equal(f.slot.archives[0].sourceIds.length,20);
});
test('edited, deleted, cleared or replaced source histories never resurrect an old summary',async()=>{
 for(const mutate of [f=>f.thread[0].text='编辑过',f=>f.thread.splice(0,1),f=>{f.slot.summaryState={}},f=>{f.c.state.messages['0-0-chat']=[]},f=>{f.c.state.users[0]={irisLifeMemoryId:'user-b'}}]){
  const f=fixture(),pending=f.c.maybeSummarizeOnlineMemory(0,0,f.thread);mutate(f);f.finish();await pending;assert.equal(f.slot.summaryState.summaryText,undefined);
 }
});
test('automatic threshold, explicit retry, disabling and duplicate requests retain their semantics',async()=>{
 const f=fixture();f.thread.splice(4);await f.c.maybeSummarizeOnlineMemory(0,0,f.thread);assert.equal(f.calls(),0);
 const pending=f.c.maybeSummarizeOnlineMemory(0,0,f.thread,{force:true});assert.equal(f.calls(),1);
 await f.c.maybeSummarizeOnlineMemory(0,0,f.thread,{force:true});assert.equal(f.calls(),1);f.finish();await pending;assert.equal(f.slot.summaryState.summaryThroughRound,2);
 f.role.chatSettings.memory.enabled=false;await f.c.maybeSummarizeOnlineMemory(0,0,f.thread,{force:true});assert.equal(f.calls(),1);
});
test('a failed summary remains visible even if unrelated metadata changes',async()=>{
 const f=fixture();f.c.requestConfiguredSummary=async()=>{f.thread[1].reflection={thought:'后台更新'};throw Error('总结 API 请求失败（HTTP 401）')};await f.c.maybeSummarizeOnlineMemory(0,0,f.thread);
 assert.match(f.slot.summaryState.summaryError,/401/);
});
function requestFixture(fetcher){
 const c={apiConfigForFeature:()=>({url:'https://summary.invalid/v1',key:'fixture'}),apiModelForFeature:()=> 'summary-model',apiTemperatureOptions:()=>({}),fetch:fetcher,AbortController,setTimeout,clearTimeout};
 vm.createContext(c);vm.runInContext(source.slice(source.indexOf('async function requestConfiguredSummary('),source.indexOf('const offlineStageMemoryPending=')),c);return c;
}
test('strict online requests expose HTTP errors while existing non-strict callers keep their fallback',async()=>{
 const c=requestFixture(async()=>({ok:false,status:401}));
 await assert.rejects(c.requestConfiguredSummary('onlineSummary','原文','指令',300,{strict:true}),/HTTP 401/);
 assert.equal(await c.requestConfiguredSummary('onlineSummary','原文','指令',300),'');
});
test('strict requests time out and release the request timer',async()=>{
 const c=requestFixture((_url,options)=>new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>{const error=Error('abort');error.name='AbortError';reject(error)})));
 let abort,cleared=false;c.setTimeout=(callback,delay)=>{assert.equal(delay,60000);abort=callback;return 1};c.clearTimeout=id=>{assert.equal(id,1);cleared=true};
 const pending=c.requestConfiguredSummary('onlineSummary','原文','指令',300,{strict:true});abort();await assert.rejects(pending,/60 秒/);assert.equal(cleared,true);
});
test('an empty summary with a stale progress cursor can recover',async()=>{
 const f=fixture();f.slot.summaryState={summaryText:'',summaryThroughRound:193};const pending=f.c.maybeSummarizeOnlineMemory(0,0,f.thread);assert.equal(f.calls(),1);f.finish();await pending;assert.equal(f.slot.summaryState.summaryText,'测试摘要');
});
test('manual retry works with automatic summarization off, but never with memory disabled',async()=>{
 const f=fixture();f.role.chatSettings.memory.autoSummary=false;await f.c.maybeSummarizeOnlineMemory(0,0,f.thread);assert.equal(f.calls(),0);
 const pending=f.c.maybeSummarizeOnlineMemory(0,0,f.thread,{force:true});assert.equal(f.calls(),1);f.finish();await pending;assert.equal(f.slot.summaryState.summaryText,'测试摘要');
});
