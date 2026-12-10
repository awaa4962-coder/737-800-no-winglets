const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

module.exports=async function training({call,run,capture,folder,ready,viewer,errors,remoteRequests}){
  const press=selector=>run('document.querySelector('+JSON.stringify(selector)+').click()');
  const settle=()=>run('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
  const assert=async(expr,msg)=>{if(!await run(expr))throw Error(msg)};
  async function until(expr){
    const end=Date.now()+45000;
    while(Date.now()<end){if(await run(expr))return;await delay(120)}
    throw Error('Training timed out on '+expr);
  }
  const shots=[];
  async function shot(name){
    await settle();
    const frame=await run(`(()=>{const {renderer,scene,cam}=inspection,gl=renderer.getContext();
      if(gl.isContextLost())return 'WebGL context lost';
      if(!renderer.domElement.isConnected)return 'Visible WebGL canvas was detached from the page';
      renderer.render(scene,cam);gl.finish();
      if(gl.drawingBufferWidth<200||gl.drawingBufferHeight<200)return 'Small buffer '+[gl.drawingBufferWidth,gl.drawingBufferHeight,JSON.stringify(renderer.domElement.getBoundingClientRect())];
      const rgba=new Set(),w=gl.drawingBufferWidth,h=gl.drawingBufferHeight,pixels=new Uint8Array(w*h*4);
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      for(let y=1;y<12;y++)for(let x=1;x<16;x++){const k=(Math.floor(h*y/12)*w+Math.floor(w*x/16))*4;rgba.add(pixels.slice(k,k+4).join(','))}
      if(rgba.size<4)return 'Empty WebGL pixels '+JSON.stringify({samples:[...rgba],cam:cam.position.toArray(),aim:inspection.orbit.target.toArray(),renderer:renderer.info.render,rect:renderer.domElement.getBoundingClientRect(),width:gl.drawingBufferWidth,height:gl.drawingBufferHeight});
      return renderer.info.render.triangles>5000?'ok':'Empty draw '+renderer.info.render.triangles})()`);
    if(frame!=='ok'||errors.length)throw Error(name+' '+frame+' '+errors.slice(-2).join(' '));
    await capture(path.join(folder,name+'.png'));shots.push(name);
  }
  async function go(point,direction,meters){
    await run('inspection.pose('+[point,direction,meters].map(JSON.stringify).join(',')+')');await settle();
  }
  const language=lang=>run("(()=>{const s=document.getElementById('term-language');s.value="+JSON.stringify(lang)+";s.dispatchEvent(new Event('change'))})()");
  const servicePositions=await run("(async()=>({...((await import('maintenance-props')).serviceLocations)}))()");
  await run('('+installCameraProbe.toString()+')()');
  await press('[data-photo=wingLower]');await press('[data-photo=quarter]');
  await until('inspection.cam && inspection.orbit');
  await run("window.originalTrainingCanvas=document.querySelector('#viewport canvas')");
  await language('bi');await press('#classroom-mode');await press('[data-photo=windshield]');
  await press('#classroom-mode');await press('[data-photo=quarter]');
  await assert("document.querySelector('#viewport canvas')===originalTrainingCanvas&&originalTrainingCanvas.isConnected&&!inspection.renderer.getContext().isContextLost()",'Canvas lost during photo, language and classroom switches');
  await run(`window.layerOn=k=>inspection.scene.getObjectByName('training-layer-'+k)?.visible===true;
    window.score=()=>Number(document.querySelector('#lesson-card [data-score]')?.dataset.score);
    window.byIdNodes=(field,value)=>{const out=[];inspection.scene.traverse(o=>{if(o.userData[field]===value)out.push(o)});return out};
    window.vis=o=>{while(o){if(!o.visible)return false;o=o.parent}return true};
    window.quarterOpen=()=>!!inspection.core();
    window.openCowls=()=>inspection.scene.getObjectsByProperty('name','fan-cowl-door').filter(o=>o.quaternion.w<.997).length;
  `);
  await assert("!['hazards','zones','service'].some(layerOn)&&openCowls()===0&&!document.querySelector('[data-prop][aria-pressed=true]')",'Initial training configuration');
  await press('[data-bench=training]');await language('bi');
  for(const key of ['hazards','zones','service']){
    await press('[data-overlay='+key+']');
    await assert("['hazards','zones','service'].every(k=>layerOn(k)===(k==="+JSON.stringify(key)+"))",'Independent layer '+key);
    await press('[data-overlay='+key+']');
  }
  await press('[data-overlay=hazards]');await press('[data-overlay=zones]');
  await assert("inspection.scene.getObjectsByProperty('name','idle-intake-hazard').length===2&&[100,200,300,400,500,600,700,800].every(n=>inspection.scene.getObjectByName('zone-'+n))",'Zone extent or labels');
  await go([680,738,0],[.18,.97,.16],79);await shot('01-zones-plan');
  await go([695,763,0],[-.66,.77,.60],76);await shot('02-zones-iso');
  await press('[data-overlay=hazards]');await press('[data-overlay=zones]');await press('[data-overlay=service]');
  await shot('03-service-map');await press('[data-overlay=service]');

  await press('[data-preset=parked]');
  await assert("['chocks','cones','downlockPins','bypassPin','pitotCovers'].every(k=>document.querySelector('[data-prop='+k+']').getAttribute('aria-pressed')==='true')",'Parked configuration');
  await go([92.1,742.5,9.3],[.87,-.32,-.50],1);await shot('04-nose-pins');
  await go([-10.3,825,35.3],[-.20,.12,1],1.05);await shot('05-pitot-covers');
  await go([713.5,713.2,-106.5],[1,-.12,-.30],.52);await shot('06-main-brake');
  await go([510,748,-230],[-.81,.34,-.56],19);await shot('07-chocks-cones');
  await press('[data-preset=powered]');
  await assert("document.querySelector('[data-prop=lights]').getAttribute('aria-pressed')==='true' && !document.querySelector('[data-prop=chocks][aria-pressed=true]')",'Powered configuration');
  await press('[data-preset=cowl]');await until('openCowls()===2&&!quarterOpen()');
  await press('[data-engine-side="-1"]');await until('quarterOpen()&&openCowls()===0');
  await press('[data-cowl="-1"]');await until('!quarterOpen()&&openCowls()===2');
  await press('[data-preset=landing]');await until("openCowls()===0&&document.querySelector('#reverse-status').dataset.phase==='deployed'");
  await press('[data-cowl="-1"]');await until("openCowls()===2&&document.querySelector('#reverse-status').dataset.phase==='stowed'");
  await press('[data-bench=training]');await press('#dismiss-inspect');await go([516,771,-191],[-.82,.33,.49],4.5);await shot('08-open-cowls');
  await go([517,742,-160],[.12,-.50,.85],1.1);await shot('09-agb-idg');
  await go([521,751.5,-228.9],[.1,-.55,-.83],1.1);await shot('10-oil-tank');
  await press('#training-reset');await press('#fuel-open');
  await assert("document.querySelector('#fuel-open').getAttribute('aria-pressed')==='true'",'Refuel panel');
  await go(servicePositions['pressure-refuel'],[-.35,-.76,-.4],2.35);await shot('11-refuel');
  // Probe both sides of every real quantity readout. The face shares its
  // fixture's transform after static batching; its print UV is the datum.
  await go([687,805,-303],[-.25,-.93,-.42],1.72);
  const refuelSightlines=await run(`(async()=>{
    const T=await import('three'),{scene,cam}=inspection,meshes=[];
    const aircraft=scene.children.find(o=>o.children.some(c=>c.userData.part));
    aircraft.traverseVisible(o=>{if(o.isMesh&&o.material.opacity!==0)meshes.push(o)});
    const board=meshes.find(o=>o.material.name==='Fuel service P15 teaching face');
    if(!board)throw Error('Missing P15 printed quantity display');
    const {position,uv}=board.geometry.attributes,ix=board.geometry.index;
    const a=new T.Vector2(),b=new T.Vector2(),c=new T.Vector2(),screen=new T.Vector3();
    const pixels=board.material.map.image,ctx=pixels.getContext('2d');
    return [90,238,386].flatMap(x=>{
      const ink=ctx.getImageData(x-35,66,70,25).data;
      let low=255,high=0;
      for(let i=1;i<ink.length;i+=4){low=Math.min(low,ink[i]);high=Math.max(high,ink[i]);}
      if(high-low<60)throw Error('Missing digits at P15 quantity window '+x);
      return [-17,17].map(dx=>{
        const q=new T.Vector2((x+dx)/512,1-79/256);
        for(let i=0;i<ix.count;i+=3){
          const v=[ix.getX(i),ix.getX(i+1),ix.getX(i+2)];
          a.fromBufferAttribute(uv,v[0]);b.fromBufferAttribute(uv,v[1]);c.fromBufferAttribute(uv,v[2]);
          const ab=b.clone().sub(a),ac=c.clone().sub(a),aq=q.clone().sub(a),det=ab.cross(ac);
          if(Math.abs(det)<1e-10)continue;
          const u=aq.cross(ac)/det,w=ab.cross(aq)/det;
          if(u<0||w<0||u+w>1)continue;
          const p=new T.Vector3().fromBufferAttribute(position,v[0]).multiplyScalar(1-u-w)
            .addScaledVector(new T.Vector3().fromBufferAttribute(position,v[1]),u)
            .addScaledVector(new T.Vector3().fromBufferAttribute(position,v[2]),w);
          board.localToWorld(p);screen.copy(p).project(cam);
          if(Math.abs(screen.x)>=1||Math.abs(screen.y)>=1||Math.abs(screen.z)>=1)return 'offscreen';
          const ray=new T.Raycaster(cam.position,p.clone().sub(cam.position).normalize());
          const hit=ray.intersectObjects(meshes,false)[0];
          return hit?.object===board && hit.point.distanceTo(p)<.00025?'clear':(hit?.object.material.name||'blocked');
        }
        return 'unmapped';
      });
    });
  })()`);
  if(refuelSightlines.length!==6||!refuelSightlines.every(name=>name==='clear'))
    throw Error('Pressure refueling readouts obstructed: '+refuelSightlines);
  await press('#fuel-open');await press('#dismiss-inspect');
  await go(servicePositions['potable-water'],[.18,-.65,-.74],2.65);await shot('12-potable-water');
  await go(servicePositions['lavatory-service'],[-.18,-.65,.74],2.65);await shot('13-lavatory');
  const apuDoor=await run("(async()=>{const T=await import('three'),o=inspection.scene.getObjectByName('apu-inlet-door'),body=inspection.scene.children.find(n=>n.children.some(c=>c.userData.part));return body.worldToLocal(new T.Box3().setFromObject(o,true).getCenter(new T.Vector3())).toArray()})()");
  await go(apuDoor,[.1,-.05,-1],2.1);await shot('14-apu-inlet');
  await press('[data-photo=windshield]');await shot('15-windshield');
  await press('[data-environment=hangar]');await press('[data-photo=flightDeck]');
  await until("document.querySelector('.viewer.in-hangar')!==null");await shot('16-flight-deck');
  await press('[data-environment=studio]');
  await press('[data-bench=training]');await press('#walk-start');
  const stationNames=[];
  for(let i=1;i<=12;i++){
    const meta=await run("document.querySelector('#lesson-card .lesson-meta').textContent");
    if(!meta.includes('Station '+i+' / 12'))throw Error('Station order '+meta);
    await assert("document.getElementById('viewport').dataset.mode==='walk'",'No walk camera at '+i);
    stationNames.push(await run("document.querySelector('#lesson-card h3').textContent"));
    await press('#walk-check');
    if(i===5)await shot('17-walk-station');
    if(i<12)await press('#walk-next');
  }
  await assert("document.querySelector('#lesson-card progress').value===12",'Station progress');
  await press('#walk-prev');await assert("document.querySelector('#lesson-card .lesson-meta').textContent.includes('Station 11')",'Previous station');
  await language('en');await assert("!/[一-鿿]/.test(document.querySelector('#lesson-card').textContent)",'English-only terminology');
  await language('bi');await press('#walk-stop');
  await press('[data-bench=catalog]');await run("document.querySelector('[data-inspect=radome]').closest('details').open=true");
  await press('[data-inspect=radome]');await press('#classroom-mode');
  await assert("document.body.classList.contains('classroom')&&!document.querySelector('#ata-inspect-card').hidden&&document.querySelector('#ata-inspect-card').dataset.inspectId==='radome'",'Classroom projection');
  await shot('18-classroom');await press('#classroom-mode');
  await shot('19-ata-workbench');await press('#dismiss-inspect');

  await press('[data-bench=training]');await press('#quiz-start');
  await assert("score()===0",'Initial quiz score');
  const faults=await run("Array.from(new Set(inspection.scene.getObjectsByProperty('visible',true).filter(o=>o.userData.trainingFault&&vis(o)).map(o=>o.userData.trainingFault)))");
  if(faults.length!==3)throw Error('Expected three distinct injected faults: '+faults);
  await press('#quiz-locate');await shot('20-quiz');
  const picked=await scoreVisibleFaults({run,call,press,settle,until,faults});
  await shot('21-quiz-complete');await press('#training-reset');
  await assert("!document.querySelector('#lesson-card [data-score]') && !inspection.scene.getObjectsByProperty('visible',true).some(o=>o.userData.trainingFault&&vis(o))",'Quiz reset');
  const geometry=await run('('+require('./training-geometry.cjs').toString()+')('+require('./mesh-clearance.cjs').toString()+')');
  const lesson=new URL('CFM56-7B 发动机剖视.html',viewer).href;
  await call('Page.navigate',{url:lesson});await until("document.querySelector('.webgl-unavailable')?.hidden===true&&document.querySelector('#load')?.hidden===true&&!!document.querySelector('#model')");
  await press('#next');
  if(await run("!!document.querySelector('#sources,#offline-review,#reference,a[href^=http]')"))throw Error('Reference UI on standalone engine page');
  if(errors.length||remoteRequests.length)throw Error(JSON.stringify({errors,remoteRequests}));
  return {geometry,refuelSightlines,stations:stationNames,faultsPicked:picked,images:shots,consoleErrors:errors,externalRequests:remoteRequests};
};

// Find a physically visible point on a requested fitting from the current camera.
// The score itself is awarded only through the real canvas pointer handler.
async function projectedHits(attribute,values){
  const T=await import('three'),{scene,cam,renderer}=inspection;
  cam.updateMatrixWorld();scene.updateMatrixWorld();
  const rect=renderer.domElement.getBoundingClientRect();
  const root=scene.children.find(o=>o.children.some(c=>c.userData.part)),parts=[];
  function key(o){for(;o;o=o.parent)if(o.userData[attribute])return o.userData[attribute]}
  root.traverseVisible(o=>{
    if(!o.isMesh)return;
    const shape=o.isInstancedMesh?o:o.geometry;
    if(!shape.boundingBox)shape.computeBoundingBox();
    parts.push({o,id:key(o),bounds:shape.boundingBox.clone().applyMatrix4(o.matrixWorld)});
  });
  const ray=new T.Raycaster(),candidate=new T.Vector3(),world=new T.Vector3(),found=[];
  for(const {o,id,bounds} of parts.filter(v=>values.includes(v.id))){
    if(found.some(v=>v.id===id))continue;
    const pos=o.geometry.attributes.position;
    const box=bounds.getCenter(new T.Vector3());
    for(let i=-1;i<18;i++){
      if(i<0)world.copy(box);
      else world.fromBufferAttribute(pos,Math.floor(i*pos.count/18)).applyMatrix4(o.matrixWorld).lerp(box,.025);
      const p=world.clone().project(cam);
      if(Math.abs(p.x)>.98||Math.abs(p.y)>.98||Math.abs(p.z)>=1)continue;
      const x=rect.left+(1+p.x)*rect.width/2,y=rect.top+(1-p.y)*rect.height/2;
      if(document.elementFromPoint(x,y)!==renderer.domElement)continue;
      ray.setFromCamera(p,cam);ray.far=Infinity;
      const limit=world.distanceTo(ray.ray.origin)+.04,possible=[];
      for(const part of parts){
        if(!ray.ray.intersectBox(part.bounds,candidate))continue;
        const near=part.bounds.containsPoint(ray.ray.origin)?0:candidate.distanceTo(ray.ray.origin);
        if(near<limit)possible.push([near,part]);
      }
      possible.sort((a,b)=>a[0]-b[0]);let nearest=Infinity,hitId;
      for(const [near,part] of possible){
        if(near>nearest+.00015)break;
        const hits=[];part.o.raycast(ray,hits);
        for(const hit of hits)if(hit.distance<nearest-.00015||hit.distance<=nearest+.00015&&part.id&&!hitId){
          nearest=hit.distance;hitId=part.id;
        }
      }
      if(hitId===id){found.push({id,x,y});break;}
    }
  }
  return found;
}
async function canvasClick(call,x,y){
  for(const type of ['mousePressed','mouseReleased'])
    await call('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
}
async function scoreVisibleFaults({run,call,press,settle,until,faults}){
  const found=[];
  for(let attempt=0;attempt<10&&found.length<3;attempt++){
    const remaining=faults.filter(f=>!found.includes(f));
    await press('#quiz-locate');await settle();
    const options=await run('('+projectedHits.toString()+')("trainingFault",'+JSON.stringify(remaining)+')');
    if(!options.length)continue;
    const {id,x,y}=options[0];await canvasClick(call,x,y);
    found.push(id);await until('score()==='+found.length);
    await canvasClick(call,x,y);await until('score()==='+found.length);
  }
  if(found.length!==3)throw Error('Unreachable physical fault from instructor camera. Injected '+faults+'; found '+found);
  return found;
}
