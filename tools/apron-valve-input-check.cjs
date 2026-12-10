const assert=require('node:assert/strict');

// Compose a camera view of the actual levers, with the hose connected and
// the dispenser platform raised. Work in rack coordinates (local inches).
async function aimAtBoard(){
  const T=await import('three');
  const {app,parts,pose,frame}=window.apronTest;
  const rack=parts().fixtures.fuel,board=rack.apronFuel,canvas=app.renderer.domElement;
  const local=(x,y,z)=>rack.localToWorld(new T.Vector3(x,y,z));
  app.scene.updateMatrixWorld(true);
  const face=local(3,.1,1),up=new T.Vector3(0,1,0).transformDirection(rack.matrixWorld);
  const tips=board.switches.map(o=>o.localToWorld(new T.Vector3(0,-.20,.61)));
  const blockers=[];
  app.apron.vehicles.records.fuel.root.traverseVisible(o=>{if(o.isMesh)blockers.push(o);});
  const ray=new T.Raycaster(),v=new T.Vector3();
  function seesSwitch(eye,point,index){
    v.subVectors(point,eye);ray.far=v.length()+.008;ray.set(eye,v.normalize());
    if(ray.intersectObjects(blockers,false).length)return false;
    const picked=app.picker.pick(ray);
    for(let o=picked;o;o=o.parent)if(o.userData.apronValve!==undefined)return o.userData.apronValve===index;
    return false;
  }
  let eye;
  for(const depth of [28,34,22,40,17]){
    for(const dx of [0,5,-6,11,-11]){
      for(const dy of [2,-3,6,-7]){
        const trial=local(3+dx,dy,depth);
        if(tips.every((point,i)=>seesSwitch(trial,point,i))){eye=trial;break;}
      }
      if(eye)break;
    }
    if(eye)break;
  }
  if(!eye)throw Error('P15: three real guarded toggles inaccessible from below the open panel');
  pose(face,eye.clone().sub(face).toArray(),43,up.toArray());await frame();
  const rect=canvas.getBoundingClientRect();
  return tips.map(tip=>{
    const p=tip.clone().project(app.nav.camera);
    const x=rect.left+(p.x+1)*rect.width/2,y=rect.top+(1-p.y)*rect.height/2;
    if(Math.abs(p.x)>=1||Math.abs(p.y)>=1||document.elementFromPoint(x,y)!==canvas)
      throw Error('P15 physical switch covered or outside viewport '+JSON.stringify({x,y,element:document.elementFromPoint(x,y)?.outerHTML?.slice(0,140)}));
    return {x,y};
  });
}

module.exports=async function checkValveClicks({call,run,evalQA,stepTo,photo}){
  const pre=await evalQA('({mode:state.operationMode,platform:state.vehicles.fuel.lift,bond:state.bond,feed:state.pits.fuel.hose,wing:state.wingHose,levels:state.fuel.levels.slice()})');
  assert.deepEqual([pre.mode,pre.platform,pre.bond,pre.feed,pre.wing],['manual',1,1,1,1],'Manual P15 exercise requires a raised platform and both fuel lines bonded/locked');
  const targets=pre.levels.map((v,i)=>Math.ceil(v)+[150,180,210][i]);
  await evalQA(`((targets)=>targets.forEach((n,i)=>{
    const field=document.querySelector('[data-apron-target="'+i+'"]');field.value=n;
    field.dispatchEvent(new Event('change',{bubbles:true}));
  }))(${JSON.stringify(targets)})`);
  async function click(point){
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
    await call('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',buttons:0,clickCount:1});
  }
  function snapshot(){
    return evalQA(`({valves:state.fuel.valves.slice(),checks:[...document.querySelectorAll('[data-apron-valve]')].map(n=>n.checked),
      angles:parts().fuelPanel.switches.map(n=>n.rotation.x),blue:physical().blue})`);
  }
  const baseline=await snapshot();
  assert.deepEqual(baseline.valves,[false,false,false],'P15 valves must start closed');
  const states=[];
  for(const enabled of [true,false,true]){
    // The movable lever changes position. Re-project its visible stem for
    // each pass, rather than targeting a rectangle painted on the panel.
    const points=await run('('+aimAtBoard.toString()+')()');
    for(let i=0;i<3;i++){
      const expected=states.at(-1)?.valves.slice()??baseline.valves.slice();
      expected[i]=enabled;
      await click(points[i]);
      await evalQA('await a.advance(.025)');
      const s=await snapshot();
      assert.deepEqual(s.valves,expected,'Physical P15 click on '+['MAIN 1','CENTER','MAIN 2'][i]+' missed or changed an adjacent tank; pixels '+JSON.stringify(points[i]));
      assert.deepEqual(s.checks,expected,'Cockpit workbench checkbox mismatch after physical P15 click');
      assert.deepEqual(s.blue.map(v=>v>1),expected,'VALVE OPEN lens mismatch');
      assert.deepEqual(s.angles.map(v=>Math.abs(v)>.2),expected,'Movable chrome lever mismatch');
      states.push(s);
    }
  }
  const before=await evalQA('physical()');
  await run("document.querySelector('[data-apron-action=start]').click()");
  await stepTo('state.fuel.filling&&state.fuel.levels.every((n,i)=>n>'+JSON.stringify(pre.levels)+'[i]+6)');
  const flowing=await evalQA('physical()');
  assert(flowing.pixels.every((hash,i)=>hash!==before.pixels[i]),'Live P15 LCD pixels did not change on all three channels');
  assert(flowing.fuelDigits.every((n,i)=>Math.abs(Number(n)-flowing.actualLevels[i]*2.20462262)<18),'P15 displays do not follow delivered fuel mass in pounds');
  await run("document.querySelector('[data-apron-target]').scrollIntoView({block:'center'})");
  await photo('manual-p15-switches');
  await stepTo('state.fuel.completed&&!state.fuel.filling&&state.fuel.levels.every((n,i)=>Math.abs(n-state.fuel.targets[i])<.01)',600);
  await evalQA('await a.advance(.13)');
  const final=await snapshot();
  assert.deepEqual(final.valves,[false,false,false]);
  assert.deepEqual(final.checks,final.valves);
  assert(final.blue.every(value=>value===0)&&final.angles.every(value=>value===0),'A P15 valve remained illuminated or physically open at target');
  return {physicalClicks:states.length,transitions:states.map(s=>s.valves),initialKg:pre.levels,targetsKg:targets,liveKg:flowing.actualLevels,liveLb:flowing.fuelDigits,final};
};
