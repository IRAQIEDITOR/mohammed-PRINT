const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const engine=vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../dist/drag-scroll.js'),'utf8')+'\nCardDragScroll');
test('edge direction, progressive speed and neutral centre',()=>{
 const [top,bottom]=[70,620],v=y=>engine.velocity(y,top,bottom);
 assert.ok(v(70)<v(120)&&v(120)<0);assert.equal(v(350),0);assert.ok(v(570)>0&&v(620)>v(570));assert.ok(Math.abs(v(0))<=1600);assert.equal(engine.velocity(10,50,50),0);
});
test('continuous motion at a fixed pointer, stops in centre and on cancellation',()=>{
 let active=true,position=0,highlights=0,id=0,time=0,queue=new Map();
 const scroll=engine.create({active:()=>active,edges:()=>[70,620],scroll:n=>position+=n,highlight:()=>highlights++,raf:fn=>{queue.set(++id,fn);return id},caf:k=>queue.delete(k)});
 const frame=()=>{const callbacks=[...queue.values()];queue.clear();time+=16;callbacks.forEach(cb=>cb(time))};
 scroll.update(200,75);for(let i=0;i<30;i++)frame();assert.ok(position<-500);assert.ok(highlights>10);
 scroll.update(200,340);frame();const middle=position;for(let i=0;i<30;i++)frame();assert.equal(position,middle);assert.equal(queue.size,0);
 scroll.update(200,605);for(let i=0;i<30;i++)frame();assert.ok(position>middle);
 scroll.stop();const stopped=position;for(let i=0;i<30;i++)frame();assert.equal(position,stopped);assert.equal(queue.size,0);
 scroll.update(200,605);active=false;frame();assert.equal(queue.size,0);assert.equal(position,stopped);
});
