(() => {
  const query = (window.IRIS_RELEASE ? `?iris-release=${encodeURIComponent(window.IRIS_RELEASE)}` : '?v=6.0.0-r3') + '&ui=settings-refined-r141' + (window.location?.protocol === 'file:' ? '&iris-local=' + Date.now() : '');
  const legacyKey = 'iris-v1';
  const databaseName = 'iris-local-data';
  const storeName = 'app-state';
  const scripts = ['scripts/distribution.js', 'scripts/media-storage.js', 'scripts/beautify-import.js', 'scripts/task-center.js', 'scripts/iris-assistant-chat.js', 'scripts/assistant-guide.js', 'scripts/layout-diagnostics.js', 'scripts/mini-theater.js', 'scripts/role-invitations.js', 'scripts/forum-core.js', 'scripts/market-core.js', 'scripts/perfumery-core.js', 'scripts/reading-core.js', 'scripts/reading-search.js', 'scripts/reading-content.js', 'scripts/timeline-core.js', 'scripts/growth-core.js', 'scripts/growth.js', 'scripts/earth-core.js', 'scripts/earth.js', 'scripts/travel-journal.js', 'scripts/travel-place-search.js', 'scripts/travel-map.js', 'scripts/travel-currency.js', 'scripts/travel-billing.js', 'scripts/travel-booking.js', 'scripts/people-core.js', 'scripts/people.js', 'scripts/if-world.js', 'scripts/experiences.js', 'scripts/backup-core.js', 'scripts/github-archive.js', 'scripts/github-sync-core.js', 'scripts/github-sync.js', 'scripts/guide-content.js', 'scripts/life-memory.js', 'scripts/vendor/qrcode.js', 'scripts/vendor/qrcode-utf8.js', 'scripts/music-core.js', 'scripts/music-cloud.js', 'scripts/music.js', 'scripts/online-appearance.js', 'scripts/wallpaper-contrast.js', 'scripts/group-chat-core.js', 'scripts/group-chat-money.js', 'scripts/group-memory.js', 'scripts/novel-seeds-extra.js', 'scripts/novel-seeds.js', 'scripts/novel-core.js', 'scripts/novel-screen-core.js', 'scripts/novel-investment-core.js', 'scripts/novel-writing.js', 'scripts/proactive-events.js', 'scripts/background-contact.js', 'scripts/incoming-ringtone.js', 'scripts/category-language.js', 'scripts/self-deploy.js', 'scripts/settings-appearance.js', 'scripts/app.js', 'scripts/novel-screen.js', 'scripts/novel-studio.js', 'scripts/group-chat-settings.js', 'scripts/group-video.js', 'scripts/group-chat.js', 'scripts/forum.js', 'scripts/market.js', 'scripts/perfumery.js', 'scripts/reading-import.js', 'scripts/reading.js', 'scripts/profiles.js', 'scripts/importers.js', 'scripts/characters.js'];

  // Fetch the application bundle while IndexedDB is opening so storage latency
  // does not delay the start of every script request.
  for (const src of scripts) {
    const preload = document.createElement('link');
    preload.rel = 'preload';
    preload.as = 'script';
    preload.href = `${src}${query}`;
    document.head.append(preload);
  }

  const readLegacyState = () => {
    try {
      const value = localStorage.getItem(legacyKey);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      throw new Error('备用数据无法读取，已停止启动以保护原数据。');
    }
  };

  const openDatabase = () => new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    let blocked=false;
    const request = indexedDB.open(databaseName, 3);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) {
        request.result.createObjectStore(storeName);
      }
    };
    request.onsuccess = () => {const database=request.result;if(blocked){database.close();return}database.onversionchange=()=>database.close();resolve(database)};
    request.onerror = () => reject(request.error || new Error('Could not open IndexedDB'));
    request.onblocked = () => {blocked=true;reject(Object.assign(new Error('请关闭同一地址的其他 Iris 旧页面，再重试打开。原有资料未被改动。'),{storageBlocked:true}))};
  });

  const requestValue = request => new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });

  const mediaWritten=new Set();let mediaStats=null;
  const hydrate=async(database,value)=>{
    if(value?.format!=='iris-local-media')return value;
    if(!window.IrisMediaStorage)throw new Error('图片存储模块未加载，已停止读取以保护数据。');
    const data=await window.IrisMediaStorage.unpack(value,async id=>{const record=await requestValue(database.transaction(storeName,'readonly').objectStore(storeName).get('media:'+id));mediaWritten.add(id);return record?.source});
    mediaStats=value.stats||null;return data;
  };
  const writeState = async(database,state,key='main')=>{
    const packed=window.IrisMediaStorage?await window.IrisMediaStorage.pack(state):{value:state,assets:new Map(),stats:null};
    await new Promise((resolve,reject)=>{const transaction=database.transaction(storeName,'readwrite'),store=transaction.objectStore(storeName);
      if(key==='main'){
        const check=store.get('chat-generation');
        check.onsuccess=()=>{if(check.result!=null)transaction.abort()};
      }
      for(const [id,source] of packed.assets)if(!mediaWritten.has(id))store.put({source},'media:'+id);store.put(packed.value,key);transaction.oncomplete=resolve;transaction.onerror=()=>reject(transaction.error||new Error('IndexedDB save failed'));transaction.onabort=()=>reject(transaction.error||new Error('IndexedDB save was aborted'))});
    for(const id of packed.assets.keys())mediaWritten.add(id);if(key==='main')mediaStats=packed.stats;
  };

  const cloneSnapshot = value => typeof window.structuredClone === 'function' ? window.structuredClone(value) : JSON.parse(JSON.stringify(value));
  // Keep immutable snapshots for queued writes. Only changed pages are cloned and packed.
  const pageSize=200, lazyThreads=new WeakMap();
  let committed=new Map(), pendingPages=new Map(), generation=null;
  const timing=Object.create(null);
  function record(name,start){
    const ms=performance.now()-start, row=timing[name]||={count:0,max:0};
    row.last=Math.round(ms*10)/10;row.max=Math.max(row.max,row.last);row.count++;
  }
  function equalValue(a,b,depth=0){
    if(Object.is(a,b))return true;
    if(!a||!b||typeof a!=='object'||typeof b!=='object'||depth>80)return false;
    if(Array.isArray(a)!==Array.isArray(b)||Array.isArray(a)&&a.length!==b.length)return false;
    if(!Array.isArray(a)&&Object.prototype.toString.call(a)!=='[object Object]')return false;
    const keys=Object.keys(a);
    return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equalValue(a[k],b[k],depth+1));
  }
  function capture(state){
    const started=performance.now(), pages=new Map(), threads=[], inline=Object.create(null);
    if(!state?.messages||Array.isArray(state.messages)||typeof state.messages!=='object')return {root:cloneSnapshot(state),pages,threads};
    for(const name of Object.keys(state.messages)){
      const lazy=lazyThreads.get(Object.getOwnPropertyDescriptor(state.messages,name).get);
      if(lazy){
        threads.push(lazy.meta);
        for(const id of lazy.meta.keys)pages.set(id,lazy.pages.get(id));
        continue;
      }
      const rows=state.messages[name];
      if(!Array.isArray(rows)||rows.length<pageSize){inline[name]=rows;continue}
      const keys=[];
      for(let start=0;start<rows.length;start+=pageSize){
        const id='chat-page:'+JSON.stringify([name,start]), part=rows.slice(start,start+pageSize);
        const old=pendingPages.get(id)||committed.get(id);
        pages.set(id,old&&equalValue(part,old.rows)?old:{rows:cloneSnapshot(part)});
        keys.push(id);
      }
      threads.push({name,keys,length:rows.length});
    }
    const root=cloneSnapshot({...state,messages:inline});
    pendingPages=pages;
    record('snapshot',started);
    return {root,pages,threads};
  }
  async function readMain(db,raw){
    if(raw?.format!=='iris-chat-pages'){
      return hydrate(db,raw);
    }
    const invalid=()=>{throw Error('聊天分块缺失或不完整，已停止加载并保留原数据。')};
    if(raw.version!==1||!Array.isArray(raw.threads)||!raw.generation||!raw.root)invalid();
    const root=await hydrate(db,raw.root),pages=new Map();
    if(!root.messages||typeof root.messages!=='object')invalid();
    const store=db.transaction(storeName,'readonly').objectStore(storeName);
    // A concurrent tab may have committed between reading the manifest and opening this transaction.
    const requests=[requestValue(store.get('chat-generation')).then(value=>{if(value!==raw.generation)invalid()})];
    for(const meta of raw.threads){
      if(typeof meta.name!=='string'||Object.hasOwn(root.messages,meta.name)||!Number.isSafeInteger(meta.length)||meta.length<pageSize||!Array.isArray(meta.keys)||meta.keys.length!==Math.ceil(meta.length/pageSize))invalid();
      meta.keys.forEach((id,i)=>{
        if(id!=='chat-page:'+JSON.stringify([meta.name,i*pageSize]))invalid();
        requests.push(requestValue(store.get(id)).then(async packed=>{
          const rows=await hydrate(db,packed);
          if(!Array.isArray(rows)||rows.length!==Math.min(pageSize,meta.length-i*pageSize))invalid();
          pages.set(id,{rows});
        }));
      });
      // Existing features expect synchronous arrays. Materialize a mutable thread on first use.
      const owner=root.messages;
      const assign=value=>Object.defineProperty(owner,meta.name,{enumerable:true,configurable:true,writable:true,value});
      const get=()=>{
        const rows=new Array(meta.length);
        meta.keys.forEach((id,i)=>{
          const part=cloneSnapshot(pages.get(id).rows);
          for(const k of Object.keys(part))rows[i*pageSize+Number(k)]=part[k];
        });
        assign(rows);return rows;
      };
      lazyThreads.set(get,{meta,pages});
      Object.defineProperty(root.messages,meta.name,{enumerable:true,configurable:true,get,set:assign});
    }
    await Promise.all(requests);
    generation=raw.generation;committed=pendingPages=pages;
    return root;
  }
  const originalKey='recovery-before-chat-pages',undoKey='recovery-before-chat-restore';
  let restoring=false;
  function progress(label){
    const panel=document.getElementById('irisBootScreen');
    if(!panel)return;
    let note=document.getElementById('chatMigrationStatus');
    if(!note){
      note=document.createElement('p');note.id='chatMigrationStatus';
      note.style.cssText='text-align:center;padding:16px;font-size:14px;line-height:1.8;white-space:pre-line';
      (panel.firstElementChild||panel).append(note);
    }
    note.textContent=label+'\n请保持页面打开，完成后会自动进入。';
  }
  function verifySnapshot(source,{root,pages,threads}){
    const reconstructed={...root,messages:{...root.messages}};
    for(const meta of threads){
      const rows=new Array(meta.length);
      meta.keys.forEach((id,i)=>{
        const part=pages.get(id).rows;
        for(const k of Object.keys(part))rows[i*pageSize+Number(k)]=part[k];
      });
      Object.defineProperty(reconstructed.messages,meta.name,{enumerable:true,value:rows});
    }
    if(!equalValue(source,reconstructed))throw Error('聊天内容、数量或归属校验失败，原数据已保留。');
  }
  async function writeMain(db,{root,pages,threads},options={}){
    const migrating=!generation&&threads.length>0;
    const verify=migrating||options.undo!==undefined;
    if(!threads.length&&!generation)return writeState(db,root);
    const started=performance.now(), assets=new Map(),updates=new Map();
    const pack=async value=>{
      if(!window.IrisMediaStorage)return value;
      const packed=await window.IrisMediaStorage.pack(value);
      if(verify&&packed.value?.format==='iris-local-media'){
        const restored=await window.IrisMediaStorage.unpack(packed.value,id=>packed.assets.get(id));
        if(!equalValue(value,restored))throw Error('图片与聊天内容校验失败，原数据已保留。');
      }
      for(const [id,data] of packed.assets)assets.set(id,data);
      return packed.value;
    };
    let done=0;
    for(const [id,page] of pages){
      if(page!==committed.get(id)||verify)updates.set(id,await pack(page.rows));
      if(migrating&&document.getElementById('irisBootScreen')&&!document.getElementById('irisBootScreen').classList.contains('is-ready')&&++done%10===0){
        progress('正在优化本地聊天记录（'+done+' / '+pages.size+'）');
        await new Promise(resolve=>setTimeout(resolve,0));
      }
    }
    const undo=options.undo===undefined?undefined:await pack(options.undo);
    if(migrating){progress('正在核对聊天内容与所属会话…');await new Promise(resolve=>setTimeout(resolve,16))}
    const next={format:'iris-chat-pages',version:1,generation:Date.now()+'-'+Math.random(),root:await pack(root),threads};
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
      let failure;
      tx.oncomplete=resolve;
      tx.onerror=tx.onabort=()=>reject(failure||tx.error||Error('聊天保存失败'));
      const check=store.get(generation?'chat-generation':'main');
      check.onsuccess=()=>{
        try{
          const previous=check.result;
          if((generation?previous:(previous?.generation??null))!==generation)throw Error('其他页面已更新聊天，请重新打开页面。');
          if(migrating&&options.previous!==undefined&&!equalValue(previous,options.previous))throw Error('迁移期间原数据已更新，请刷新重试。');
          const put=(value,key)=>{
            store.put(value,key);
            if(!verify)return;
            const read=store.get(key);
            read.onsuccess=()=>{
              if(!equalValue(value,read.result)){
                failure=Error('写入校验失败，已取消操作并保留原数据。');
                tx.abort();
              }
            };
          };
          if(migrating&&(previous!=null||options.original!=null)){
            put(options.original??previous,originalKey);
            put(Date.now(),'chat-migration-time');
          }
          if(undo!==undefined)put(undo,undoKey);
          for(const [id,data] of assets)if(!mediaWritten.has(id))put({source:data},'media:'+id);
          for(const [id,value] of updates)put(value,id);
          for(const id of committed.keys())if(!pages.has(id))store.delete(id);
          put(next.generation,'chat-generation');
          put(next,'main');
        }catch(error){failure=error;tx.abort()}
      };
    });
    for(const id of assets.keys())mediaWritten.add(id);
    mediaStats=next.root?.stats||null;
    generation=next.generation;committed=pages;
    record('write',started);
  }
  let saveTail = Promise.resolve(),scheduled;
  function drain(){
    const job=scheduled;
    if(!job)return;
    scheduled=null;
    try{job.api.save(job.state).then(job.resolve,job.reject)}catch(error){job.reject(error)}
  }
  const storageApi = (mode, write, recovery) => ({
    mode,
    // Coalesce only fire-and-forget calls in the same turn. Explicit saves stay barriers.
    saveSoon(state){
      if(restoring)return Promise.reject(Error('正在恢复，请稍后重试。'));
      if(!scheduled){
        let resolve,reject;
        const promise=new Promise((yes,no)=>{resolve=yes;reject=no});
        scheduled={api:this,state,resolve,reject,promise};
        queueMicrotask(drain);
      }
      scheduled.state=state;
      return scheduled.promise;
    },
    save(state) {
      if(restoring)return Promise.reject(Error("正在恢复，请稍后重试。"));
      drain();
      const snapshot = mode==='indexeddb'?capture(state):cloneSnapshot(state);
      const task = saveTail.catch(() => {}).then(() => write(snapshot));
      saveTail = task;
      return task;
    },
    flush: () => {drain();return saveTail},
    record, diagnostics:()=>cloneSnapshot(timing),
    mediaInfo:()=>mediaStats,
    saveRecovery(state) {
      drain();
      const snapshot = {createdAt:new Date().toISOString(),data:cloneSnapshot(state)};
      const task = saveTail.catch(() => {}).then(() => recovery.write(snapshot));
      saveTail = task;
      return task;
    },
    readBeforeMigration: recovery.before,
    recoveryInfo: recovery.info,
    restoreMigration: recovery.restore,
    readRecovery: () => saveTail.catch(() => {}).then(() => recovery.read())
  });
  const chooseRecovery = (primary, fallback) => new Promise(resolve => {
    const panel = document.getElementById('irisBootScreen') || document.body;
    panel.replaceChildren();
    const title = document.createElement('p');
    title.textContent = '发现两份不同的本地数据，请选择本次打开的版本。两份原始数据都会保留，不会自动合并或删除。';
    panel.append(title);
    for (const [label, value] of [['打开原数据库资料', primary], ['打开备用存储资料', fallback]]) {
      const button = document.createElement('button');button.textContent = label;
      button.onclick = () => { panel.replaceChildren(); resolve(value); };panel.append(button);
    }
    const download = document.createElement('button');download.textContent = '导出两份原始数据';
    download.onclick = () => { const url=URL.createObjectURL(new Blob([JSON.stringify({primary,fallback},null,2)],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download='iris-storage-recovery.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000); };panel.append(download);
  });
  const load = async () => {
    let database, readSucceeded = false;
    let fallback, fallbackError;
    try { fallback = readLegacyState(); } catch (error) { fallbackError = error; }
    try {
      database = await openDatabase();
      let saved = await requestValue(database.transaction(storeName, 'readonly').objectStore(storeName).get('main'));
      readSucceeded = true;
      const raw=saved;
      saved=await readMain(database,saved);
      const persistInitial=async value=>{
        const large=Object.values(value?.messages||{}).some(rows=>Array.isArray(rows)&&rows.length>=pageSize);
        if(!generation&&large){
          progress('正在优化本地聊天记录…');
          await new Promise(resolve=>setTimeout(resolve,16));
          const snapshot=capture(value);
          verifySnapshot(value,snapshot);
          await writeMain(database,snapshot,{previous:raw,original:value===fallback?fallback:raw});
        }else await writeMain(database,capture(value));
      };
      if (!saved && fallbackError) throw fallbackError;
      if (saved && fallback && JSON.stringify(saved) !== JSON.stringify(fallback)) {
        // Keep both originals in the same atomic database transaction before proceeding.
        const recoveryId = 'recovery-' + Date.now();
        await new Promise((resolve,reject) => {
          const tx=database.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
          store.put(saved,recoveryId+'-primary');store.put(fallback,recoveryId+'-fallback');
          tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||new Error('恢复副本保存失败'));
        });
        saved = await chooseRecovery(saved, fallback);
        await persistInitial(saved);
      } else if (!saved && fallback) {
        saved = fallback;
        await persistInitial(saved);
      }
      else if(saved&&!generation&&Object.values(saved.messages||{}).some(rows=>Array.isArray(rows)&&rows.length>=pageSize)){
        await persistInitial(saved);
      }
      // Only remove the legacy copy after a successful read/migration/recovery write.
      if (!fallbackError) try { localStorage.removeItem(legacyKey); } catch {}
      const readKey=key=>requestValue(database.transaction(storeName,'readonly').objectStore(storeName).get(key));
      window.IrisStorage = storageApi('indexeddb', value => writeMain(database, value), {
        info:async()=>{
          const time=await readKey('chat-migration-time');
          if(!time)return null;
          const store=database.transaction(storeName,'readonly').objectStore(storeName);
          return {time,undo:Boolean(await requestValue(store.getKey(undoKey)))};
        },
        restore:async(current,useUndo=false)=>{
          if(restoring)throw Error('正在恢复数据。');
          drain();
          restoring=true;
          try{
            const undo=cloneSnapshot(current);
            await saveTail.catch(()=>{});
            const target=await hydrate(database,await readKey(useUndo?undoKey:originalKey));
            if(!target||typeof target.messages!=='object'||!target.messages||Array.isArray(target.messages))throw Error('恢复副本不可用，当前数据未变动。');
            const snapshot=capture(target);
            verifySnapshot(target,snapshot);
            await writeMain(database,snapshot,{undo});
            // Do not let pending handlers write the pre-restore screen back before reload.
            database.close();
          }catch(error){restoring=false;throw error}
        },
        before: async()=>hydrate(database,await requestValue(database.transaction(storeName,'readonly').objectStore(storeName).get('recovery-before-chat-pages'))),
        write: value => writeState(database, value, 'github-before-restore'),
        read: async() => hydrate(database,await requestValue(database.transaction(storeName, 'readonly').objectStore(storeName).get('github-before-restore')))
      });
      try { navigator.storage?.persist?.()?.catch?.(() => {}); } catch {}
      return saved;
    } catch (error) {
      database?.close();
      if(error.storageBlocked)throw error;
      if (readSucceeded) throw error;
      // A failed read is not an empty database. Never boot and save a blank state.
      if (!fallback) throw new Error('本地数据库暂时无法读取，原数据未被覆盖。请关闭其他 Iris 页面后重试。');
      window.IrisStorage = storageApi('localstorage-fallback', value => {
        localStorage.setItem(legacyKey, JSON.stringify(value));
      }, {
        write: value => localStorage.setItem('iris-github-before-restore', JSON.stringify(value)),
        read: () => JSON.parse(localStorage.getItem('iris-github-before-restore') || 'null')
      });
      return fallback;
    }
  };

  const loadScript = src => new Promise((resolve, reject) => {
    const script = document.createElement('script');
    // Start every download at once while preserving the dependency order below.
    script.async = false;
    script.src = `${src}${query}`;
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.body.append(script);
  });

  loadScript('scripts/media-storage.js').then(load).then(async saved => {
    window.IRIS_BOOT_STATE = saved && typeof saved === 'object' ? saved : {};
    await Promise.all(scripts.filter(src=>src!=='scripts/media-storage.js').map(loadScript));
  }).catch(error => {
    console.error('Iris startup failed', error);
    const panel = document.getElementById('irisBootScreen') || document.body;
    panel.replaceChildren();
    const message=document.createElement('p');message.textContent=error.message||'本地数据读取失败，已停止启动。';panel.append(message);
    const retry=document.createElement('button');retry.textContent='重试读取';retry.onclick=()=>location.reload();panel.append(retry);
  });
})();
