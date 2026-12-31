const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {plan}=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/documents.js'),'utf8')+'\nDocumentLayout');
const r=(a='front',b='back',w=85.6,h=54)=>[a,b,w,h],empty=r(null,null);
test('empty rows never consume space or create pages',()=>{
 assert.equal(plan(Array(20).fill(empty)).length,0);
 const p=plan([empty,r(),empty,r(),empty,r(),...Array(12).fill(empty)]);
 assert.equal(p.length,1);assert.equal(p[0].items.length,6);
 assert.deepEqual(Array.from(p[0].items,i=>i.y),[8,8,67,67,126,126]);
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
 assert.equal(p.length,2);assert.deepEqual(Array.from(p[0].items,i=>i.y),[8,126]);assert.deepEqual(Array.from(p[1].items,i=>i.y),[67,126]);
});
test('multiple sheets with non-empty rows only',()=>{
 const p=plan(Array.from({length:9},()=>r('a','b',91,60)),{duplex:true});
 assert.equal(p.length,6);assert.deepEqual(Array.from(p,p=>p.items.length),[4,4,4,4,1,1]);
});
test('single-sided collection omits unnecessary blank reverse pages',()=>{
 assert.equal(plan(Array(5).fill(r('front',null)),{duplex:true}).length,2);
 assert.equal(plan([r(null,'back')],{duplex:true}).length,1);
});
test('duplex retains only mandatory intervening blank reverse for alignment',()=>{
 const p=plan([...Array(4).fill(r('front',null)),r('front','back')],{duplex:true});
 assert.equal(p.length,4);assert.equal(p[1].items.length,0);assert.equal(p[2].sheet,2);
});
test('90-degree rotation swaps physical dimensions rather than stretching a card',()=>{
 const p=plan([['front','back',85.6,54,true,true]],{duplex:true});
 assert.equal(p[0].items[0].w,54);assert.equal(p[0].items[0].h,85.6);
 assert.equal(p[0].items[0].x,148);assert.equal(p[1].items[0].x,8);
});
