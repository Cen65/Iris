const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
let JSDOM,VirtualConsole;try{({JSDOM,VirtualConsole}=require('./helpers/jsdom.cjs'))}catch{}
const root=path.join(__dirname,'..');
const flush=async()=>{for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve))};
function boot(saved,fetcher){
 const errors=[],snapshots=[],html=fs.readFileSync(path.join(root,'index.html'),'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''),console=new VirtualConsole();
 const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/',pretendToBeVisual:true,virtualConsole:console,beforeParse(w){
  w.IRIS_BOOT_STATE=saved;w.IRIS_STYLES_READY=Promise.resolve();w.fetch=async(url,...args)=>String(url).startsWith('assets/earth-cities.json')?{ok:true,json:async()=>JSON.parse(fs.readFileSync(path.join(root,'assets/earth-cities.json'),'utf8'))}:(fetcher||async function(){throw Error('no external network in local integration test')})(url,...args);w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});w.confirm=()=>true;w.scrollTo=()=>{};
  w.HTMLElement.prototype.scrollTo=function(){};
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
  w.IrisStorage={mode:'test',save:async value=>snapshots.push(JSON.parse(JSON.stringify(value)))};
  w.addEventListener('error',event=>errors.push(event.error?.stack||event.message));
 }});
 const scripts=JSON.parse(fs.readFileSync(path.join(root,'scripts/storage-bootstrap.js'),'utf8').match(/const scripts = (\[[^\n]+\]);/)[1].replace(/'/g,'"'));
 for(const file of scripts){const tag=dom.window.document.createElement('script');Object.defineProperty(tag,'src',{value:'http://localhost/'+file});tag.textContent=fs.readFileSync(path.join(root,file),'utf8');dom.window.document.body.append(tag)}
 return{dom,w:dom.window,errors,snapshots};
}
test('193-round memory page can retry and display a real saved summary after reflection updates',{skip:!JSDOM},async()=>{
 let finish;const f=boot({char:0,user:0,users:[{name:'用户'}],characters:[{name:'角色',chatSettings:{userIndex:0}}],messages:{},settings:{}},async url=>{assert.equal(url,'https://summary.invalid/v1/chat/completions');return new Promise(resolve=>finish=()=>resolve({ok:true,json:async()=>({choices:[{message:{content:'这是一份已保存的长期记忆摘要'}}]})}))}),w=f.w;
 try{
  w.eval(`state.messages[key()]=Array.from({length:386},(_,index)=>({mine:index%2===0,text:'原文'+index,createdAt:index+1}));apiConfigForFeature=()=>({url:'https://summary.invalid/v1',key:'fixture',model:'summary'});apiModelForFeature=()=> 'summary';openModeSettings();onlineSettingsTab='memory';refreshSettings();`);
  assert.match(w.document.querySelector('.memory-summary-card').textContent,/193 \/ 10/);
  w.document.querySelector('[data-memory-summarize]').click();await flush();assert.equal(w.document.querySelector('[data-memory-summarize]').disabled,true);
  w.eval(`messages()[1].reflection={thought:'迟到的心声'};messages().push({mine:true,text:'新消息',createdAt:387})`);finish();await flush();
  assert.match(w.document.querySelector('.memory-summary-card').textContent,/已整理 193 轮/);assert.match(w.document.querySelector('.memory-summary-card').textContent,/已保存的长期记忆摘要/);
  assert.match(f.snapshots.at(-1).characters[0].chatSettings.memory.summaryText,/长期记忆摘要/);assert.deepEqual(f.errors,[]);
  w.document.querySelector('.memory-settings-fold').open=true;
  w.document.querySelector('[data-memory-history]').click();
  assert.match(w.document.querySelector('#onlineMemoryHistory .memory-history-item p').textContent,/已保存的长期记忆摘要/);
 }finally{await flush();w.close()}
});

test('role remarks persist in the editor, roster and private chat title',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[{name:'用户'}],characters:[{name:'角色本名',chatSettings:{userIndex:0}}],messages:{},settings:{}}),w=f.w;
 try{
  w.openCharacters();w.document.querySelector('[data-role="0"]').click();
  const field=w.document.querySelector('[name="remark"]');field.value='我的备注';field.dispatchEvent(new w.Event('input',{bubbles:true}));w.document.querySelector('#saveCharacterOnly').click();
  assert.equal(w.eval('chars[0].name'),'角色本名');assert.equal(w.eval('chars[0].remark'),'我的备注');assert.match(w.document.querySelector('#chatTitle').textContent,/我的备注/);
  w.document.querySelector('#characterBack').click();assert.match(w.document.querySelector('.roster-name').textContent,/我的备注/);
  assert.deepEqual(f.errors,[]);
 }finally{await flush();w.close()}
});

