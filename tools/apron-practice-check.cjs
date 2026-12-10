const assert=require('node:assert/strict');

module.exports=async function practice(ctx){
  const {call,run,evalQA,stepTo,photo}=ctx;
  const report={orbit:{},interlocks:{}};
  assert.equal(await evalQA('state.operationMode'),'manual');
  report.vehicleFootprints=await evalQA(`Object.values(a.vehicles.records).map(rec=>{
    const chassis=rec.assets.chassis,mid=chassis.geometry.boundingBox.getCenter(ports.fuel.clone());
    const outer=mid.clone();outer.z=chassis.geometry.boundingBox.max.z+.5;
    rec.root.localToWorld(mid);rec.root.localToWorld(outer);
    return {vehicle:rec.root.name,blocked:!a.vehicles.walkClear(mid.x,mid.y,mid.z,outer),
      canExit:a.vehicles.walkClear(outer.x,outer.y,outer.z,mid)};
  })`);
  assert(report.vehicleFootprints.every(v=>v.blocked&&v.canExit),'Vehicle chassis collision or escape path');
  await evalQA(`(async()=>{
    const q=apronTest,T=await import('three'),m=q.manual=a.pits.manual;
    q.pointOnScreen=point=>{
      const canvas=app.renderer.domElement,rect=canvas.getBoundingClientRect();
      const n=point.clone().project(app.nav.camera);
      const x=rect.left+(n.x+1)*rect.width/2,y=rect.top+(1-n.y)*rect.height/2;
      return {x,y,on:Math.abs(n.x)<.98&&Math.abs(n.y)<.98&&document.elementFromPoint(x,y)===canvas};
    };
    q.dragView=(id,index,locked)=>{
      const plug=parts().connectors[id];
      const from=locked?plug.localToWorld(new T.Vector3(0,-.07,0)):m.tip(id),to=m.target(id);
      const mid=from.clone().lerp(to,.5);
      const angles=locked&&['pca','wing','water'].includes(id)?[[.12,-1,-.16],[.6,-1,-.15],[-.26,-1,.12]]:
        locked&&id==='fuel'?[[0,.13,-1],[1,.26,-.55],[-.55,.2,-1]]:
        id==='pca'?[[-1.6,-.10,2.7],[-2.45,-.06,-1.69],[-1,.01,.18],[.33,.04,1]]:
        id==='water'?[[1.9,-.04,-2.8],[-.45,.07,-1],[.8,.02,1]]:
        id==='bond'?[[.5,.24,-1],[1,.48,-.3],[-.6,.4,-1]]:
        id==='wing'?[[.24,-.20,-1],[1,-.06,-.6],[-1,-.08,-.36]]:
        [[-.64,.46,-1],[.82,.5,-1],[-1,.38,.42],[.2,.14,1],[.2,.10,-1]];
      const offset=new T.Vector3(...angles[index%angles.length]).normalize().multiplyScalar(Math.max(locked?.76:2.05,from.distanceTo(to)*1.63));
      offset.y=Math.max(offset.y,app.ground.position.y+Math.tan(app.ground.rotation.z)*(mid.x+offset.x-app.ground.position.x)+.18-mid.y);
      pose(mid,offset.toArray(),46);app.nav.camera.updateMatrixWorld();
      const camera=app.nav.camera,dir=to.clone().sub(camera.position),ray=new T.Raycaster(camera.position,dir.clone().normalize(),0,Math.max(0,dir.length()-.38));
      return {from:q.pointOnScreen(from),to:q.pointOnScreen(to),targetVisible:!app.picker.pick(ray)};
    };
    q.pristineBuffers=Object.fromEntries(Object.entries(parts().lines).map(([id,l])=>[id,[l.mesh.geometry,l.mesh.geometry.attributes.position.array,l.mesh.geometry.attributes.normal.array]]));
    return m.keys;
  })()`);
  const phase=(id,p)=>stepTo('apronTest.manual.phase('+JSON.stringify(id)+')==='+JSON.stringify(p));
  const click=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()');
  const action=(id,value)=>click('[data-apron-action="'+id+'"]'+(value===undefined?'':'[data-value="'+value+'"]'));
  const lids=id=>click('[data-apron-lid="'+id+'"]');
  const open=async id=>{
    await click('[data-apron-panel="'+id+'"]');
    await stepTo('app.panels.get('+JSON.stringify(id)+').value===1');
  };
  const mouse=(type,p,held=false)=>call('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,
    button:type==='mouseMoved'&&!held?'none':'left',buttons:held?1:0,clickCount:type==='mouseMoved'?0:1});
  const status=id=>evalQA('(({manual:m})=>({phase:m.phase('+JSON.stringify(id)+'),held:m.held,snap:m.canSnap,green:m.targetRing.visible&&m.targetRing.material.color.getHex()===0x31ea89,message:state.message,tip:m.tip('+JSON.stringify(id)+').toArray()}))(apronTest)');
  async function grab(id,unlock=false){
    report.workbenchViews??={};
    if(!unlock&&!report.workbenchViews[id])report.workbenchViews[id]=await require('./apron-focus-check.cjs')(ctx,id);
    let last,coords;
    for(let i=0;i<5;i++){
      coords=await evalQA('apronTest.dragView('+JSON.stringify(id)+','+i+','+unlock+')');
      if(!coords.from.on||(!unlock&&(!coords.to.on||!coords.targetVisible)))continue;
      await mouse('mouseMoved',coords.from);await mouse('mousePressed',coords.from,true);
      last=await status(id);
      if(unlock?last.phase!=='locked':last.held===id)return coords;
      await mouse('mouseReleased',coords.from);
    }
    throw Error('Cannot physically grab '+id+' at '+JSON.stringify({last,coords}));
  }
  async function drag(id,{block,first=false,captureRing=false}={}){
    const {from,to}=await grab(id);
    const start=await status(id);
    for(const f of [.25,.55,.85,1]){
      await mouse('mouseMoved',{x:from.x+(to.x-from.x)*f,y:from.y+(to.y-from.y)*f},true);
      if(first&&f===.55){
        const mid=await status(id);assert.notDeepEqual(mid.tip,start.tip,'Pointer did not pull cable');
        await photo('15-drag');
      }
    }
    const s=await status(id);
    if(block){
      assert(!s.snap&&!s.green&&block.test(s.message),id+' failing interlock '+JSON.stringify(s));
      if(first)await photo('16-shut-panel');
    }else{
      assert(s.snap&&s.green,id+' no magnetic lock available '+JSON.stringify({s,from,to}));
      if(captureRing)await photo('17-magnet');
    }
    await mouse('mouseReleased',to);
    await phase(id,block?'ready':'locked');
    if(!block){
      const errorM=await evalQA('apronTest.manual.tip("'+id+'").distanceTo(apronTest.manual.target("'+id+'"))');
      assert(errorM<.004,'Mating face displaced '+id);
      report.orbit[id]={magneticRing:s.green,errorM};
    }
    return s.message;
  }
  async function unplug(id){
    const {from}=await grab(id,true);await mouse('mouseReleased',from);
    await phase(id,'ready');report.orbit[id].unplugged=true;
  }
  await lids('power');await phase('power','ready');
  // Drop away from every socket. Verify the active camera stayed fixed, the
  // disconnected plug reeled home and the aircraft door did not open itself.
  {
    const {from,to}=await grab('power'),away={x:from.x+(to.x-from.x)*.18,y:from.y+(to.y-from.y)*.18};
    const before=await evalQA('app.nav.camera.matrixWorld.toArray()');
    assert.equal(await evalQA('app.nav.controls.enabled'),false);
    assert.equal(await evalQA('a.pits.manual.busy'),false,'A stationary held cable requested continuous frames');
    await mouse('mouseMoved',away,true);
    assert(!(await status('power')).snap);
    await mouse('mouseReleased',away);await phase('power','ready');
    assert(await evalQA('app.nav.controls.enabled&&!state.connected.power'));
    assert.deepEqual(await evalQA('app.nav.camera.matrixWorld.toArray()'),before);
    report.orbitCameraLocked=true;
  }
  report.interlocks.shutPanel=await drag('power',{block:/盖板/,first:true});
  assert.equal(await evalQA('app.panels.get("external-power").target'),0);
  await open('external-power');await drag('power',{captureRing:true});
  assert(await evalQA('state.connected.power&&physical().p19[0]>1'));
  for(const [id,panel] of [['pca','conditioned-air'],['water','potable-water']]){
    await lids(id);await phase(id,'ready');await open(panel);await drag(id);
    assert(await evalQA('state.connected.'+id));
  }
  await action('fuel',true);await stepTo('state.vehicles.fuel.travel===1');
  await action('start');
  assert(await evalQA('!state.fuel.filling&&/搭接|接地/.test(state.message)'));
  await evalQA('pose(a.vehicles.anchors().bond,[4,2,-6],44)');
  await run("document.querySelector('[data-apron-message]').scrollIntoView({block:'center'})");
  await photo('20-no-bond');
  await action('platform',true);await phase('wing','ready');await open('pressure-refuel');
  report.interlocks.unbonded=await drag('wing',{block:/搭接/});
  await drag('bond');assert(await evalQA('parts().warning.visible&&state.bond===1'));
  report.interlocks.noHydrant=await drag('wing',{block:/供油管/});
  await lids('fuel');await phase('fuel','ready');await drag('fuel');
  assert(await evalQA('parts().roller.visible&&state.pits.fuel.hose===1'));
  await drag('wing');assert(await evalQA('state.wingHose===1'));
  report.switches=await require('./apron-valve-input-check.cjs')(ctx);
  for(const id of ['wing','fuel','bond','water','pca','power'])await unplug(id);
  report.sameBuffers=await evalQA(`Object.entries(parts().lines).every(([id,l])=>{
    const [g,p,n]=apronTest.pristineBuffers[id];
    return l.mesh.geometry===g&&g.attributes.position.array===p&&g.attributes.normal.array===n;
  })`);
  assert(report.sameBuffers,'Dragging or retracting replaced GPU storage');
  await action('reset');await stepTo('apronTest.manual.keys.every(id=>apronTest.manual.phase(id)==="stowed")');
  report.walk=await require('./walk-practice-check.cjs')(ctx);
  await action('reset');
  return report;
};
