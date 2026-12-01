const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(require.resolve('../scripts/app.js'),'utf8');
function fixture(){
 const role={name:'原名',avatar:'old-role',chatSettings:{userIndex:0}},user={avatar:'original-user',id:'u1'},calls=[];
 const c={state:{users:[user,{id:'u2',avatar:'other'}],messages:{}},chars:[role],lifeUserKey:user=>user?.id||'',pendingReplyKeys:new Set(),scheduleChatReply:(...args)=>calls.push(args)};
 vm.createContext(c);vm.runInContext(app.slice(app.indexOf('function roleDisplayName('),app.indexOf('function parseRoleActions(')),c);
 const thread=[{mine:true,text:'我们用情侣头像吧',createdAt:1},{mine:true,type:'image',imageData:'data:image/png;base64,YQ==',createdAt:2}],scope={enabled:true,roleIndex:0,userIndex:0};
 c.state.messages['0-0-chat']=thread;return{c,role,user,thread,scope,calls};
}
test('avatar changes are staged, use only real user images and commit once',()=>{
 const {c,role,user,thread,scope}=fixture(),before=role.avatar;
 const action=c.parseAvatarAction({type:'change_avatar',imageId:'image-1'},thread,scope),message={avatarAction:action};
 assert.equal(role.avatar,before);c.commitRoleAvatarAction(role,user,thread,message);
 assert.equal(role.avatar,thread[1].imageData);assert.equal(message.avatarActionApplied,true);
 role.avatar='manual';c.commitRoleAvatarAction(role,user,thread,message);assert.equal(role.avatar,'manual');
 for(const imageId of ['image-0','image-999','https://example.invalid/a.png','javascript:alert(1)'])assert.equal(c.parseAvatarAction({type:'change_avatar',imageId},thread,scope),null);
 assert.equal(c.parseAvatarAction({type:'change_avatar',imageId:'image-1'},[{mine:false,type:'image',imageData:thread[1].imageData}],scope),null);
});
test('discarded, blocked, missing-image and non-private requests cannot change avatars',()=>{
 const {c,role,user,thread,scope}=fixture(),action={type:'change_avatar',imageId:'image-1'};
 for(const disabled of [{enabled:false},{...scope,ephemeral:true},{...scope,followUpOnly:true}])assert.equal(c.parseAvatarAction(action,thread,disabled),null);
 const staged=c.parseAvatarAction(action,thread,scope);
 c.commitRoleAvatarAction(role,user,thread,{avatarAction:staged,deliveryFailed:true});assert.equal(role.avatar,'old-role');
 thread.splice(1,1);c.commitRoleAvatarAction(role,user,thread,{avatarAction:staged});assert.equal(role.avatar,'old-role');
});
test('couple agreement requires user evidence and avatar changes notify only the bound pair',()=>{
 const {c,role,user,thread,scope,calls}=fixture();
 assert.equal(c.parseAvatarAction({type:'couple_avatar',enabled:true,userQuote:'不存在的情侣头像约定'},thread,scope),null);
 const action=c.parseAvatarAction({type:'couple_avatar',enabled:true,userQuote:thread[0].text},thread,scope);
 c.commitRoleAvatarAction(role,user,thread,{avatarAction:action});c.notifyCoupleAvatarChanges();assert.equal(calls.length,0);
 c.state.users[1].avatar='changed-other';c.notifyCoupleAvatarChanges();assert.equal(calls.length,0);
 user.avatar='changed-user';c.notifyCoupleAvatarChanges();assert.equal(calls.length,1);assert.match(thread.at(-1).text,/更换了头像/);
 c.notifyCoupleAvatarChanges();assert.equal(calls.length,1);assert.match(c.roleAvatarPrompt(role,user,thread),/用户已换掉/);
 assert.equal(c.parseAvatarAction({type:'couple_avatar',enabled:true,userQuote:thread.at(-1).text},thread,scope),null);
 assert.equal(c.parseAvatarAction({type:'couple_avatar',enabled:true,userQuote:thread[0].text},thread,scope),null);
 user.avatar='original-user';c.notifyCoupleAvatarChanges();assert.equal(calls.length,2);assert.match(thread.at(-1).text,/重新换回/);
 c.commitRoleAvatarAction(role,user,thread,{avatarAction:{kind:'couple',enabled:false}});user.avatar='new';c.notifyCoupleAvatarChanges();assert.equal(calls.length,2);
});
test('remarks are display-only and blank remarks fall back to the real name',()=>{
 const {c,role}=fixture();role.remark='  我的备注  ';assert.equal(c.roleDisplayName(role),'我的备注');assert.equal(role.name,'原名');role.remark=' ';assert.equal(c.roleDisplayName(role),'原名');
});
test('a role that already replaced its own couple avatar no longer reacts as a paired role',()=>{
 const {c,role,user,thread,calls}=fixture();c.commitRoleAvatarAction(role,user,thread,{avatarAction:{kind:'couple',enabled:true}});
 role.avatar='new-role';user.avatar='new-user';c.notifyCoupleAvatarChanges();assert.equal(calls.length,0);assert.doesNotMatch(c.roleAvatarPrompt(role,user,thread),/双方曾同意/);
});
