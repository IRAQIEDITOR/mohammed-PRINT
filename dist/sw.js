// Static engine files only. Never cache requests containing user images or HTML.
const CACHE='mohammed-engine-v6-identical-1';
const ASSETS=new Set(['opencv.js','tesseract.min.js','worker.min.js','tesseract-core-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js','eng.traineddata','ara.traineddata','docx.js','jspdf.umd.min.js']);
const base=new URL('./',self.location.href);
function assetName(raw){
 const u=new URL(raw,base);if(u.origin!==base.origin||u.search||u.hash||!u.pathname.startsWith(base.pathname))return null;
 const name=u.pathname.slice(base.pathname.length);return ASSETS.has(name)?name:null;
}
function safe(r){return r&&r.ok&&!r.redirected&&r.type!=='opaque'&&!/text\/html|application\/json/i.test(r.headers.get('content-type')||'')}
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
async function cachedAsset(req){
 let cache;try{cache=await caches.open(CACHE);let hit=await cache.match(req);if(hit)return hit}catch{}
 const r=await fetch(req);if(cache&&safe(r)){try{await cache.put(req,r.clone())}catch{}}
 return r;
}
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||e.request.mode==='navigate'||!assetName(e.request.url))return;
 e.respondWith(cachedAsset(e.request));
});
self.addEventListener('message',e=>{
 if(e.data?.type!=='ENGINE_STATUS')return;
 e.waitUntil((async()=>{try{const cache=await caches.open(CACHE);const keys=await cache.keys();e.source?.postMessage({type:'ENGINE_STATUS',count:keys.filter(k=>assetName(k.url)).length,total:ASSETS.size})}catch{}})())
});
