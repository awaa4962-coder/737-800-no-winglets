const path=require('node:path');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {fileURLToPath}=require('node:url');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

// Aim at the same original component in either release. The orthographic and
// perspective cameras see the same vertical extent at the inspection target.
async function place(view,projection){
  const T=await import('three'),app=inspection.scene.userData.lessonApp;
  const {root,nav,renderer}=app;
  nav.controls.minDistance=.04;
  const [point,direction,height]=view;
  let distance=view[3],clearance=null;
  const at=Array.isArray(point)?root.localToWorld(new T.Vector3(...point)):new T.Vector3();
  const dir=new T.Vector3(...direction).normalize();
  if(point==='dial'){
    let found;
    root.traverse(o=>{if(!found&&o.isMesh&&o.material?.name==='Wheel bay accumulator instrument')found=o;});
    if(!found)throw Error('Accumulator dial absent');
    const g=found.geometry;g.computeBoundingBox();
    found.localToWorld(g.boundingBox.getCenter(at));
    dir.fromBufferAttribute(g.attributes.normal,0).transformDirection(found.matrixWorld);
    // Survey the dial at the centre, midpoint and perimeter. Test actual ray
    // segments from both a pinhole eye and the parallel orthographic plane.
    const axis=dir.clone(),right=new T.Vector3(0,1,0).cross(axis).normalize(),up=axis.clone().cross(right).normalize();
    const radius=.035,sites=[at],obstacles=[],ray=new T.Raycaster();
    for(const portion of [.5,.9])for(let j=0;j<12;j++){
      const angle=j*Math.PI/6;
      sites.push(at.clone().addScaledVector(right,radius*portion*Math.cos(angle)).addScaledVector(up,radius*portion*Math.sin(angle)));
    }
    const local=new T.Box3().setFromCenterAndSize(at,new T.Vector3(.42,.42,.42)),bounds=new T.Box3();
    root.traverseVisible(o=>{
      if(!o.isMesh||o===found||o.material?.visible===false||o.material?.opacity===0)return;
      if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
      if(bounds.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld).intersectsBox(local))obstacles.push(o);
    });
    for(const [dx,dy,dist] of [[-1.65,.4,.11],[-1.65,.8,.13],[-1.9,0,.13],[-.9,.8,.045]]){
      const sight=axis.clone().addScaledVector(right,dx).addScaledVector(up,dy).normalize(),eye=at.clone().addScaledVector(sight,dist);
      let blocked=false;
      for(const p of sites)for(const from of [eye,p.clone().addScaledVector(sight,dist)]){
        const delta=p.clone().sub(from);
        ray.far=delta.length()-.001;ray.near=.001;ray.set(from,delta.normalize());
        if(ray.intersectObjects(obstacles,false).length)blocked=true;
      }
      if(!blocked){dir.copy(sight);distance=dist;clearance={dx,dy,dist,rays:sites.length*2};break;}
    }
    if(!clearance)throw Error('No unobstructed brake accumulator dial camera in both projections');
  }
  if(point==='tire'){
    const sample=new T.Vector3(),normal=new T.Vector3();let furthest=-Infinity;
    root.traverse(o=>{
      if(!o.isMesh||o.material?.name!=='Tire')return;
      const {position,uv,normal:n}=o.geometry.attributes;
      for(let i=0;i<position.count;i++){
        if(Math.abs(uv.getX(i)-.5)>.004||Math.min(Math.abs(uv.getY(i)-.125),Math.abs(uv.getY(i)-.875))>.035)continue;
        sample.fromBufferAttribute(position,i).applyMatrix4(o.matrixWorld);
        normal.fromBufferAttribute(n,i).transformDirection(o.matrixWorld);
        if(normal.z>.45&&sample.z>furthest){at.copy(sample);dir.copy(normal);furthest=sample.z;}
      }
    });
    if(!Number.isFinite(furthest))throw Error('Missing outward sidewall size inscription');
  }
  const offset=dir.multiplyScalar(distance),fov=2*T.MathUtils.radToDeg(Math.atan(height/(2*distance)));
  if(projection==='perspective'){
    nav.lookFrom(at.toArray(),offset.toArray(),true,[0,1,0],fov);
    for(let i=0;i<70&&nav.flight.active;i++)nav.advanceFlight(.1);
    if(point==='dial'){nav.camera.near=.002;nav.camera.updateProjectionMatrix();}
  }else{
    document.querySelector('[data-view=side]').click();
    for(let i=0;i<70&&nav.flight.active;i++)nav.advanceFlight(.1);
    const camera=nav.camera,aspect=renderer.domElement.clientWidth/renderer.domElement.clientHeight;
    if(!camera.isOrthographicCamera)throw Error('Expected orthographic camera');
    Object.assign(camera,{top:height/2,bottom:-height/2,left:-height*aspect/2,right:height*aspect/2,zoom:1,near:.005});
    camera.clearViewOffset();camera.position.copy(at).add(offset);camera.up.set(0,1,0);
    nav.controls.target.copy(at);camera.lookAt(at);camera.updateProjectionMatrix();
    nav.controls.update();camera.updateMatrixWorld(true);app.invalidate();
  }
  return clearance;
}

