// Cache the unchanged execution libraries on the user's device. Document photos,
// recognized text, exports, and navigation responses are intentionally excluded.
if('serviceWorker' in navigator && window.isSecureContext){
 navigator.serviceWorker.addEventListener('message',e=>{
  if(e.data?.type!=='ENGINE_STATUS')return;
  const n=document.getElementById('engineNote');
  if(n)n.textContent=e.data.count>=4?'المكتبات المستخدمة محفوظة على جهازك':'المكتبات تُحمَّل عند الحاجة أول مرة';
 });
 navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'}).then(()=>navigator.serviceWorker.ready).then(reg=>{
  const status=()=>reg.active?.postMessage({type:'ENGINE_STATUS'});
  status();window.addEventListener('load',status,{once:true});
  // In the initial page, scripts might load before the worker takes control.
  // Reuse the browser HTTP cache when available, after the page is idle.
  const warm=async()=>{
   if(!navigator.serviceWorker.controller)return;
   for(const name of ['opencv.js','tesseract.min.js','docx.js','jspdf.umd.min.js']){
    // Only warm resources this page has actually loaded, never both OCR cores.
    if(performance.getEntriesByName(new URL(name,location.href).href).length){
     try{const r=await fetch(name,{cache:'force-cache'});await r.arrayBuffer()}catch{}
    }
   }
   status();
  };
  const schedule=()=>{if('requestIdleCallback' in window)requestIdleCallback(warm,{timeout:4000});else setTimeout(warm,1500)};
  if(document.readyState==='complete')schedule();else window.addEventListener('load',schedule,{once:true});
 }).catch(()=>{const n=document.getElementById('engineNote');if(n)n.textContent='يستخدم المتصفح ذاكرة المكتبات الاعتيادية'});
}