test('saving a changed couple avatar records one factual event for the bound role',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[{name:'用户',avatar:'old-user'}],characters:[{name:'角色',avatar:'old-role',chatSettings:{userIndex:0}}],messages:{},settings:{}}),w=f.w;
 try{
  w.eval(`const user=state.users[0];commitRoleAvatarAction(chars[0],user,[],{avatarAction:{kind:'couple',enabled:true}});window.avatarSchedules=0;scheduleChatReply=()=>window.avatarSchedules++;`);
  w.openProfiles();w.eval(`profilePage=0;drawProfile();profileDrafts[0].avatar='new-user'`);w.document.querySelector('#saveProfileOnly').click();
  assert.ok(w.avatarSchedules>0);assert.match(w.eval('messages().at(-1).text'),/更换了头像/);assert.match(w.eval('roleAvatarPrompt(chars[0],state.users[0],messages())'),/用户已换掉/);
  assert.equal(w.eval('messages().filter(message=>message.type==="avatar-event").length'),1);
  w.document.querySelector('#saveProfileOnly').click();assert.equal(w.eval('messages().filter(message=>message.type==="avatar-event").length'),1);
  w.eval(`profileDrafts[0].avatar='third-user'`);w.document.querySelector('#profileForm').requestSubmit();assert.equal(w.eval('messages().filter(message=>message.type==="avatar-event").length'),2);assert.deepEqual(f.errors,[]);
 }finally{await flush();w.close()}
});

test('a deferred avatar action changes the real role only when its reply is delivered',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[{name:'用户',avatar:'user'}],characters:[{name:'角色',avatar:'before',chatSettings:{userIndex:0}}],messages:{},settings:{}}),w=f.w;
 try{
  w.eval(`state.messages[key()]=[{mine:true,type:'image',imageData:'data:image/png;base64,YQ==',createdAt:1}];pendingReplyKeys.add(key());
   window.avatarTimers=[];const nativeTimer=window.setTimeout;window.setTimeout=(fn,delay,...args)=>{if(delay===0||delay===3000){avatarTimers.push(fn);return 90000+avatarTimers.length}return nativeTimer(fn,delay,...args)};
   sendOnlineMessage=async({thread})=>{const parsed=parseRoleActions('[[IRIS_ACTION {"type":"change_avatar","imageId":"image-0"}]]',thread,[],{},{enabled:true,roleIndex:0,userIndex:0});thread.push({mine:false,text:'换好了'},...parsed.actions);return true};
   maybeSummarizeOnlineMemory=async()=>{};syncChatTravelMap=async()=>{};scheduleChatReply();`);
  w.avatarTimers.shift()();await flush();assert.equal(w.eval('chars[0].avatar'),'before');
  w.avatarTimers.shift()();await flush();assert.equal(w.eval('chars[0].avatar'),'data:image/png;base64,YQ==');
  assert.equal(f.snapshots.at(-1).characters[0].avatar,'data:image/png;base64,YQ==');assert.deepEqual(f.errors,[]);
 }finally{await flush();w.close()}
});