// Use the rendered camera and actual display quads. The standby lower DU is
// partly covered by the model's centre pedestal; retain and measure that
// obstruction rather than hiding the pedestal to take this inspection shot.
async function surveyFlightDeck(){
  const T=await import('three'),app=inspection.scene.userData.lessonApp;
  const camera=app.nav.camera,root=app.root,screens=root.getObjectByName('flight-deck-displays');
  if(!camera.isOrthographicCamera||screens?.geometry.attributes.position.count!==24)
    throw Error('Expected the six physical display faces in orthographic projection');
  const surveyBox=new T.Box3().setFromObject(screens).expandByScalar(.3);
  const meshes=[],bounds=new T.Box3(),ray=new T.Raycaster(),ndc=new T.Vector3();
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh||mesh.material.visible===false||mesh.material.opacity===0)return;
    if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
    if(bounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld).intersectsBox(surveyBox))meshes.push(mesh);
  });
  return ['captain-PFD','captain-ND','upper-ENG','first-officer-ND','first-officer-PFD','lower-OFF'].map((id,i)=>{
    const corners=[0,1,2,3].map(j=>screens.localToWorld(new T.Vector3().fromBufferAttribute(screens.geometry.attributes.position,i*4+j)));
    const blockers={};let visible=0,outOfFrame=0;
    for(const u of [.02,.25,.5,.75,.98])for(let row=0;row<11;row++){
      const v=.02+.096*row;
      const point=corners[0].clone().lerp(corners[1],u).lerp(corners[3].clone().lerp(corners[2],u),v);
      ndc.copy(point).project(camera);
      if(Math.abs(ndc.x)>=1||Math.abs(ndc.y)>=1||Math.abs(ndc.z)>=1){outOfFrame++;continue;}
      ray.setFromCamera(ndc,camera);ray.near=camera.near;ray.far=ray.ray.origin.distanceTo(point)+.00002;
      const hit=ray.intersectObjects(meshes,false)[0];
      if(hit?.object===screens&&Math.floor(hit.faceIndex/2)===i)visible++;
      else{
        const name=hit?.object.name||hit?.object.parent?.name||'no hit';
        blockers[name]=(blockers[name]||0)+1;
      }
    }
    const samples=55;
    if(outOfFrame||visible<(id==='lower-OFF'?40:samples))
      throw Error('Flight deck display visibility: '+JSON.stringify({id,samples,visible,outOfFrame,blockers}));
    return {id,samples,visible,outOfFrame,blockers};
  });
}
module.exports=async function({call,run,ready,capture,folder,offlineViewer}){
  await call('Page.navigate',{url:offlineViewer+'?capture=1&livery=plain'});await ready();
  await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=quarter]').click()");
  for(let n=0;n<100&&!await run('!!inspection.cam');n++)await delay(70);
  await run("document.body.classList.add('capture');dispatchEvent(new Event('resize'))");
  const shots=[],dials={},poses={},flightdeckVisibility={};
  const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
  async function record(stem){
    const file=path.join(folder,stem+'.png');
    const pose=await run("(()=>{const c=inspection.cam;return {world:c.matrixWorld.toArray(),lens:c.projectionMatrix.toArray()}})()");
    await capture(file);
    const bytes=fs.readFileSync(file);
    poses[stem]={...pose,width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20),sha256:sha256(bytes)};
    shots.push(stem);
  }
  const views={
    fuselage:[[212,819,72],[0,.03,1],.65,1.45],wing:[[647,807,111],[.08,1.92,1.02],1.15,2.8],
    nacelle:[[524,754,-231],[.025,.02,-1.06],.89,1.1],dial:['dial',[1,0,0],.105,.05],
    displays:[[22.47,836.4,26],[1,.23,0],.216,.085],
    navigation:[[19.07,837.47,15],[1,.23,0],.216,.085],
    engineDisplay:[[17.37,838,0],[1,.23,0],.216,.085],
    flightdeck:[[20,835,0],[1,.22,0],1.07,.82],tire:['tire',[0,0,1],.42,.53]
  };
  for(const [key,view] of Object.entries(views))for(const projection of ['orthographic','perspective']){
    const orthographicDeck=key==='flightdeck'&&projection==='orthographic';
    const framing=orthographicDeck?[view[0],[1,.39,0],view[2],.145]:view;
    const survey=await run('('+place.toString()+')('+JSON.stringify(framing)+','+JSON.stringify(projection)+')');
    if(key==='dial')dials[projection]=survey;
    await delay(800);
    if(orthographicDeck)flightdeckVisibility[projection]=await run('('+surveyFlightDeck.toString()+')()');
    await record(key+'-'+projection);
  }
  await call('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await run("document.body.classList.remove('capture');document.querySelector('[data-mode=walk]').click()");
  await delay(300);await record('mobile-walk');
  const buttons=await run(`['walk-height','walk-magnify'].map(id=>{
    const button=document.getElementById(id),r=button.getBoundingClientRect(),s=getComputedStyle(button,'::after');
    return {id,x:r.x,y:r.y,width:r.width,height:r.height,label:s.content,vertical:s.alignItems,horizontal:s.justifyItems};
  })`);
  for(const b of buttons)if(b.width<32||b.height<32)throw Error('Missing mobile walk control: '+b.id);
  return {shots,buttons,dials,flightdeckVisibility,poses,releaseSha256:sha256(fs.readFileSync(fileURLToPath(offlineViewer)))};
};
