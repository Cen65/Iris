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

function sourceBetween(start,end){
 const from=app.indexOf(start),to=app.indexOf(end,from+start.length);
 assert.ok(from>=0&&to>from,`Missing app source between ${start} and ${end}`);
 return app.slice(from,to);
}
function personaRequests(){
 const users=[{name:'Persona A',irisLifeMemoryId:'user-a'},{name:'Persona B',irisLifeMemoryId:'user-b'}];
 const online=(text)=>[{mine:true,text}];
 const roleSettings={userIndex:1,more:{timeAwarenessEnabled:false},memory:{
  enabled:true,recentLongCount:2,summaryText:'SUMMARY_A',summaryUserId:'user-a',
  entries:[
   {scope:'online',owner:'shared',userId:'user-a',title:'ENTRY_A'},
   {scope:'online',userId:'user-b',title:'ENTRY_B'},
   {scope:'shared',title:'ENTRY_SHARED'},
   {scope:'offline',userId:'user-b',title:'ENTRY_OFFLINE'},
  ],
 },lifeMemory:{'user-a':{summaryState:{summaryText:'SUMMARY_A'}},'user-b':{summaryState:{summaryText:'SUMMARY_B'}}}};
 const role={name:'Fixture role',phoneNumber:'fixture-number',chatSettings:roleSettings};
 const state={user:0,users,invitations:{},messages:{'0-0-chat':online('ONLINE_A'),'0-1-chat':online('ONLINE_B')}};
 const smsThreads=[online('SMS_A'),online('SMS_B')],requests=[];
 const stubFetch=async(url,{body})=>{
  assert.equal(url,'https://fixture.invalid/chat/completions');
  requests.push(JSON.parse(body));
  return {ok:true,json:async()=>({choices:[{message:{content:'fixture'}}]})};
 };
 const api={url:'https://fixture.invalid',key:'fixture'};
 const empty=()=>'',noop=()=>{};
 const context=vm.createContext({
  state,chars:[role],window:{IrisLifeMemory:{normalize:slot=>slot}},localTimezone:'UTC',reflectionPanelInstructions:'',
  smsThreadMessages:(_roleIndex,userIndex)=>smsThreads[userIndex],
  apiConfigForFeature:()=>api,apiModelForFeature:()=> 'fixture-model',apiTemperatureOptions:()=>({}),
  fetch:stubFetch,nativeApiFetch:stubFetch,readChatCompletion:async()=> 'fixture',
  characterTransferCurrency:()=> 'CNY',characterResidence:empty,worldBookPromptValues:()=>({}),
  enabledRoleStickers:()=>[],invitationRoleId:empty,incomingVideoInstruction:empty,
  zonedDateTime:empty,onlineTravelInvitationContext:empty,ifDreamContext:empty,marketChatContext:empty,
  hasDedicatedReflectionApi:()=>false,lifeFollowUpInstruction:empty,
  smsMessagePayload:()=>[{text:'fixture'}],save:noop,activeFeaturePage:null,showSmsNotification:noop,
  replyTypingDuration:()=>0,setTimeout:callback=>callback(),
 });
 vm.runInContext([
  sourceBetween('function lifeUserKey(','function lifeSources('),
  sourceBetween('function roleDisplayName(','function parseRoleActions('),
  sourceBetween('function crossChannelMemoryContext(','function smsMessageTime('),
  sourceBetween('async function requestSmsRoleReply(','function sendBlockedProactiveSms('),
  sourceBetween('function buildOnlineSystemPrompt(','function inspectOfflineParagraphPreviews('),
  sourceBetween('async function requestConfiguredChatCompletion(','let chatTravelCityCatalog='),
 ].join('\n'),context);
 return {roleSettings,async sms(){
  await context.requestSmsRoleReply({roleIndex:0,userIndex:1});
  return requests.at(-1).messages.map(message=>message.content).join('\n');
 },async online(){
  const prompt=context.buildOnlineSystemPrompt({character:role,bound:users[1],roleSettings,thread:[]});
  await context.requestConfiguredChatCompletion(api,'fixture-model',prompt);
  return requests.at(-1).messages[0].content;
 }};
}

test('SMS request uses the bound persona summary, not the active persona mirror',async()=>{
 const fixture=personaRequests(),prompt=await fixture.sms();
 assert.match(prompt,/SUMMARY_B/);
 assert.match(prompt,/ENTRY_B/);
 assert.match(prompt,/ENTRY_SHARED/);
 assert.match(prompt,/ONLINE_B/);
 assert.doesNotMatch(prompt,/SUMMARY_A|ENTRY_A|ENTRY_OFFLINE|ONLINE_A|SMS_A/);
});

test('online request filters by persona before the entry limit',async()=>{
 const fixture=personaRequests(),prompt=await fixture.online();
 assert.match(prompt,/SUMMARY_B/);
 assert.match(prompt,/ENTRY_B/);
 assert.match(prompt,/ENTRY_SHARED/);
 assert.match(prompt,/SMS_B/);
 assert.doesNotMatch(prompt,/SUMMARY_A|ENTRY_A|ENTRY_OFFLINE|SMS_A/);
});

test('online request uses the explicit conversation persona even after the role binding changes',async()=>{
 const fixture=personaRequests();
 fixture.roleSettings.userIndex=0;
 const prompt=await fixture.online();
 assert.match(prompt,/SUMMARY_B/);
 assert.match(prompt,/ENTRY_B/);
 assert.match(prompt,/SMS_B/);
 assert.doesNotMatch(prompt,/SUMMARY_A|ENTRY_A|SMS_A/);
});

test('both requests ignore a foreign or unowned mirror even with an error-only pair',async()=>{
 const fixture=personaRequests();
 fixture.roleSettings.lifeMemory['user-b'].summaryState={summaryError:'fixture'};
 for(const owner of ['user-a',undefined]){
  fixture.roleSettings.memory.summaryUserId=owner;
  for(const prompt of [await fixture.sms(),await fixture.online()])assert.doesNotMatch(prompt,/SUMMARY_A/);
 }
});

test('both requests retain an owned legacy summary, but not after explicit clear or disable',async()=>{
 const fixture=personaRequests(),settings=fixture.roleSettings;
 settings.memory.summaryUserId='user-b';
 settings.memory.summaryText='LEGACY_B';
 delete settings.lifeMemory['user-b'];
 for(const prompt of [await fixture.sms(),await fixture.online()])assert.match(prompt,/LEGACY_B/);
 settings.lifeMemory['user-b']={summaryState:{summaryText:''}};
 for(const prompt of [await fixture.sms(),await fixture.online()])assert.doesNotMatch(prompt,/LEGACY_B/);
 settings.lifeMemory['user-b'].summaryState.summaryText='SUMMARY_B';
 settings.memory.enabled=false;
 for(const prompt of [await fixture.sms(),await fixture.online()])assert.doesNotMatch(prompt,/SUMMARY_B|LEGACY_B|ENTRY_/);
});
