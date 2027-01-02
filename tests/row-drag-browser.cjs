// Synthetic documents only; run against the local static server.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const base=process.env.TEST_URL||'http://127.0.0.1:8765';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  async function setup(p){
   await p.goto(base);await p.waitForFunction(()=>typeof CardDragScroll!=='undefined'&&typeof render==='function');
   await p.evaluate(()=>{
    rows=[];const c=surface(160,100),g=c.getContext('2d');
    function card(i,j){g.fillStyle=j?'#a2c8ef':'#bce5dd';g.fillRect(0,0,160,100);g.fillStyle='#19262f';g.font='bold 24px sans-serif';g.fillText('TEST '+i+' '+j,8,50);const img=c.toDataURL('image/jpeg');return {img,src:img,base:img,kind:'id',side:j?'back':'front',rot:0,ids:[],runs:[],marker:[i,j]}}
    for(let i=0;i<12;i++)rows.push({marker:i,k:i===6?'home':'id',w:i===6?91:85.6,h:i===6?60:54,c:[i===10?null:card(i,0),i===4||i===10?null:card(i,1)],suggest:i===6});
    window.originalRows=rows.slice();render();window.scrollTo({top:0,behavior:'instant'});
   });
  }
  const handle=i=>'.row-handle[data-index="'+i+'"]',row=i=>'.row[data-index="'+i+'"]';
  async function centre(p,i){await p.locator(row(i)).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));return p.locator(handle(i)).boundingBox()}
  async function settleMouse(p,x,y){for(let k=0;k<5;k++){await p.mouse.move(x+(k%2),Math.round(y));await p.waitForTimeout(45)}}
  async function waitForStop(p){await p.waitForTimeout(140);const y=await p.evaluate(()=>scrollY);await p.waitForTimeout(200);assert.ok(Math.abs((await p.evaluate(()=>scrollY))-y)<2)}
  async function assertOrder(p,order){
   assert.deepEqual(await p.evaluate(()=>rows.map(r=>r.marker)),order);
   assert.equal(await p.evaluate(()=>rows.every(r=>r===originalRows[r.marker]&&r.c.every((c,j)=>!c||c.marker[0]===r.marker&&c.marker[1]===j))&&originalRows[6].k==='home'&&originalRows[6].w===91&&originalRows[6].h===60&&originalRows[6].suggest&&printRows().length===11),true);
  }
  async function waitRow(p,i){await p.waitForFunction(i=>{const r=document.querySelector('.row[data-index="'+i+'"]').getBoundingClientRect(),[t,b]=scrollEdges();return r.top>=t+115&&r.bottom<b-75},i,{timeout:12000})}
  const desktop=await browser.newPage({viewport:{width:1100,height:800}}),errors=[];
  desktop.on('pageerror',e=>errors.push(e.message));await setup(desktop);
  // Hold handle 7 at top edge until row 1 appears; release on the back image of row 1.
  let h=await centre(desktop,6),x=h.x+h.width/2,y=h.y+h.height/2,start=await desktop.evaluate(()=>scrollY);
  await desktop.mouse.move(x,y);await desktop.mouse.down();await desktop.mouse.move(x,y-20,{steps:6});await desktop.mouse.move(x,22,{steps:10});await settleMouse(desktop,x,22);
  await desktop.waitForFunction(()=>nativeDrag?.type==='row');
  await desktop.waitForFunction(a=>scrollY<a-250,start,{timeout:5000});await waitRow(desktop,0);
  let mid=await desktop.evaluate(()=>{const [t,b]=scrollEdges();return (t+b)/2});await desktop.mouse.move(x,mid,{steps:8});await settleMouse(desktop,x,mid);await waitForStop(desktop);
  let target=await desktop.locator('.slot[data-row="0"][data-face="1"]').boundingBox();
  await desktop.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:8});await settleMouse(desktop,target.x+target.width/2,target.y+target.height/2);
  assert.ok(await desktop.locator(row(0)).evaluate(el=>el.classList.contains('row-drop-before')));
  await desktop.mouse.up();await desktop.waitForFunction(()=>rows[0].marker===6&&!nativeDrag);await waitForStop(desktop);
  await assertOrder(desktop,[6,0,1,2,3,4,5,7,8,9,10,11]);console.log('desktop 7 -> 1: both faces + metadata intact; remaining rows shifted');
  // Hold row 1 at lower edge; move to row 8 without breaking the pair.
  h=await centre(desktop,0);x=h.x+h.width/2;y=h.y+h.height/2;start=await desktop.evaluate(()=>scrollY);
  await desktop.mouse.move(x,y);await desktop.mouse.down();await desktop.mouse.move(x,y+20,{steps:6});const bottom=await desktop.evaluate(()=>Math.min(innerHeight-60,scrollEdges()[1]+5));await desktop.mouse.move(x,bottom,{steps:10});await settleMouse(desktop,x,bottom);await desktop.waitForFunction(()=>nativeDrag?.type==='row');
  await desktop.waitForFunction(a=>scrollY>a+250,start,{timeout:5000});await waitRow(desktop,7);
  mid=await desktop.evaluate(()=>{const [t,b]=scrollEdges();return (t+b)/2});await desktop.mouse.move(x,mid,{steps:8});await settleMouse(desktop,x,mid);await waitForStop(desktop);
  target=await desktop.locator(handle(7)).boundingBox();await desktop.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:8});await settleMouse(desktop,target.x+target.width/2,target.y+target.height/2);await desktop.mouse.up();
  await desktop.waitForFunction(()=>rows[7].marker===6&&!nativeDrag);await assertOrder(desktop,[0,1,2,3,4,5,7,6,8,9,10,11]);console.log('desktop 1 -> 8: complete row reordered down');
  // Incomplete row, same position, cancellation and keyboard navigation.
  await desktop.evaluate(()=>{moveRowTo(4,2);moveRowTo(2,2)});await assertOrder(desktop,[0,1,4,2,3,5,7,6,8,9,10,11]);
  h=await centre(desktop,2);x=h.x+h.width/2;y=h.y+h.height/2;
  await desktop.mouse.move(x,y);await desktop.mouse.down();await desktop.mouse.move(x,y+30,{steps:6});await desktop.waitForFunction(()=>nativeDrag?.type==='row');await desktop.keyboard.press('Escape');await desktop.mouse.up();await waitForStop(desktop);
  await assertOrder(desktop,[0,1,4,2,3,5,7,6,8,9,10,11]);
  await desktop.locator(handle(2)).focus();await desktop.keyboard.press('ArrowUp');await assertOrder(desktop,[0,4,1,2,3,5,7,6,8,9,10,11]);assert.deepEqual(errors,[]);
  // Simulated phone's actual touch events; long-press numbered handle and move.
  const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});phone.on('pageerror',e=>errors.push(e.message));await setup(phone);
  const cd=await phone.context().newCDPSession(phone),b=await centre(phone,6),tx=Math.round(b.x+b.width/2),ty=Math.round(b.y+b.height/2),sy0=await phone.evaluate(()=>scrollY);
  await cd.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:tx,y:ty,id:1}]});
  await phone.waitForFunction(()=>touchDrag?.active&&touchDrag.origin.type==='row',{},{timeout:2500});assert.equal(await phone.locator('.touch-row-ghost img').count(),2);
  await cd.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx,y:32,id:1}]});
  await phone.waitForFunction(a=>scrollY<a-200,sy0,{timeout:5000});await waitRow(phone,0);
  mid=await phone.evaluate(()=>{const [t,b]=scrollEdges();return Math.round((t+b)/2)});
  await cd.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx,y:mid,id:1}]});await waitForStop(phone);
  target=await phone.locator(handle(0)).boundingBox();
  await cd.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round(target.x+target.width/2),y:Math.round(target.y+target.height/2),id:1}]});
  await cd.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await phone.waitForFunction(()=>rows[0].marker===6&&!touchDrag,{},{timeout:4000});
  await assertOrder(phone,[6,0,1,2,3,4,5,7,8,9,10,11]);await waitForStop(phone);assert.deepEqual(errors,[]);
  console.log('PASS: whole-row drag by mouse/touch, edge scroll, both directions, pairing, metadata, missing side, cancel, keyboard');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