test('online replies show typing immediately and deliver bubbles at fixed three-second intervals',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[{name:'用户'}],characters:[{name:'甲'}],messages:{},settings:{}});
 try{
  f.w.eval(`state.messages[key()]=[{mine:true,text:'你好'}];pendingReplyKeys.add(key());
   window.replyTestTimers=[];window.replyTestNativeTimeout=window.setTimeout;
   window.setTimeout=(fn,delay,...args)=>{if(delay===0||delay===3000){replyTestTimers.push({fn,delay});return 90000+replyTestTimers.length}return replyTestNativeTimeout(fn,delay,...args)};
   sendOnlineMessage=({thread,deferEnrichment})=>new Promise(resolve=>{window.finishReplyTest=()=>{const replies=[{mine:false,text:'第一条'},{mine:false,text:'第二条消息稍长一些，也保持三秒'}];thread.push(...replies);deferEnrichment(()=>new Promise(done=>{window.finishEnrichmentTest=()=>{replies[1].reflection={thought:'后台生成的心声'};done()}}));resolve(true)}});
   maybeSummarizeOnlineMemory=async()=>{};syncChatTravelMap=async()=>{};
   scheduleChatReply();`);
  assert.equal(f.w.replyTestTimers[0].delay,0);
  f.w.replyTestTimers.shift().fn();await flush();
  assert.ok(f.w.document.querySelector('.reply-typing-bubble'));
  assert.equal(f.w.eval('messages().length'),1);
  f.w.finishReplyTest();await flush();
  assert.equal(f.w.replyTestTimers[0].delay,3000);
  assert.equal(f.w.eval('messages().length'),2);
  assert.equal(f.w.eval('messages()[1].text'),'第一条');
  assert.ok(f.w.document.querySelector('.reply-typing-bubble'));
  assert.equal(f.w.replyTestTimers[0].delay,3000);
  f.w.replyTestTimers.shift().fn();await flush();
  assert.equal(f.w.eval('messages().length'),3);
  assert.equal(f.w.document.querySelector('.reply-typing-bubble'),null);
  assert.equal(typeof f.w.finishEnrichmentTest,'function');f.w.finishEnrichmentTest();await flush();
  assert.equal(f.w.eval('messages()[2].reflection.thought'),'后台生成的心声');
  assert.equal(f.w.eval('messages()[0].replyVersions[0][1].reflection.thought'),'后台生成的心声');
  assert.deepEqual(f.errors,[]);
 }finally{f.w.close()}
});

test('remembered summary history opens read-only, newest first, for a single role and mask',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[{name:'面具 A',irisLifeMemoryId:'mask-a'},{name:'面具 B',irisLifeMemoryId:'mask-b'}],characters:[{name:'角色 A',chatSettings:{userIndex:0}},{name:'角色 B',chatSettings:{userIndex:0}}],messages:{},settings:{}}),w=f.w;
 try{
  w.eval(`const a={createdAt:1,mine:true,text:'虚构原话'};
   state.messages['0-0-chat']=[a];
   const fromA=window.IrisLifeMemory.sourceId(a);
   chars[0].chatSettings.lifeMemory={
    'mask-a':{archives:[{content:'较早摘要',createdAt:1000},{content:'已删聊天来源',createdAt:2000,sourceIds:['gone']},{content:'欧坤表示 OK <strong>纯文字</strong>',createdAt:3000,sourceIds:[fromA]}]},
    'mask-b':{archives:[{content:'另一面具摘要',createdAt:4000}]}
   };
   chars[1].chatSettings.lifeMemory={'mask-a':{archives:[{content:'另一角色摘要',createdAt:5000}]}};
   openModeSettings();onlineSettingsTab='memory';refreshSettings();`);
  const button=()=>w.document.querySelector('[data-memory-history]'),region=()=>w.document.querySelector('#onlineMemoryHistory');
  w.document.querySelector('.memory-settings-fold').open=true;
  assert.equal(button().nextElementSibling.hasAttribute('data-memory-save'),true);
  assert.equal(region().hidden,true);
  await flush();const saves=f.snapshots.length;
  button().click();await flush();
  assert.equal(button().getAttribute('aria-expanded'),'true');
  assert.equal(region().hidden,false);
  assert.deepEqual(Array.from(region().querySelectorAll('.memory-history-item > p'),p=>p.textContent),['欧坤表示 OK <strong>纯文字</strong>','较早摘要']);
  assert.equal(region().querySelector('details p strong'),null);
  assert.equal(region().querySelector('details').open,false);
  region().querySelector('details').open=true;
  assert.equal(f.snapshots.length,saves);
  button().click();assert.equal(region().hidden,true);assert.equal(region().textContent,'');
  w.eval("chars[0].chatSettings.userIndex=1;state.user=1;refreshSettings()");
  w.document.querySelector('.memory-settings-fold').open=true;
  button().click();
  assert.match(region().textContent,/另一面具摘要/);
  assert.doesNotMatch(region().textContent,/欧坤|另一角色摘要/);
  w.eval("state.char=1;state.user=0;refreshSettings()");
  w.document.querySelector('.memory-settings-fold').open=true;
  button().click();
  assert.match(region().textContent,/另一角色摘要/);
  w.eval("chars[1].chatSettings.lifeMemory['mask-a'].archives=[];refreshSettings()");
  w.document.querySelector('.memory-settings-fold').open=true;
  button().click();
  assert.match(region().textContent,/还没有线上摘要存档/);
  assert.deepEqual(f.errors,[]);
 }finally{await flush();w.close()}
});

