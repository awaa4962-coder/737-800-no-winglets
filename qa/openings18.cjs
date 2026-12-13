'use strict';
// Public controls only. Observe the actual draw matrices and framebuffer sizes
// on both offline pages, including a reversal at a mid-travel pose.
process.env.NG_QA_PHASE??='18';
const assert=require('node:assert/strict');
const run=require('./server17.cjs');
function instrument(){
  const gl=WebGL2RenderingContext.prototype, names=new WeakMap();
  const uniform=gl.uniformMatrix4fv, location=gl.getUniformLocation;
  gl.getUniformLocation=function(p,key){
    const loc=location.call(this,p,key);
    if(loc)names.set(loc,key);
    return loc;
  };
  gl.uniformMatrix4fv=function(loc,t,mat){
    if(names.get(loc)==='model'){
      const m=window.observedMatrices;
      if(m) m.add(Array.from(mat,x=>Math.round(x*1e5)).join(','));
    }
    return uniform.apply(this,arguments);
  };
}
async function inspect({call,evaluate,shot,stat,index}){
  const step=async body=>evaluate('(async()=>{const $=s=>document.querySelector(s),frame=()=>new Promise(r=>requestAnimationFrame(r));'+body+'})()');
  const wait=()=>step('await frame();await frame();await frame()');
  const size=quality=>step('const q=$("[data-quality]");q.value='+quality+';q.dispatchEvent(new Event("change",{bubbles:true}));await frame();await frame();return [model.width,model.height]');
  const choose=async a=>{await evaluate("document.querySelector('[data-action=\""+a+"\"]').click()");await wait()};
  const seek=async (a,p)=>step(`const e=$("${a===78?'#outflow-opening':'#travel-input'}");
    window.observedMatrices=new Set();
    e.value=${p};e.dispatchEvent(new Event("input",{bubbles:true}));await frame();await frame();await frame();
    const matrices=[...observedMatrices].sort().join('|'); window.observedMatrices=null;
    let hash=0; for(let k=0;k<matrices.length;k++)hash=Math.imul(hash^matrices.charCodeAt(k),16777619);
    return [e.value,$("output[for="+e.id+"]").textContent,hash,model.getContext('webgl2').getError(),e.parentElement.hidden]`);
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  if(!index)await step('$("[data-bench=training]").click();$("#panel-workshop").open=true;');
  await wait();
  stat.sizes=[await size(0),await size(1)];
  assert.deepEqual(stat.sizes[1],stat.sizes[0].map(n=>n*2));
  if(!index&&['19','20','21'].includes(process.env.NG_QA_PHASE)){
    // Exercise public close-up controls from the default closed state.
    stat.detailViews=[];
    for(const id of ['wingEscape','wingCap','wingSeat','noseLiner','mainRight','rearHinge']){
      const result=await step(`
        const e=$('[data-photo="${id}"]');
        e.click();await frame();await frame();await frame();
        return [e.dataset.photo,model.getContext('webgl2').getError()];
      `);
      assert.deepEqual(result,[id,0]);
      stat.detailViews.push(id);if(process.env.NG_QA_PHASE==="21") await shot(id);
    }
    if(['20','21'].includes(process.env.NG_QA_PHASE)) {
      for (const id of ['noseAxis','wellLeft','wellRight','mainDrive']) {
        const ok = await step(`$('[data-photo="${id}"]').click(); await frame(); await frame();return model.getContext('webgl2').getError();`);
        assert.equal(ok,0);
        stat.detailViews.push(id);if(process.env.NG_QA_PHASE==="21") await shot(id);
      }
    }
    const pressed=a=>step(`return $('[data-action="${a}"]').getAttribute("aria-pressed")`);
    assert.equal(await pressed(24),'true','R2 hinge close-up should deploy the door');
    await shot('r2-fittings');
    await choose(24);
    assert.equal(await pressed(24),'false');
    for(const value of ['true','false']){
      await choose(41);
      assert.equal(await pressed(41),value,'undercarriage toggle');
    }
  }
  stat.travel=[];
  const actions=index?[13,43]:[...Array.from({length:11},(_,i)=>20+i),...Array.from({length:12},(_,i)=>70+i),13,43];
  for(const a of actions){
    await choose(a);
    const hashes=[];
    for(const p of [31,74,46]){
      const [v,out,hash,error,hidden]=await seek(a,p);
      assert.deepEqual([v,out,error,hidden],[String(p),p+'%',0,false],'travel '+a+' '+p);
      hashes.push(hash);
    }
    assert.equal(new Set(hashes).size,3,'immobile '+a);
    stat.travel.push({action:a,hashes});
    if([21,29,43].includes(a)){
      await step('$("#travel-input").scrollIntoView({block:"center"})');
      await shot((index?'engine':'airframe')+'-'+a);
    }
    await choose(a);
    assert.equal(await evaluate('document.querySelector("[data-action=\\\"'+a+'\\\"]").getAttribute("aria-pressed")'),'false');
  }
  assert.deepEqual(await size(0),stat.sizes[0]);
}
run({name:'openings18',instrument,inspect});
