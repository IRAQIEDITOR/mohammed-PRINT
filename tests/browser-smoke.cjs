// Start a local HTTP server for dist/; see README. No real documents are used.
const {chromium}=require('playwright');const fs=require('fs');const path=require('path');const assert=require('node:assert/strict');
const output=process.env.TEST_OUTPUT||path.resolve('test-output');fs.mkdirSync(output,{recursive:true});
const base=process.env.TEST_URL||'http://127.0.0.1:8765';
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
try {
 const p=await browser.newPage({viewport:{width:1440,height:960},acceptDownloads:true});p.setDefaultTimeout(20000);
 const errs=[],external=[];p.on('pageerror',e=>errs.push(e.message));p.on('request',r=>{if(!r.url().startsWith(base)&&!/^(blob:|data:)/.test(r.url()))external.push(new URL(r.url()).origin)});
 await p.goto(base);await p.waitForFunction(()=>window.cv?.Mat&&window.Tesseract&&window.jspdf&&window.docx,{},{timeout:60000});
 p.on('dialog',d=>d.accept());
const result=await p.evaluate(async()=>{
 function fixture(n){
  const a=surface(480,300),g=a.getContext('2d');g.fillStyle='#dae9e8';g.fillRect(0,0,480,300);g.fillStyle=['#487a91','#b27765','#657d4b'][n];g.fillRect(0,0,480,54);g.fillRect(22,80,140,160);g.fillStyle='#252a33';g.font='bold 30px sans-serif';g.fillText('TEST SAMPLE '+n,176,105);g.fillText('NOT AN ID',176,147);for(let i=0;i<3;i++)g.fillRect(176,172+i*33,254-i*20,8);return a
 }
 const canvas=surface(1250,900),g=canvas.getContext('2d');g.fillStyle='#353137';g.fillRect(0,0,1250,900);
 const placements=[[325,250,.08],[900,245,-.06],[590,670,.12]];
 placements.forEach(([x,y,r],i)=>{g.save();g.translate(x,y);g.rotate(r);g.drawImage(fixture(i),-240,-150);g.restore()});
 const ps=findCards(canvas);window.syntheticCollage=canvas.toDataURL('image/jpeg',.96);
 const original=fixture(0),rotated=turned(original);
 const a={img:original.toDataURL('image/jpeg',.95),kind:'other',side:'front'},q={img:rotated.toDataURL('image/jpeg',.85),kind:'other',side:'front'};
 const distinct={img:fixture(1).toDataURL('image/jpeg',.95),kind:'other',side:'front'};
 return {count:ps.length,duplicate:await CardDuplicates.same(a,q),distinct:await CardDuplicates.same(a,distinct),bounds:ps.map(p=>p.map(([x,y])=>[+x.toFixed(2),+y.toFixed(2)]))}
});console.log('SYNTHETIC',JSON.stringify(result));assert.equal(result.count,3);assert.equal(result.duplicate,true);assert.equal(result.distinct,false);
 // A multi-card file selected from one empty slot must not be reduced to a whole-image crop.
 await p.locator('#read').uncheck();await p.locator('#sharpen').uncheck();await p.evaluate(()=>add());
 const chooser=p.waitForEvent('filechooser');await p.locator('.slot[data-row="0"][data-face="0"] .missing').click();
 const f=await chooser;const encoded=await p.evaluate(()=>window.syntheticCollage);
 await f.setFiles({name:'synthetic-collage.jpg',mimeType:'image/jpeg',buffer:Buffer.from(encoded.split(',')[1],'base64')});
 await p.waitForFunction(()=>!busy&&rows.flatMap(r=>r.c).filter(Boolean).length>0,{}, {timeout:60000});
 assert.equal(await p.evaluate(()=>rows.flatMap(r=>r.c).filter(Boolean).length),3);
 await p.evaluate(async()=>resetAll(true));
 // Generate generic test cards entirely in-browser; no real documents in test output.
 await p.evaluate(()=>{
  function card(color,side,label){
   const c=surface(800,500),g=c.getContext('2d');g.fillStyle='#ecf3f5';g.fillRect(0,0,800,500);g.fillStyle=color;g.fillRect(12,12,776,92);g.fillRect(30,145,162,210);g.fillStyle='#26343b';g.font='bold 42px sans-serif';g.fillText('TEST '+label,230,180);g.font='28px sans-serif';g.fillText(side.toUpperCase(),230,220);for(let i=0;i<4;i++)g.fillRect(230,252+i*38,470-i*45,10);g.font='20px sans-serif';g.fillText('SYNTHETIC / NOT AN ID',30,466);
   const src=c.toDataURL('image/jpeg',.95);return {src,img:src,base:src,p:frame.map(p=>p.slice()),kind:'other',side,rot:0,enhance:false,ids:[],runs:[]};
  }
  rows=[];add(card('#498c9c','front','A'),card('#a86653','back','A'));add(card('#7d9472','front','B'),card('#8673b6','back','B'));add();add();add();
  for(let r of rows.slice(0,2)){r.k='id';r.w=85.6;r.h=54}
  render();window.testCard=card;
 });
 assert.equal(await p.locator('#sheets .paper').count(),1);
 assert.equal(await p.locator('#sheets .paper img').count(),4);
 assert.equal(await p.evaluate(()=>printRows().length),2);
 await p.evaluate(()=>{const r=document.querySelector('.row[data-index="0"]').getBoundingClientRect();scrollTo(0,scrollY+r.top-110)});
 await p.locator('.slot[data-row="0"][data-face="0"] img').dragTo(p.locator('.slot[data-row="1"][data-face="0"]'));
 assert.equal(await p.evaluate(()=>rows[0].c[0].img===testCard('#7d9472','front','B').img),true);
 // Keep both slots clear of the edge-scroll bands while dragging.
 await p.evaluate(()=>{const r=document.querySelector('.row[data-index="1"]').getBoundingClientRect();scrollTo(0,scrollY+r.top-110)});
 await p.locator('.slot[data-row="1"][data-face="0"] img').dragTo(p.locator('.slot[data-row="2"][data-face="0"]'));

 assert.equal(await p.evaluate(()=>!rows[1].c[0]&&!!rows[2].c[0]),true);
 // Simulate browser drag data with a file alongside the internal marker.
 // This is the path that previously routed a dragged card to file upload.
 assert.equal(await p.evaluate(()=>{
  const origin=rows[2].c[0],dest=rows[0].c[0],total=rows.flatMap(r=>r.c).filter(Boolean).length;
  const from=document.querySelector('.slot[data-row="2"][data-face="0"] img'),to=document.querySelector('.slot[data-row="0"][data-face="0"]'),dt=new DataTransfer();
  from.dispatchEvent(new DragEvent('dragstart',{bubbles:true,dataTransfer:dt}));
  dt.items.add(new File(['synthetic'],'dragged-card.jpg',{type:'image/jpeg'}));
  to.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));
  return !busy&&rows[0].c[0]===origin&&rows[2].c[0]===dest&&rows.flatMap(r=>r.c).filter(Boolean).length===total;
 }),true);
 // Move to its original position and confirm incomplete rows are highlighted.
 await p.evaluate(()=>swap(2,0,0,0));
 assert.equal(await p.locator('#missingWarning').isVisible(),true);
 assert.equal(await p.locator('.missing-print-slot').count(),2);
 await p.locator('#addMissing').click();assert.equal(await p.evaluate(()=>document.activeElement.classList.contains('missing')),true);
 const before=await p.evaluate(()=>rows.flatMap(r=>r.c).filter(Boolean).length);
 await p.locator('#printBtn').click();
 assert.equal(await p.evaluate(()=>!!missingNext&&!$('warning').open),true);
 assert.equal(await p.evaluate(()=>rows.flatMap(r=>r.c).filter(Boolean).length),before);

 await p.evaluate(()=>{swap(2,0,1,0);reorder(1,-1);copyRow(0)});
 assert.equal(await p.evaluate(()=>rows.filter(r=>r.c.some(Boolean)).length),3);
 assert.equal(await p.locator('#sheets .paper img').count(),6);
 // One face, then mirror the backs on the opposite page.
 await p.evaluate(()=>scrollTo(0,0));await p.screenshot({path:output+'/review-synthetic.png',fullPage:true});
 await p.locator('#modeTwo').click();
 const geometry=await p.evaluate(()=>DocumentLayout.plan(printRows(),options()).map(p=>p.items.map(i=>({x:i.x,y:i.y,w:i.w,h:i.h}))));
 assert.equal(geometry.length,2);assert.equal(geometry[0].length,3);assert.equal(geometry[1].length,3);
 for(let i=0;i<3;i++){assert.ok(Math.abs(geometry[0][i].x+geometry[1][i].x+geometry[0][i].w-210)<.001);assert.equal(geometry[0][i].y,geometry[1][i].y)}
 const save=async(name,action)=>{const promise=p.waitForEvent('download');await action();const d=await promise;await d.saveAs(output+'/'+name)};
 await save('duplex.pdf',()=>p.getByRole('button',{name:'نزّل PDF',exact:true}).click());
 await save('duplex.docx',()=>p.getByRole('button',{name:'نزّل Word',exact:true}).click());
 // Stub only the operating-system dialog, not the print DOM or its CSS.
 await p.evaluate(()=>{window.print=()=>{window.printInvoked=(window.printInvoked||0)+1}});
 await p.locator('#printBtn').click();await p.waitForFunction(()=>window.printInvoked===1);
 assert.equal(await p.locator('#printRoot .print-page').count(),2);
 await p.pdf({path:output+'/native-duplex.pdf',preferCSSPageSize:true,printBackground:true});
 await p.locator('#modeOne').click();await p.locator('#printBtn').click();await p.waitForFunction(()=>window.printInvoked===2);
 await p.pdf({path:output+'/native-one.pdf',preferCSSPageSize:true,printBackground:true});
 await save('one.pdf',()=>p.getByRole('button',{name:'نزّل PDF',exact:true}).click());
 await p.locator('#modeEach').click();
 assert.equal(await p.locator('#sheets .paper').count(),3);
 assert.equal(await p.locator('#sheets .paper img').count(),6);
 await save('each.pdf',()=>p.getByRole('button',{name:'نزّل PDF',exact:true}).click());
 await save('each.docx',()=>p.getByRole('button',{name:'نزّل Word',exact:true}).click());
 await p.locator('#modeOne').click();
 // Check keyboard-accessible thumbnail, crop, rotation and reset without data loss.
 await p.locator('#sheets .paper').first().click();assert.equal(await p.locator('#previewDialog').evaluate(e=>e.open),true);await p.locator('#previewDialog button').click();
 const first=p.locator('.slot[data-row="0"][data-face="0"]');
 await first.hover();await first.getByRole('button',{name:'تدوير يميناً'}).click();await p.waitForFunction(()=>!busy);assert.equal(await p.evaluate(()=>rows[0].c[0].rot),1);
 await first.hover();await first.getByRole('button',{name:'تدوير يساراً'}).click();await p.waitForFunction(()=>!busy);assert.equal(await p.evaluate(()=>rows[0].c[0].rot),0);
 await first.hover();await first.getByRole('button',{name:'قص وتعديل الزوايا'}).click();await p.locator('#editor').waitFor({state:'visible'});await p.locator('#editor').getByRole('button',{name:'تطبيق'}).click();await p.waitForFunction(()=>!busy&&!$('editor').open);
 await p.locator('#enhanceAll').check();await p.waitForFunction(()=>!busy);
 assert.equal(await p.evaluate(()=>rows.flatMap(r=>r.c).filter(Boolean).every(c=>c.enhance&&c.base!==c.img)&&$('sharpen').checked),true);
 const quality=await p.evaluate(()=>{
  const c=surface(400,250),g=c.getContext('2d');g.fillStyle='rgb(228,231,233)';g.fillRect(0,0,400,250);
  g.fillStyle='rgb(175,181,186)';for(let i=0;i<6;i++)g.fillRect(30,30+i*25,340,10);
  g.fillStyle='rgb(160,180,205)';g.fillRect(28,184,140,40);
  function stats(){const px=g.getImageData(0,0,400,250).data;let n=px.length/4,sum=0,sq=0,sat=0;for(let i=0;i<px.length;i+=4){const v=(px[i]+2*px[i+1]+px[i+2])/4;sum+=v;sq+=v*v;if(v>=250)sat++}return {std:Math.sqrt(sq/n-(sum/n)**2),sat:sat/n}}
  const before=stats();clarify(c);return {before,after:stats()}
 });console.log('CLARITY',quality);assert.ok(quality.after.std>quality.before.std*1.2);assert.ok(quality.after.sat<.02);
 const method1=await p.evaluate(()=>rows.filter(r=>r.c[0])[0].c[0].img);
 await p.locator('#printEnh2').click();await p.waitForFunction(()=>!busy);
 assert.equal(await p.evaluate(()=>rows.flatMap(r=>r.c).filter(Boolean).every(c=>c.enhance&&c.enhanceMode===2&&c.base!==c.img)),true);
 assert.notEqual(await p.evaluate(()=>rows.filter(r=>r.c[0])[0].c[0].img),method1);
 await p.locator('#printEnh1').click();await p.waitForFunction(()=>!busy);
 assert.equal(await p.evaluate(()=>rows.filter(r=>r.c[0])[0].c[0].img),method1);
 await p.locator('#enhanceAll').uncheck();await p.waitForFunction(()=>!busy);
 assert.equal(await p.evaluate(()=>rows.flatMap(r=>r.c).filter(Boolean).every(c=>!c.enhance&&c.img===c.base)&&!$('sharpen').checked),true);
 // Reproduce the 11-row duplex example: 10 first sheet, 1 second, 4 missing faces.
 await p.evaluate(()=>{
  rows=[];for(let i=0;i<11;i++){
   const f=i===8?null:testCard('#498c9c','front',String(i)),b=[3,4,6].includes(i)?null:testCard('#a86653','back',String(i));
   add(f,b);setKind(i,i>=9?'home':'id');
  }
  add();setMode('two');scrollTo(0,0);
 });
 assert.equal(await p.locator('#sheets .paper').count(),4);
 assert.equal(await p.locator('#sheets .missing-print-slot').count(),4);
 assert.equal(await p.locator('#sheets .sheet img').count(),18);
 // Delete the last actual face of a row and keep the manually added empty row.
 assert.equal(await p.evaluate(()=>{
  const manual=rows.at(-1),first=rows[0];const count=rows.length;
  clearSlot(0,0);const partialKept=rows[0]===first&&rows.length===count;
  clearSlot(0,1);const emptyDeleted=!rows.includes(first)&&rows.length===count-1;
  const manualKept=rows.includes(manual)&&manual.c.every(c=>c===null);
  rows.unshift({c:[testCard('#498c9c','front','0'),testCard('#a86653','back','0')],k:'id',w:85.6,h:54});render();
  return partialKept&&emptyDeleted&&manualKept;
 }),true);

 await p.locator('#printBtn').click();assert.equal(await p.evaluate(()=>window.printInvoked),2);
 await p.locator('#printAnyway').click();await p.waitForFunction(()=>window.printInvoked===3);
 assert.equal(await p.locator('#printRoot .missing-print-slot').count(),0);
 assert.equal(await p.locator('#printRoot img').count(),18);
 await p.pdf({path:output+'/native-missing-duplex.pdf',preferCSSPageSize:true});
 await p.getByRole('button',{name:'نزّل PDF',exact:true}).click();
 assert.equal(await p.locator('#printAnyway').textContent(),'نزّل على أي حال');
 await save('missing-duplex.pdf',()=>p.locator('#printAnyway').click());
 await p.setViewportSize({width:390,height:844});await p.screenshot({path:output+'/mobile-synthetic.png',fullPage:true});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.locator('#resetBtn').click();await p.locator('#askYes').click();await p.waitForFunction(()=>!rows.length&&!busy);assert.equal(await p.evaluate(()=>rows.length+duplicateStash.length+$('printRoot').children.length),0);
 assert.deepEqual(errs,[]);assert.deepEqual(external,[]);console.log('UI_EXPORT_PASS',JSON.stringify({geometry,errors:errs.length,external:external.length}));
} finally {await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});
