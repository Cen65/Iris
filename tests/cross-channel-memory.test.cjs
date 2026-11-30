const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(require.resolve('../scripts/app.js'),'utf8');
function setup(entries,enabled=true){
 const state={user:0,users:[{id:'user-a'},{id:'user-b'}],messages:{'0-1-chat':[{mine:true,text:'recent online'}]}};
 const context=vm.createContext({state,chars:[{name:'role',chatSettings:{memory:{enabled,entries}}}],lifeUserKey:user=>user?.id||'',smsThreadMessages:()=>[{mine:true,text:'recent SMS'}]});
 // Exercise the actual shared function without starting the application UI.
 vm.runInContext(app.slice(app.indexOf('function crossChannelMemoryContext('),app.indexOf('function smsMessageTime(')),context);
 return context;
}
test('SMS retains shared and matching music memories and excludes other users',()=>{
 const entries=[{scope:'online',title:'music-b',content:'matching',userId:'user-b'},{scope:'online',title:'music-a',content:'other',userId:'user-a'},{scope:'shared',title:'legacy',content:'shared'},{scope:'offline',title:'offline',userId:'user-b'}];
 const before=JSON.stringify(entries),context=setup(entries),result=context.crossChannelMemoryContext(0,1,'sms');
 assert.match(result,/music-b/);assert.match(result,/legacy/);assert.match(result,/recent online/);
 assert.doesNotMatch(result,/music-a|offline/);assert.equal(JSON.stringify(entries),before);
});
test('online context reads SMS after music memories have been saved',()=>{
 const context=setup([{scope:'online',userId:'user-b'}]);
 assert.match(context.crossChannelMemoryContext(0,1,'online'),/recent SMS/);
});
test('disabled memory, empty entries and a missing role remain safe',()=>{
 const context=setup([{scope:'online',title:'disabled',userId:'user-b'}],false);
 assert.doesNotMatch(context.crossChannelMemoryContext(0,1,'sms'),/disabled/);
 assert.match(setup([]).crossChannelMemoryContext(0,1,'sms'),/recent online/);
 assert.equal(context.crossChannelMemoryContext(99,1,'sms'),'');
});