test('long chat pages keep absolute indices, let users return to latest and never edit old text',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[{name:'用户'}],characters:[{name:'角色',chatSettings:{userIndex:0}}],messages:{},settings:{}}),w=f.w;
 try{
  const rows=Array.from({length:1000},(_,i)=>({text:'msg-'+i,mine:i%2===0,createdAt:1000+i}));
  w.rows=rows;const original=JSON.stringify(rows);w.eval('state.messages[key()]=rows;render()');
  const box=w.document.querySelector('#conversation'),indices=()=>Array.from(box.querySelectorAll('.message[data-message-index]'),el=>+el.dataset.messageIndex);
  assert.equal(indices()[0],940);assert.equal(indices().at(-1),999);
  Object.defineProperties(box,{clientHeight:{value:600},scrollHeight:{value:4000}});
  const request=w.requestAnimationFrame,frames=[];
  w.requestAnimationFrame=cb=>frames.push(cb);
  box.scrollTop=0;box.dispatchEvent(new w.Event('scroll'));
  w.requestAnimationFrame=request;frames.forEach(cb=>cb(0));
  assert.equal(indices()[0],890);
  for(let i=0;i<4;i++)box.querySelector('[data-chat-load-earlier]').click();
  assert.equal(indices()[0],690);assert.ok(indices().length<=120);
  box.querySelector('[data-chat-load-newer]').click();assert.equal(indices()[0],740);
  box.querySelector('[data-chat-latest]').click();assert.equal(indices().at(-1),999);
  assert.equal(JSON.stringify(rows),original);assert.deepEqual(f.errors,[]);
 }finally{await flush();w.close()}
});

test('local backup shows migration actions only when available and cancellation leaves data untouched',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[{name:'用户'}],characters:[{name:'角色',chatSettings:{userIndex:0}}],messages:{},settings:{}}),w=f.w;
 try{
  let restores=0;
  w.IrisStorage.recoveryInfo=async()=>({time:Date.now(),undo:true});
  w.IrisStorage.restoreMigration=async()=>{restores++};
  w.IrisSettingsAppearance.confirm=async()=>false;
  w.eval("openSettings();systemSettingsTab='storage';storageConnectionTab='local';refreshSettings()");
  await flush();
  const buttons=[...w.document.querySelectorAll('#chatRecoveryActions button')];
  assert.deepEqual(buttons.map(x=>x.textContent),['恢复升级前的数据','撤销上次恢复']);
  await buttons[0].onclick();assert.equal(restores,0);
  w.IrisStorage.recoveryInfo=async()=>null;w.eval('refreshSettings()');await flush();
  assert.equal(w.document.querySelectorAll('#chatRecoveryActions button').length,0);
  assert.deepEqual(f.errors,[]);
 }finally{await flush();w.close()}
});
