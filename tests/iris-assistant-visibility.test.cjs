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
const assistant={builtinRole:'iris-assistant',chatSettings:{userIndex:0}};
const user={name:'虚构面具'};
const message=text=>({mine:true,text,createdAt:1});
const assistantText='虚构的助手历史';
const localSnapshot=w=>JSON.parse(w.eval('JSON.stringify(state)'));
function openAssistantSettings(w){
 w.openSettings();
 w.document.querySelector('[data-system-tab="assistant"],[data-settings-route="assistant"]').click();
 return w.document.querySelector('[data-iris-assistant-visible]');
}
const button=(w,selector)=>w.document.querySelector(selector);
test('roster hide survives restart, keeps indexes and restores the same assistant conversation from global settings',{skip:!JSDOM},async()=>{
 const f=boot({char:1,user:0,users:[user],characters:[{name:'虚构甲'},assistant,{name:'虚构乙'}],messages:{'1-0-chat':[message(assistantText)],'2-0-chat':[message('乙的旧聊天')]},irisWelcomeChoice:'needed',irisGuideOrbHidden:false,settings:{}});
 let h;
 try{
  const {w}=f;
  w.openCharacters();
  assert.deepEqual([...w.document.querySelectorAll('[data-role]')].map(el=>el.dataset.role),['0','1','2']);
  button(w,'[data-hide-iris-assistant]').click();
  await flush();
  assert.deepEqual([...w.document.querySelectorAll('[data-role]')].map(el=>el.dataset.role),['0','2']);
  assert.equal(w.eval('state.char'),0);
  assert.equal(w.eval('chars.length'),3);
  assert.equal(w.eval('state.messages["1-0-chat"][0].text'),assistantText);
  assert.equal(w.eval('state.messages["2-0-chat"][0].text'),'乙的旧聊天');
  assert.equal(button(w,'.iris-guide-widget').hidden,true);
  assert.equal(button(w,'.iris-welcome-message'),null);
  assert.equal(f.snapshots.at(-1).settings.irisAssistantHidden,true);
  h=boot(f.snapshots.at(-1));
  const r=h.w;
  r.openCharacters();
  assert.equal(button(r,'[data-role="1"]'),null);
  // Deleting an ordinary role keeps existing index remapping, including hidden assistant history.
  button(r,'[data-delete-role="0"]').click();await flush();
  assert.equal(r.eval('chars[0].builtinRole'),'iris-assistant');
  assert.equal(r.eval('state.messages["0-0-chat"][0].text'),assistantText);
  assert.equal(r.eval('state.messages["1-0-chat"][0].text'),'乙的旧聊天');
  assert.equal(button(r,'[data-role="0"]'),null);
  button(r,'#characterDialog .profile-close').click();
  const setting=openAssistantSettings(r);
  assert.equal(setting.checked,false);
  setting.click();await flush();
  assert.equal(h.snapshots.at(-1).settings.irisAssistantHidden,false);
  r.openCharacters();button(r,'[data-role="0"]').click();button(r,'#openAssistantChat').click();await flush();
  assert.equal(r.eval('state.char'),0);
  assert.equal(r.eval('messages()[0].text'),assistantText);
  assert.match(button(r,'#conversation').textContent,/虚构的助手历史/);
  assert.deepEqual(f.errors,[]);assert.deepEqual(h.errors,[]);
 }finally{await flush();h?.w.close();f.w.close()}
});
test('hiding the only assistant leaves an empty roster and still allows restoring from Ningguang settings',{skip:!JSDOM},async()=>{
 const f=boot({char:0,user:0,users:[user],characters:[assistant],messages:{'0-0-chat':[message(assistantText)]},settings:{settingsAppearance:'apple'}});
 let h;
 try{
  const {w}=f;
  const setting=openAssistantSettings(w);
  assert.equal(setting.checked,true);
  setting.click();await flush();
  assert.equal(w.eval('state.char'),-1);
  w.openCharacters();assert.equal(button(w,'.empty-characters')?.textContent.includes('还没有角色'),true);
  assert.equal(localSnapshot(w).messages['0-0-chat'][0].text,assistantText);
  h=boot(f.snapshots.at(-1));
  assert.equal(h.w.eval('state.char'),-1);
  const restore=openAssistantSettings(h.w);assert.equal(restore.checked,false);restore.click();await flush();
  h.w.openCharacters();assert.ok(button(h.w,'[data-role="0"]'));
  assert.deepEqual(f.errors,[]);assert.deepEqual(h.errors,[]);
 }finally{await flush();h?.w.close();f.w.close()}
});
