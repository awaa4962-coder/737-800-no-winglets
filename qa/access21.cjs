'use strict';
process.env.NG_QA_PHASE='21';
const run=require('./server17.cjs'),assert=require('node:assert/strict');
function instrument(){}
async function inspect({call,evaluate,shot,stat,index}){
  if(index)return;
  const step=body=>evaluate('(async()=>{const $=s=>document.querySelector(s),frame=()=>new Promise(r=>requestAnimationFrame(r));'+body+'})()');
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await step('$("[data-bench=training]").click();$("#panel-workshop").open=true;await frame();await frame();');
  const list=await step('return [...document.querySelectorAll(".access-bank [data-panel-id]")].map(e=>e.dataset.panelId)');
  assert.equal(new Set(list).size,59);stat.cycle=[];
  for(const view of ['maingear','mainDrive','wellLeft','wellRight','noseLiner','noseAxis']){
    const has=await step(`const v=$('[data-photo="${view}"]');if(!v)return false;v.click();await frame();await frame();await frame();return true`);
    if(has)await shot(view);
  }
  const sample=['112A','117A','311BL','315A','brake-service','412AR','413AL','413BL','414AR','424AR','531BB','532CB','533BB','634BB','cargo-forward','exit-rf','door-r2'];
  for(const key of process.env.QUICK?sample:[...list,...sample.slice(-3)]){
    const action=async(open)=>step(`const e=$('[data-panel-toggle="${key}"]'),g=e.closest("details");
      if(g)g.open=true;e.click();e.scrollIntoView({block:"center"});
      for(let i=0;i<45;i++){await frame();if($("#travel-input").value==="${open?100:0}")break;}
      await frame();await frame();return [e.getAttribute("aria-pressed"),$("#travel-input").value,model.getContext("webgl2").getError()];`);
    assert.deepEqual(await action(true),['true','100',0],key+' open');
    if(sample.includes(key))await shot(key);
    assert.deepEqual(await action(false),['false','0',0],key+' close');
    stat.cycle.push(key);
  }
  const state=()=>step('await frame();await frame();await frame();return Array.from(document.querySelectorAll(".access-bank [data-panel-toggle][aria-pressed=true]"),b=>b.dataset.panelToggle)');
  await step(`$('[data-panel-toggle="414AR"]').click();await frame();await frame()`);
  assert.deepEqual(await state(),["414AR"]);
  await step(`$('[data-action="13"]').click();`);
  assert.deepEqual(await state(),[]);
  await step(`$('[data-panel-toggle="413AL"]').click();`);
  assert.deepEqual(await state(),[]);
  stat.interlocked=true;
}
run({name:'access21',instrument,inspect});