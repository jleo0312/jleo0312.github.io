/* Local draft storage. Saving here never makes a GitHub request. */
(function(root){
'use strict';
// Keep IDB values small enough to avoid the browser's external blob backing files.
const CHUNK_SIZE=32*1024,FORMAT='chunked-draft-1';
let db=null,revision=0,busy=false,queued=null,blocked='',savedAssets=new Map(),savedMetaCount=0;
const session=root.crypto?.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const metaKey=i=>['draft-metadata',i];
const assetKey=(path,i)=>['draft-asset',path,i];
const count=n=>Math.ceil(n/CHUNK_SIZE);
function chunks(bytes){
 const result=[];
 for(let i=0;i<bytes.length;i+=CHUNK_SIZE)result.push(bytes.slice(i,i+CHUNK_SIZE));
 return result;
}
function readChunks(store,key,total,done,abort){
 if(!Number.isSafeInteger(total)||total<0){abort(new Error('Saved draft has an invalid chunk count.'));return;}
 if(!total){done([]);return;}
 const values=new Array(total);let remaining=total,failed=false;
 for(let i=0;i<total;i++){
  const request=store.get(key(i));
  request.onsuccess=()=>{
   if(failed)return;
   if(!(request.result instanceof Uint8Array)){failed=true;abort(new Error('A saved draft file is missing data. Keep your backup before making more edits.'));return;}
   values[i]=request.result;
   if(!--remaining)done(values);
  };
 }
}
async function open(){
 const connection=await new Promise((resolve,reject)=>{
  const request=indexedDB.open('josh-portfolio-editor',1);
  request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('drafts'))request.result.createObjectStore('drafts');};
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(new Error('Close older editor tabs so this browser can open your drafts.'));
 });
 db=connection;db.onversionchange=()=>{connection.close();if(db===connection)db=null;};
 db.onclose=()=>{if(db===connection)db=null;};
 try{
  const loaded=await new Promise((resolve,reject)=>{
   const tx=connection.transaction('drafts'),store=tx.objectStore('drafts');
   let record=null,cache=new Map(),metaCount=0,error=null;
   const abort=cause=>{error=cause;try{tx.abort();}catch{reject(cause);}};
   tx.onabort=()=>reject(error||tx.error||new Error('Could not read your saved draft.'));
   tx.oncomplete=()=>{if(record&&Array.isArray(record.assets))record.assets=record.assets.filter(Boolean);resolve({record,cache,metaCount});};
   const request=store.get('portfolio');
   request.onsuccess=()=>{
    const stored=request.result;
    if(!stored)return;
    if(stored.format!==FORMAT){record=stored;return;} // Read existing blob-based drafts without alteration.
    metaCount=stored.metaCount;
    readChunks(store,metaKey,metaCount,parts=>{
     try{
      const decoder=new TextDecoder(),json=parts.map((part,i)=>decoder.decode(part,{stream:i<parts.length-1})).join('');
      const metadata=JSON.parse(json),manifest=metadata.assets;
      if(!Array.isArray(manifest))throw new Error('Saved draft media list is invalid.');
      record={...metadata,revision:stored.revision,session:stored.session,missingAssets:Array.isArray(metadata.missingAssets)?metadata.missingAssets.slice():[],assets:[]};
      const result=new Array(manifest.length);record.assets=result;
      manifest.forEach((item,index)=>{
       if(typeof item.path!=='string'||!Number.isSafeInteger(item.size)||item.size<0||item.chunks!==count(item.size))throw new Error('Saved draft media information is invalid.');
       const unavailable=()=>{if(!record.missingAssets.includes(item.path))record.missingAssets.push(item.path);};
       readChunks(store,i=>assetKey(item.path,i),item.chunks,bytes=>{
        try{
         const blob=new Blob(bytes,{type:item.type||''});
         if(blob.size!==item.size)throw new Error('A saved draft file has an incorrect size.');
         result[index]={path:item.path,blob};
         cache.set(item.path,{manifest:item,blob});
        }catch{unavailable();}
       },unavailable);
      });
     }catch(cause){abort(cause);}
    },abort);
   };
  });
  revision=Number(loaded.record?.revision)||0;savedAssets=loaded.cache;savedMetaCount=loaded.metaCount;
  return loaded.record;
 }catch(error){
  connection.close();if(db===connection)db=null;throw error;
 }
}
function fail(batch,error){
 busy=false;batch.waiters.forEach(waiter=>waiter.reject(error));
 if(queued){queued.waiters.forEach(waiter=>waiter.reject(error));queued=null;}
}
async function prepare(record){
 const nextAssets=new Map(),writes=[],missing=new Set(Array.isArray(record.missingAssets)?record.missingAssets:[]);
 for(const item of record.assets||[]){
  const {path,blob}=item;
  if(typeof path!=='string')throw new Error('Invalid media path in your draft.');
  const existing=savedAssets.get(path);
  if(existing?.blob===blob){nextAssets.set(path,existing);missing.delete(path);continue;}
  try{
   if(!(blob instanceof Blob))throw new Error('Media file is unavailable.');
   const parts=[];
   // Read bytes before opening IDB's write transaction; awaiting inside it can make it inactive.
   for(let start=0;start<blob.size;start+=CHUNK_SIZE){const part=new Uint8Array(await blob.slice(start,start+CHUNK_SIZE).arrayBuffer());if(part.length!==Math.min(CHUNK_SIZE,blob.size-start))throw new Error('Media file returned incomplete data.');parts.push(part);}
   const manifest={path,type:blob.type,size:blob.size,chunks:parts.length};
   nextAssets.set(path,{manifest,blob});writes.push({manifest,parts});missing.delete(path);
  }catch{
   // Preserve a previously saved copy, if one exists. Otherwise retain the
   // missing path in the draft, but don't let it block unrelated edits.
   if(existing)nextAssets.set(path,existing);
   missing.add(path);
  }
 }
 const missingAssets=[...missing];
 const metadata={...record,version:3,missingAssets,assets:[...nextAssets.values()].map(item=>item.manifest)};
 const metaParts=chunks(new TextEncoder().encode(JSON.stringify(metadata)));
 return {nextAssets,writes,metaParts,missingAssets};
}
async function drain(){
 if(busy||!queued)return;
 const batch=queued;queued=null;busy=true;let tx,error;
 try{
  const {nextAssets,writes,metaParts,missingAssets}=await prepare(batch.record);
  if(!db)throw new Error('Draft storage is unavailable in this browser.');
  tx=db.transaction('drafts','readwrite');
  const store=tx.objectStore('drafts'),request=store.get('portfolio');
  request.onsuccess=()=>{
   if((Number(request.result?.revision)||0)!==revision){
    blocked='Another tab saved a newer draft. Download your changes, then reload this tab to continue.';
    error=new Error(blocked);tx.abort();return;
   }
   try{
    for(const [path,old] of savedAssets){
     const next=nextAssets.get(path),keep=next?.manifest.chunks||0;
     for(let i=keep;i<old.manifest.chunks;i++)store.delete(assetKey(path,i));
    }
    for(const {manifest,parts} of writes)parts.forEach((part,i)=>store.put(part,assetKey(manifest.path,i)));
    metaParts.forEach((part,i)=>store.put(part,metaKey(i)));
    for(let i=metaParts.length;i<savedMetaCount;i++)store.delete(metaKey(i));
    store.put({format:FORMAT,version:3,revision:revision+1,session,time:batch.record.time,metaCount:metaParts.length},'portfolio');
   }catch(cause){error=cause;tx.abort();}
  };
  tx.oncomplete=()=>{
   revision++;savedAssets=nextAssets;savedMetaCount=metaParts.length;busy=false;
   batch.waiters.forEach(waiter=>waiter.resolve({time:batch.record.time,missingAssets}));drain();
  };
  tx.onabort=()=>fail(batch,error||tx.error||new Error('This browser could not save your draft.'));
 }catch(cause){fail(batch,cause);}
}
function save(record){
 if(blocked)return Promise.reject(new Error(blocked));
 if(!db)return Promise.reject(new Error('Draft storage is unavailable in this browser.'));
 return new Promise((resolve,reject)=>{
  // Coalesce quick keystrokes while a transaction is already saving.
  if(queued){queued.record=record;queued.waiters.push({resolve,reject});}
  else queued={record,waiters:[{resolve,reject}]};
  drain();
 });
}
root.PortfolioDraftStore={open,save,get pending(){return busy||!!queued;}};
})(window);
