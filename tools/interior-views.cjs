const path=require('node:path');
const {setTimeout:delay}=require('node:timers/promises');
const {installCameraProbe}=require('./inspection-views.cjs');

// The old and new offline binaries receive identical CAD targets and camera
// bearings. Distances are metres and the offsets inside the model are inches.
const shots=[
  ['core-port','core-cowl-left',[565,755,209],[.07,-.58,1],1.76],
  ['core-starboard','core-cowl-right',[568,754,-209],[-.06,-.57,-1],1.77],
  ['c-duct-liner','core-cowl-left',[573,770,233],[.12,-.93,.12],2.1],
  ['starter-sav','fan-cowl-left',[532,735.8,217.8],[-.10,-.57,1],1.42],
  ['eec-loom','fan-cowl-right',[514.8,776.8,-222.7],[-.57,-.27,-1],1.65],
  ['radar-face','radome',[-24,809,0],[-1,.04,.34],3.35],
  ['radar-yoke','radome',[-28,808,1],[-.35,.02,.94],2.45],
  ['pack-bay','pack-right',null,[-.12,-.98,-.12],2.35],
  ['pack-ducts','pack-left',null,[.25,-.94,.2],1.75],
  ['aft-vestibule','door-r2',null,[-.16,.02,-1],3.5],
  ['aft-galley','door-r2',[1212,839,0],[-1,.03,-.13],.95],
  ['vestibule-jumpseats','door-r2',[1165.5,838,-29],[.95,.045,.30],1.08],
  ['entry-bustle','door-l1',null,[-.60,.015,.8],2.65,'leaf'],
  ['hatch','exit-rf',null,[.13,.025,-1],3.45],
  ['overwing-cabin','exit-rf',[644,846,0],[-1,.025,-.04],2.14],
  ['forward-hold','cargo-forward',null,[-.28,-.05,-1],2.7],
  ['aft-hold','cargo-aft',null,[.25,-.025,-1],2.45],
  ['hold-liner','cargo-forward',[232,778,3],[1,.07,-.44],1.20],
  ['p19','external-power',null,[-.18,-.20,-1],1.10],
  ['air-start','pneumatic',null,[.12,-1,.16],1.0],
  ['drinking-water','potable-water',[1132.45,771.30,-12.44],[.282,-.941,-.188],.81],
  ['lavatory','lavatory-service',[1067.65,765,26.92],[0,-.912,.410],1.0],
  ['pca','conditioned-air',null,[.21,-.97,.15],1.24],
  ['refuel','pressure-refuel',null,[.21,-.95,.07],1.5],
  ['apu-duct','apu-inlet',[1227.56,828.26,-46.49],[.781,-.423,-.459],1.067],
  ['ram-inlet','ram-air-right',[476.5,755.85,-51.52],[-.943,-.194,-.269],.85]
];

module.exports=async function interiorViews({call,run,ready,folder,offlineViewer}){
  const fs=require('node:fs');
  await call('Page.navigate',{url:offlineViewer+'?environment=studio'});await ready();
  await run('('+installCameraProbe.toString()+')()');
  await run("document.querySelector('[data-photo=quarter]').click()");
  for(let i=0;i<150&&!(await run('!!window.inspection?.scene && !!inspection.orbit'));i++)await delay(100);
  await run(`(()=>{
    const style=document.createElement('style');
    style.textContent='.viewer>:not(#viewport), #viewport>:not(canvas){visibility:hidden!important}';
    document.head.append(style);
  })()`);
  const output=[];
  for(const [name,id,target,dir,dist,anchor] of shots){
    const params=JSON.stringify({shot:name,id,target,dir,dist,anchor});
    const measured=await run(`(async({shot,id,target,dir,dist,anchor})=>{
      const T=await import('three'),qa=inspection,app=qa.scene.userData.lessonApp,api=app.panels;
      await api.set(id,1,true);app.root.updateMatrixWorld(true);
      const e=api.get(id),box=new T.Box3(),node=anchor==='leaf'?e.leaf:e.frame;
      for(const v of (anchor==='leaf'?e.outline:e.frameOutline))
        box.expandByPoint(app.root.worldToLocal(node.localToWorld(v.clone())));
      const center=target||box.getCenter(new T.Vector3()).toArray();
      qa.pose(center,dir,dist);
      if(['aft-galley','vestibule-jumpseats','overwing-cabin','hold-liner'].includes(shot)){
        qa.cam.fov=shot==='hold-liner'?79:75;qa.cam.updateProjectionMatrix();
      }
      const belly=['conditioned-air','pneumatic','pack-left','pack-right','potable-water','lavatory-service'];
      if(belly.includes(id)||id==='pressure-refuel'){
        qa.cam.up.fromArray(id==='pressure-refuel'?[-1,0,0]:[0,0,1]);qa.cam.lookAt(qa.orbit.target);
      }
      app.invalidate();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const rect=document.querySelector('#viewport canvas').getBoundingClientRect();
      return {center,position:qa.cam.position.toArray(),distance:qa.cam.position.distanceTo(qa.orbit.target),
        clip:{x:rect.x,y:rect.y,width:rect.width,height:rect.height,scale:1}};
    })(${params})`);
    const {data}=await call('Page.captureScreenshot',{format:'png',clip:measured.clip});
    fs.writeFileSync(path.join(folder,name+'.png'),Buffer.from(data,'base64'));
    output.push({name,id,...measured});
    await run(`inspection.scene.userData.lessonApp.panels.set(${JSON.stringify(id)},0,true).then(()=>true)`);
  }
  return {shots:output};
};
