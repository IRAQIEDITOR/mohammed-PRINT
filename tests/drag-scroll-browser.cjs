// Run with the local static server; only synthetic card thumbnails are used.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const base=process.env.TEST_URL||'http://127.0.0.1:8765';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
  async function setup(p){
   await p.goto(base);await p.waitForFunction(()=>typeof CardDragScroll!=='undefined'&&typeof render==='function');
   await p.evaluate(()=>{rows=[];const c=surface(160,100),g=c.getContext('2d');
    for(let i=0;i<15;i++){g.fillStyle='#bce5dd';g.fillRect(0,0,160,100);g.fillStyle='#19262f';g.font='bold 24px sans-serif';g.fillText('TEST '+(i+1),15,50);const img=c.toDataURL('image/jpeg');rows.push({k:'id',w:85.6,h:54,c:[{img,src:img,base:img,kind:'id',side:'front',rot:0,ids:[],runs:[],test:i},null]})}
    render();window.scrollTo({top:0,behavior:'instant'});
   });
  }
  const slot=i=>'.slot[data-row="'+i+'"][data-face="0"] img';
  async function centre(p,i){await p.locator(slot(i)).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));return p.locator(slot(i)).boundingBox()}
  async function waitForStop(p){await p.waitForTimeout(150);const a=await p.evaluate(()=>scrollY);await p.waitForTimeout(220);assert.ok(Math.abs((await p.evaluate(()=>scrollY))-a)<2,'scroll stopped')}
  // Use real mouse events — the card remains held during travel from row 7 to row 1.
  const desktop=await browser.newPage({viewport:{width:1100,height:800}}),errors=[];
  desktop.on('pageerror',e=>errors.push(e.message));await setup(desktop);
  const b=await centre(desktop,6),x=b.x+b.width/2,y=b.y+b.height/2;
  const before=await desktop.evaluate(()=>scrollY);await desktop.mouse.move(x,y);await desktop.mouse.down();await desktop.mouse.move(x,y-25,{steps:6});await desktop.mouse.move(x,22,{steps:12});
  await desktop.waitForFunction(()=>!!nativeDrag);
  await desktop.waitForFunction(a=>scrollY<a-250,before,{timeout:5000});console.log('desktop up',before,await desktop.evaluate(()=>scrollY));
  await desktop.waitForFunction(()=>{const r=document.querySelector('.slot[data-row="0"][data-face="0"]').getBoundingClientRect();const [t,b]=scrollEdges();return r.top>=t+115&&r.bottom<b-75},{},{timeout:10000});
  const mid=await desktop.evaluate(()=>{const [t,b]=scrollEdges();return Math.round((t+b)/2)});await desktop.mouse.move(x,mid,{steps:10});await waitForStop(desktop);
  const a=await desktop.locator(slot(0)).boundingBox();await desktop.mouse.move(a.x+a.width/2,a.y+a.height/2,{steps:8});await desktop.mouse.up();
  await desktop.waitForFunction(()=>rows[0].c[0].test===6&&rows[6].c[0].test===0&&!nativeDrag);
  await waitForStop(desktop);
  // Downward scrolling from first row; cancel, ensure no unintended change.
  const first=await centre(desktop,0),bottom=await desktop.evaluate(()=>Math.min(innerHeight-60,scrollEdges()[1]+5)),sx=first.x+first.width/2,sy=first.y+first.height/2,downStart=await desktop.evaluate(()=>scrollY);
  await desktop.mouse.move(sx,sy);await desktop.mouse.down();await desktop.mouse.move(sx,sy+25,{steps:5});await desktop.mouse.move(sx,bottom,{steps:9});
  await desktop.waitForFunction(a=>scrollY>a+250,downStart,{timeout:5000});console.log('desktop down',downStart,await desktop.evaluate(()=>scrollY));await desktop.keyboard.press('Escape');await desktop.mouse.up();await desktop.waitForFunction(()=>!nativeDrag);await waitForStop(desktop);
  assert.equal(await desktop.evaluate(()=>rows[0].c[0].test),6);assert.deepEqual(errors,[]);
  // Chrome's touch input emulation exercises actual touch event delivery, long press and drop.
  const phone=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});await setup(phone);
  const cd=await phone.context().newCDPSession(phone);
  const t=await centre(phone,6),tx=Math.round(t.x+t.width/2),ty=Math.round(t.y+t.height/2),sy0=await phone.evaluate(()=>scrollY);
  await cd.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:tx,y:ty,id:1}]});
  await phone.waitForFunction(()=>touchDrag?.active,{},{timeout:2500});
  await cd.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx,y:32,id:1}]});
  await phone.waitForFunction(a=>scrollY<a-200,sy0,{timeout:5000});console.log('touch up',sy0,await phone.evaluate(()=>scrollY));
  await phone.waitForFunction(()=>{const r=document.querySelector('.slot[data-row="0"][data-face="0"]').getBoundingClientRect();const [t,b]=scrollEdges();return r.top>=t+125&&r.bottom<b-115},{},{timeout:10000});
  const neutral=await phone.evaluate(()=>{const [t,b]=scrollEdges();return Math.round((t+b)/2)});
  await cd.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:tx,y:neutral,id:1}]});await waitForStop(phone);
  const target=await phone.locator(slot(0)).boundingBox();
  await cd.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round(target.x+target.width/2),y:Math.round(target.y+target.height/2),id:1}]});
  await cd.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await phone.waitForFunction(()=>rows[0].c[0].test===6&&rows[6].c[0].test===0&&!touchDrag,{},{timeout:4000});await waitForStop(phone);
  console.log('PASS: real mouse + emulated touch, swap, both scroll directions, stop/cancel');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
