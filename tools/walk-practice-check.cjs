const assert=require('node:assert/strict');

module.exports=async function walkPractice({call,run,evalQA,stepTo,photo}){
  const report={};
  const button=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()');
  const key=(code,down)=>call('Input.dispatchKeyEvent',{
    type:down?'rawKeyDown':'keyUp',code,key:code.startsWith('Shift')?'Shift':code.at(-1).toLowerCase(),
    windowsVirtualKeyCode:code.startsWith('Shift')?16:code.charCodeAt(code.length-1)
  });
  const tap=async code=>{await key(code,true);await key(code,false);};
  const mouse=(type,x,y,buttons=0)=>call('Input.dispatchMouseEvent',{type,x,y,buttons,button:type==='mouseMoved'&&!buttons?'none':'left',clickCount:1});
  const settle=()=>evalQA('(()=>{for(let i=0;i<20;i++)app.nav.advanceFlight(.1);a.advance(0);app.nav.camera.updateMatrixWorld();})()');
  const station=async name=>{await button('[data-station="'+name+'"]');await settle();};
  const phase=(id,s)=>stepTo('a.pits.manual.phase('+JSON.stringify(id)+')==='+JSON.stringify(s));
  async function lookAt(point){
    for(let i=0;i<18;i++){
      const {x,y,dx,dy}=await evalQA(`(()=>{
        const camera=app.nav.walker.camera,direction=(${point}).clone().sub(camera.position);
        const yaw=Math.atan2(-direction.x,-direction.z),pitch=Math.atan2(direction.y,Math.hypot(direction.x,direction.z));
        const bounds=app.renderer.domElement.getBoundingClientRect();
        return {x:bounds.left+bounds.width*.45,y:bounds.top+bounds.height*.43,
          dx:-Math.atan2(Math.sin(yaw-camera.rotation.y),Math.cos(yaw-camera.rotation.y))/.004,
          dy:(camera.rotation.x-pitch)/.004};
      })()`);
      // Stopping inside the six-pixel click slop also prevents a final tiny
      // aiming adjustment from being interpreted as dropping a held connector.
      if(Math.hypot(dx,dy)<7)return;
      await mouse('mouseMoved',x,y);await mouse('mousePressed',x,y,1);
      const factor=Math.min(1,78/Math.max(Math.abs(dx),Math.abs(dy)));
      await mouse('mouseMoved',x+dx*factor,y+dy*factor,1);await mouse('mouseReleased',x+dx*factor,y+dy*factor);
    }
    throw Error('Could not aim the walk camera at '+point+' '+JSON.stringify(await evalQA(`(()=>{
      const cam=app.nav.walker.camera,r=app.renderer.domElement.getBoundingClientRect(),p=(${point}).clone().sub(cam.position);
      const el=document.elementFromPoint(r.x+r.width*.45,r.y+r.height*.43);
      return {at:cam.position.toArray(),direction:cam.getWorldDirection(p.clone()).toArray(),targetDirection:p.normalize().toArray(),element:el?.id||el?.nodeName};
    })()`)));
  }
  async function measure(code,dt=.125){
    await key(code,true);
    try{
      return await evalQA(`(()=>{
        const w=app.nav.walker,p=w.camera.position.clone();
        w.tick(${dt});const end=w.camera.position,id=a.pits.manual.held;
        let tipError;
        if(id){a.advance(0);tipError=parts().connectors[id].position.distanceTo(a.pits.manual.tip(id));}
        return {distance:Math.hypot(end.x-p.x,end.z-p.z),speed:w.speed,status:document.querySelector('#walk-status').textContent,tipError};
      })()`);
    }finally{await key(code,false);}
  }
  function expectSpeed(sample,rate){
    assert.equal(sample.speed,rate);assert(Math.abs(sample.distance-rate*.125)<.001,JSON.stringify(sample));
  }
  await run("document.querySelector('#viewport').scrollIntoView({block:'center'})");
  await button('[data-mode="walk"]');await settle();
  assert(await evalQA('app.nav.walker.active&&!document.querySelector("#walk-apron-stations").hidden'));
  await station('apron-fuel');
  // A focused control in the workbench must leave walking shortcuts usable.
  await run("document.querySelector('[data-apron-focus=bond]').focus({preventScroll:true})");
  expectSpeed(report.walk=await measure('KeyW'),2.6);
  await key('ShiftRight',true);
  try{
    expectSpeed(report.shift=await measure('KeyD'),5.8);
    await lookAt('ports.fuel');await photo('19-run');
  }
  finally{await key('ShiftRight',false);}
  await button('#walk-run');expectSpeed(report.toggle=await measure('KeyS'),5.8);
  await tap('KeyC');expectSpeed(report.crouchFast=await measure('KeyA'),2.2);
  await button('#walk-run');expectSpeed(report.crouch=await measure('KeyW'),1.3);

  // Probe both obstacles with a single long frame that would put a player
  // beyond the obstacle if the solver sampled only its destination.
  async function sprintAt(x,z){
    await evalQA(`app.nav.enterWalk({at:[${x},${z}],look:[${x},1.65,0]})`);await settle();
    await key('ShiftLeft',true);await key('KeyW',true);
    try{return await evalQA(`(()=>{
      const w=app.nav.walker,p=w.camera.position;
      const before=p.z;w.tick(1);const after=p.z;w.tick(1);
      return {before,after,repeat:p.z,speed:w.speed};
    })()`);}finally{await key('KeyW',false);await key('ShiftLeft',false);}
  }
  report.skinStop=await sprintAt(-15.6337,2.4);
  assert(report.skinStop.after>1&&report.skinStop.after<1.6&&Math.abs(report.skinStop.repeat-report.skinStop.after)<.2,JSON.stringify(report.skinStop));
  report.wheelStop=await sprintAt(-.0381,5.4);
  const outside=(225/2+(34+16.5)/2+6)*.0254;
  assert.equal(report.wheelStop.speed,5.8);
  assert(report.wheelStop.after>=outside-.001&&report.wheelStop.after<=outside+.201,'Walk crossed main tire: '+JSON.stringify(report.wheelStop));
  assert(Math.abs(report.wheelStop.repeat-report.wheelStop.after)<.20,JSON.stringify(report.wheelStop));
  report.nacelleStop=await sprintAt((534-708.5)*.0254,7.60);
  const engineSidewall=(191.5+53)*.0254;
  assert(report.nacelleStop.after>=engineSidewall-.001&&report.nacelleStop.after<=engineSidewall+.21&&
    Math.abs(report.nacelleStop.repeat-report.nacelleStop.after)<.20,'Walk crossed nacelle '+JSON.stringify(report.nacelleStop));
  await station('apron-power');
  // Click the real hinged lid at the shortcut's aim point; then aim the
  // first-person camera at the 114AR exterior and open it using the E key.
  const lid=await evalQA(`(()=>{
    const p=parts().pitBodies.power.getWorldPosition(ports.power.clone());p.y+=.035;
    return apronTest.pointOnScreen(p);
  })()`);
  assert(lid.on,'Power well must be visible from its walk station');
  await mouse('mousePressed',lid.x,lid.y,1);await mouse('mouseReleased',lid.x,lid.y);
  await phase('power','ready');
  const leaf="app.panels.get('external-power')";
  await lookAt('ports.power');await tap('KeyE');await stepTo(leaf+'.value===1');
  await lookAt('a.pits.manual.tip("power")');await tap('KeyE');
  assert.equal(await evalQA('a.pits.manual.held'),'power','Grab real 400 Hz connector via E');
  await lookAt('app.nav.walker.camera.position.clone().add(ports.power.clone().set(-10,0,-13))');
  const cableState=()=>evalQA(`(()=>{
    const m=a.pits.manual,w=app.nav.walker,source=m.source('power'),tip=m.tip('power');
    return {p:w.camera.position.toArray(),tipDistance:source.distanceTo(tip),length:m.limit('power'),
      held:m.held,prompt:document.querySelector('#apron-operation-hint').textContent};
  })()`);
  const from=await cableState();
  assert.equal(from.held,'power','Turning to the open apron must retain the grip');
  await key('ShiftLeft',true);
  try{
    await measure('KeyW',2.5);
    const atLimit=await cableState(),blocked=await measure('KeyW',.8);
    const inward=await measure('KeyS',.25),after=await cableState();
    const travelled=Math.hypot(atLimit.p[0]-from.p[0],atLimit.p[2]-from.p[2]);
    report.leash={limitM:atLimit.length,tipDistanceM:atLimit.tipDistance,travelledM:travelled,
      blockedStepM:blocked.distance,inwardStepM:inward.distance,retractedM:atLimit.tipDistance-after.tipDistance};
    assert.equal(atLimit.held,'power');assert.equal(after.held,'power');
    assert(travelled>5&&atLimit.tipDistance<=atLimit.length+.001&&atLimit.tipDistance>atLimit.length-.55,JSON.stringify(report.leash));
    assert(blocked.distance<.015&&/最大长度/.test(atLimit.prompt),'Payout limit without a player stop or prompt '+JSON.stringify({atLimit,blocked}));
    assert(inward.distance>1&&report.leash.retractedM>.75,'Unable to walk back from the payout limit');
  }finally{await key('ShiftLeft',false);}
  await tap('KeyR');await phase('power','ready');
  await station('apron-power');
  await lookAt('a.pits.manual.tip("power")');await tap('KeyE');
  assert.equal(await evalQA('a.pits.manual.held'),'power');
  const tip0=await evalQA('a.pits.manual.tip("power").toArray()');
  // Take real steps tangent to the nose before facing the exposed power socket.
  await key('ShiftLeft',true);
  try{report.singleFrameTipError=(await measure('KeyA',.12)).tipError;}finally{await key('ShiftLeft',false);}
  assert(report.singleFrameTipError<1e-5,'Lag between hand and rendered connector');
  await evalQA('a.advance(0)');await lookAt('a.pits.manual.target("power")');await photo('18-carry');
  const target=await evalQA('a.pits.manual.target("power").toArray()');
  const tip1=await evalQA('a.pits.manual.tip("power").toArray()');
  report.carryTipTravel=Math.hypot(...tip1.map((v,i)=>v-tip0[i]));
  assert(report.carryTipTravel>.2,'Held connector did not follow player');
  for(let i=0;i<14&&!await evalQA('a.pits.manual.canSnap');i++){
    await measure('KeyW',.08);await evalQA('a.advance(0)');
  }
  assert(await evalQA('a.pits.manual.canSnap'),JSON.stringify({target,tip1}));
  await tap('KeyE');await phase('power','locked');assert(await evalQA('state.connected.power'));
  report.firstPerson={openedLidByClick:true,opened114ARByE:true,cancelledByR:true,connectedByE:true};
  await button('#leave-walk');await settle();
  return report;
};
