const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {plan}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/documents.js'),'utf8')+'\nDocumentLayout');
const r=(a='front',b='back',w=85.6,h=54)=>[a,b,w,h],empty=r(null,null);
test('empty rows never consume space or create pages',()=>{
 assert.equal(plan(Array(20).fill(empty)).length,0);
 const p=plan([empty,r(),empty,r(),empty,r(),...Array(12).fill(empty)]);
 assert.equal(p.length,1);assert.equal(p[0].items.length,6);
 assert.deepEqual(Array.from(p[0].items,i=>i.y),[8,8,68,68,128,128]);
});
test('mirror through long edge and apply calibration only to reverse',()=>{
 const p=plan([r(),r('f','b',91,60),empty],{duplex:true,dx:0,dy:0});
 assert.equal(p.length,2);for(let i=0;i<2;i++){
  const a=p[0].items[i],b=p[1].items[i];assert.equal(a.y,b.y);assert.ok(Math.abs(a.x+b.x+a.w-210)<1e-6);
 }
 const q=plan([r()],{duplex:true,dx:2,dy:-1});
 assert.equal(q[0].items[0].y,8);assert.equal(q[1].items[0].x,10);assert.equal(q[1].items[0].y,7);
});
test('missing side is retained in the proper position, never moved up',()=>{
 const p=plan([r('f',null),empty,r(null,'b'),r()],{duplex:true});
 assert.equal(p.length,2);assert.deepEqual(Array.from(p[0].items,i=>i.y),[8,128]);assert.deepEqual(Array.from(p[1].items,i=>i.y),[68,128]);
});
test('multiple sheets with non-empty rows only',()=>{
 const p=plan(Array.from({length:9},()=>r('a','b',91,60)),{duplex:true});
 assert.equal(p.length,4);assert.deepEqual(Array.from(p,p=>p.items.length),[8,8,1,1]);
});
test('single-sided collection omits unnecessary blank reverse pages',()=>{
 assert.equal(plan(Array(11).fill(r('front',null)),{duplex:true}).length,2);
 assert.equal(plan([r(null,'back')],{duplex:true}).length,1);
});
test('duplex retains only mandatory intervening blank reverse for alignment',()=>{
 const p=plan([...Array(10).fill(r('front',null)),r('front','back')],{duplex:true});
 assert.equal(p.length,4);assert.equal(p[1].items.length,0);assert.equal(p[2].sheet,2);
});
test('90-degree rotation swaps physical dimensions rather than stretching a card',()=>{
 const p=plan([['front','back',85.6,54,true,true]],{duplex:true});
 assert.equal(p[0].items[0].w,54);assert.equal(p[0].items[0].h,85.6);
 assert.equal(p[0].items[0].x,148);assert.equal(p[1].items[0].x,8);
});

test('five national rows per one-sided A4, ten actual images, at full size',()=>{
 const p=plan(Array.from({length:5},()=>r()));
 assert.equal(p.length,1);assert.equal(p[0].items.length,10);
 assert.ok(Math.abs(p[0].items[8].y-235)<.001);
 assert.equal(p[0].items[8].h,54);
 assert.ok(p[0].items.every(t=>t.y+t.h<=289.00001));
 assert.equal(plan(Array.from({length:6},()=>r())).length,2);
});
test('ten national cards per duplex sheet, while bigger cards fit by real size',()=>{
 const p=plan(Array.from({length:10},()=>r()),{duplex:true});
 assert.equal(p.length,2);assert.deepEqual(Array.from(p,p=>p.items.length),[10,10]);
 for(let i=0;i<10;i++){const a=p[0].items[i],b=p[1].items[i];assert.equal(a.y,b.y);assert.ok(Math.abs(a.x+b.x+a.w-210)<.001);}
 assert.equal(p[0].items[4].x,116.4);assert.equal(p[0].items[5].x,8);
 const q=plan(Array.from({length:5},()=>r('f','b',91,60)));
 assert.equal(q.length,2);assert.equal(q[0].items.length,8);
});
test('11 rows with four missing faces: no overlap, no placeholder prints, long-edge mirror',()=>{
 const data=Array.from({length:8},(_,i)=>r('f'+i,[3,4,6].includes(i)?null:'b'+i));
 data.push(r(null,'b8'),r('f9','b9',91,60),r('f10','b10',91,60));
 const p=plan(data,{duplex:true});
 assert.deepEqual(Array.from(p,p=>p.items.length),[9,7,1,1]);
 assert.equal(p[0].missing.length,1);assert.equal(p[1].missing.length,3);
 for(let i=0;i<p.length;i+=2)for(const a of [...p[i].items,...p[i].missing]){
  const b=[...p[i+1].items,...p[i+1].missing].find(b=>Math.abs(a.x+b.x+a.w-210)<.001&&a.y===b.y);
  assert.ok(b);assert.ok(a.y+a.h<=289.00001);
 }
});
test('each document gets one A4 page with both faces and no empty pages',()=>{
 const p=plan([empty,...Array.from({length:10},(_,i)=>r('f'+i,'b'+i)),empty],{perDocument:true});
 assert.equal(p.length,10);for(let i=0;i<10;i++){assert.equal(p[i].sheet,i+1);assert.equal(p[i].items[0].img,'f'+i);assert.equal(p[i].items[1].img,'b'+i);assert.equal(p[i].items[0].w,85.6);assert.equal(p[i].items[0].y,p[i].items[1].y)}
 const q=plan([empty,r(null,'b'),empty,r('f',null),empty],{perDocument:true});
 assert.equal(q.length,2);for(const p of q){assert.equal(p.items.length,1);assert.equal(p.missing.length,1)}
 assert.equal(plan([empty],{perDocument:true}).length,0);
});
