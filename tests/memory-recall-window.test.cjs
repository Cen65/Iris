const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),M=require('../scripts/life-memory.js');
const app=fs.readFileSync(require.resolve('../scripts/app.js'),'utf8');
test('short term memory counts configured rounds rather than 36 bubbles',()=>{
 const c=vm.createContext({});vm.runInContext(app.slice(app.indexOf('function onlineRecentMessageCount('),app.indexOf('function roleDisplayName(')),c);
 const thread=Array.from({length:60},()=>[{mine:true},{mine:false},{mine:false},{mine:false}]).flat();
 assert.equal(c.onlineRecentMessageCount(thread,{enabled:true,shortTermRounds:40}),160);
 assert.equal(c.onlineRecentMessageCount(thread,{enabled:true,shortTermRounds:5}),20);
 assert.equal(c.onlineRecentMessageCount(thread,{enabled:false}),36);
});
test('local recall finds an old fact without fabricating unrelated evidence',()=>{
 const docs=[{id:'old',text:'用户不吃香菜，点餐要避开香菜'},{id:'new',text:'喜欢蓝色'}];
 assert.equal(M.recallText(docs,'还记得我吃不吃香菜吗',3)[0].id,'old');assert.deepEqual(M.recallText(docs,'火星探测任务',3),[]);
});
test('without vector API the sixth memory and valid history remain readable and pair isolated',async()=>{
 const entries=Array.from({length:5},(_,index)=>({id:'new-'+index,scope:'online',content:'日常闲聊'}));entries.push({id:'older',scope:'online',userId:'a',content:'不吃香菜'},{id:'foreign',scope:'online',userId:'b',content:'香菜是最喜欢的食物'});
 const archives=[{id:'history',content:'生日去杭州旅行'},{id:'latest',content:'最新摘要'}],slot={archives},before=JSON.stringify(entries);
 const c=vm.createContext({window:{IrisLifeMemory:M},state:{settings:{}},lifeSlot:()=>slot,lifeUserKey:user=>user.id,save(){},vectorErrorShownAt:0,toast(){}});
 vm.runInContext(app.slice(app.indexOf('async function vectorMemoryContext('),app.indexOf('function apiConnectionTabs(')),c);
 const role={chatSettings:{memory:{enabled:true,recentLongCount:5,entries}}};
 const result=await c.vectorMemoryContext(role,{id:'a'},[{mine:true,text:'香菜和杭州旅行'}]);assert.match(result,/不吃香菜/);assert.match(result,/杭州旅行/);assert.doesNotMatch(result,/最喜欢的食物/);assert.equal(JSON.stringify(entries),before);assert.equal(archives.length,2);
});

test('archive lookup indexes sources once and respects edited messages',async()=>{
 const rows=Array.from({length:1000},(_,i)=>({mine:true,text:'杭州旅行'+i,createdAt:i+1}));
 const ids=rows.map(M.sourceId),archives=Array.from({length:20},(_,i)=>({id:String(i),content:'杭州旅行',sourceIds:ids.slice()}));
 let calls=0;const slot={archives},c=vm.createContext({window:{IrisLifeMemory:{...M,sourceId:m=>{calls++;return M.sourceId(m)}}},state:{settings:{}},lifeSlot:()=>slot,lifeUserKey:()=>1,save(){},toast(){}});
 vm.runInContext(app.slice(app.indexOf('async function vectorMemoryContext('),app.indexOf('function apiConnectionTabs(')),c);
 const role={chatSettings:{memory:{enabled:true,semanticRecall:false}}};
 assert.match(await c.vectorMemoryContext(role,{},rows),/杭州旅行/);assert.equal(calls,1000);
 rows[0].text='改动';assert.equal(await c.vectorMemoryContext(role,{},rows),'');
});
