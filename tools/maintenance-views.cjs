const fs = require('node:fs');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {installCameraProbe} = require('./inspection-views.cjs');

// Run against either released offline file. Both editions use the same world
// coordinates, lights, window size and camera. The last frame uses each
// edition's actual instructor camera so its framing change is visible.
module.exports = async function maintenanceViews({run, capture, folder, errors, remoteRequests}) {
  const click = selector => run('document.querySelector('+JSON.stringify(selector)+').click()');
  const settle = () => run('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  await run('('+installCameraProbe.toString()+')()');
  await click('[data-photo=wingLower]');
  await click('[data-photo=quarter]');
  for (let i=0; i<70 && !await run('!!(inspection.cam&&inspection.orbit)'); i++) await delay(130);
  if (!await run('!!inspection.renderer')) throw Error('Inspection camera unavailable');
  await click('[data-bench=training]');
  const manifest=[];
  async function frame(name, point, direction, meters, up) {
    // A UI action may have just replaced the walk/photographic camera. Wait
    // until the renderer has bound it before setting the reference pose.
    await settle();
    if(point&&!await run("inspection.cam===inspection.orbit.object"))throw Error('Camera not bound for '+name);
    if (point) await run('inspection.pose('+[point,direction,meters].map(x=>JSON.stringify(x)).join(',')+')');
    if(up)await run('inspection.cam.up.fromArray('+JSON.stringify(up)+');inspection.cam.lookAt(inspection.orbit.target);inspection.cam.updateMatrixWorld()');
    await settle();
    const data = await run(`(()=>{
      const q=inspection,r=q.renderer;
      if(!r.domElement.isConnected||r.getContext().isContextLost())throw Error('Disconnected canvas');
      r.render(q.scene,q.cam);r.getContext().finish();
      return {image:r.domElement.toDataURL('image/png').split(',')[1],position:q.cam.position.toArray(),
        target:q.orbit.target.toArray(),fov:q.cam.fov,width:r.domElement.width,height:r.domElement.height};
    })()`);
    if(point&&Math.abs(data.fov-32)>1e-5)throw Error('Camera changed during '+name);
    fs.writeFileSync(path.join(folder,name+'.png'),Buffer.from(data.image,'base64'));
    delete data.image;
    manifest.push({name,...data});
  }
  await frame('00-overview',[704,814,0],[-.83,.48,1],59);
  await click('[data-environment=hangar]');
  for(let i=0;i<160&&!await run("document.querySelector('.viewer').classList.contains('in-hangar')");i++)await delay(100);
  if(!await run("document.querySelector('.viewer').classList.contains('in-hangar')"))throw Error('Hangar missing from paired view');
  await frame('00-hangar',[704,814,0],[-.83,.48,1],48);
  await click('[data-environment=studio]');
  // The side button selects the open quadrant using the current eye direction.
  // Establish the comparison pose before opening the housing.
  await run('inspection.pose([555,758.5,-191.5],[-.19,.45,-1],6.7)');await settle();
  await click('[data-engine-side="-1"]');
  await frame('00-section',[555,758.5,-191.5],[-.19,.45,-1],6.7);
  await click('#engine-close');
  await click('[data-mode=walk]');await click('[data-station=nose]');
  await settle();
  await frame('00-ground');
  await click('#leave-walk');
  await click('[data-cowl="-1"]');
  await frame('01-open-cowls',[517,761,-191],[-1,-.1,.07],6.6);
  await frame('01b-cowl-liner',[517,761,-191],[.62,-.67,1],5.1);
  await frame('02-agb-idg',[517,742,-160],[.12,-.50,.85],1.10);
  await frame('03-oil-tank',[521,751.5,-228.9],[.1,-.55,-.83],1.10);
  await frame('04-oil-gauge',[521,751.5,-228.9],[.04,-.30,-1],.55);
  await click('#training-reset');
  await click('#fuel-open');await click('#dismiss-inspect');
  await frame('05-refueling',[687,805,-303],[-.25,-.93,-.42],1.72);
  await frame('05b-fuel-face',[687,807,-303],[-.05,-1,.02],1.40,[-1,0,0]);
  await click('#fuel-open');await click('#dismiss-inspect');
  await click('[data-preset=parked]');
  await frame('06-brake',[713.5,713.2,-106.5],[1,-.12,-.30],.59);
  await click('[data-photo=baydetail]');
  await frame('07-wheel-well');
  await frame('07b-hydraulics',[714,779,-35],[-.32,-.97,-.24],1.75);
  await frame('08-pitot-cover',[-10.3,820.6,35.3],[-.20,.12,1],1.05);
  await frame('09-pitot-reverse',[-11.4,817.3,35.7],[-.78,-.52,-.38],.67);
  await frame('10-bypass-pin',[92.1,742.5,9.3],[.87,-.32,-.50],1);
  await frame('11-wheel-chock',[103,707.5,0],[.89,.35,.42],1.66);
  await frame('12-safety-cone',[455,709,-244],[-.78,.15,-.6],1.72);
  await click('#training-reset');
  await frame('13-potable-water',[1133,769,-13],[.18,-.65,-.74],1.71);
  await frame('14-lavatory',[1068,764,28],[-.18,-.65,.74],2.08);
  await frame('15-apu-inlet',[1231,826,-46],[.10,-.05,-1],2.75);
  await frame('16-external-power',[34,795,-38],[-.13,-.13,-1],1.95);
  // Keep the real fault draw and instructor path. Request a new lesson if
  // that draw contains no cowl finding; cycle the hints until station four.
  const located=await run(`(()=>{
    for(let attempt=0;attempt<32;attempt++){
      document.querySelector('#quiz-start').click();
      for(let hint=0;hint<3;hint++){
        document.querySelector('#quiz-locate').click();
        if(document.querySelector('#lesson-card .lesson-meta').textContent.includes('4 / 12'))return true;
      }
      document.querySelector('#training-reset').click();
    }
    return false;
  })()`);
  if(!located)throw Error('Instructor did not reach the right nacelle');
  await settle();
  await capture(path.join(folder,'17-cowl-instructor.png'));
  manifest.push({name:'17-cowl-instructor',camera:'production instructor hint'});
  if(errors.length||remoteRequests.length)throw Error(JSON.stringify({errors,remoteRequests}));
  fs.writeFileSync(path.join(folder,'cameras.json'),JSON.stringify(manifest,null,2));
  return {frames:manifest.length,folder};
};
