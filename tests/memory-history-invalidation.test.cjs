const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),M=require('../scripts/life-memory.js');
const app=fs.readFileSync(require.resolve('../scripts/app.js'),'utf8');
function fixture(){
 const thread=Array.from({length:6},(_,index)=>({mine:index%2===0,text:'原文'+index,createdAt:index+1}));
 const archives=[{id:'first',content:'旧摘要1',sourceIds:thread.slice(0,2).map(M.sourceId)},{id:'second',content:'旧摘要2',sourceIds:thread.slice(0,4).map(M.sourceId)},{id:'third',content:'最新摘要',sourceIds:thread.map(M.sourceId)}];
 const slot={archives,summaryState:{summaryText:'旧摘要'},vectorCache:{}},role={chatSettings:{userIndex:0,memory:{summaryText:'旧摘要',summaryThroughRound:3,entries:[{id:'manual',content:'手动记忆'}]}}};
 const c=vm.createContext({state:{char:0,users:[{}]},chars:[role],window:{IrisLifeMemory:M},lifeSlot:()=>slot,messages:()=>thread,defaultOnlineMemory:{},toast(){}});
 vm.runInContext(app.slice(app.indexOf('function invalidateDeletedContentFromMemory('),app.indexOf('function removeMessagesByIndices(')),c);return{c,slot,thread,role};
}
test('editing only a later source retains the unaffected earlier summary archives',()=>{
 const f=fixture();f.thread[5].text='修正最后一句';f.c.invalidateDeletedContentFromMemory();
 assert.deepEqual(f.slot.archives.map(entry=>entry.id),['first','second']);assert.equal(f.slot.summaryState.summaryText,undefined);assert.equal(f.role.chatSettings.memory.summaryText,'');assert.equal(f.role.chatSettings.memory.entries.length,1);
});
test('deleting an old source still invalidates all summaries that depended on it',()=>{
 const f=fixture();f.thread.splice(0,1);f.c.invalidateDeletedContentFromMemory();assert.equal(f.slot.archives.length,0);
});
test('editing a newly added message does not erase any earlier summaries',()=>{
 const f=fixture();f.thread.push({mine:true,text:'新消息',createdAt:7});f.thread.at(-1).text='修改新消息';f.c.invalidateDeletedContentFromMemory();assert.equal(f.slot.archives.length,3);
});
