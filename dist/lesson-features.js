import {configureMaintenanceLoader,installMaintenanceHardware} from './maintenance-props.js';

// Keep stable controller references for the camera, workbench and render loop.
// When a package arrives, the same controller delegates to its implementation.
export function lessonFeatures(app){
  let layer, section, walkFactory, loadTools, loadEngine, toolsReady, language='zh', reverse=false,sectionRequested=false;
  const pendingTours=[], wantedLayers=new Map();
  let doorSamples;
  configureMaintenanceLoader(loadMaintenance);
  function prepareMaintenance(){
    const start=performance.now(),timing=app.maintenance.featureTiming??={};
    return toolsReady??=Promise.all([
      import('./maintenance-hardware.js'),import('./maintenance-overlays.js'),import('./walkaround.js'),
      import('./pbr-materials.js').then(({prepareMaintenanceTextures})=>{timing.importMs=performance.now()-start;return prepareMaintenanceTextures();}),
      import('./doorway-hardware.js').then(({makeDoorWarmSamples})=>{
        doorSamples=makeDoorWarmSamples();
      })
    ]).then(modules=>{timing.texturesMs=performance.now()-start;return modules;})
      .catch(error=>{toolsReady=null;throw error;});
  }
  function loadMaintenance(){
    const start=performance.now();
    return loadTools??=window.studyModules.during('maintenance',()=>prepareMaintenance().then(([hardware,{createMaintenanceOverlays},{createWalkaround}])=>{
      installMaintenanceHardware(hardware);walkFactory=createWalkaround;
      layer=createMaintenanceOverlays(app.scene,app.ground.rotation.z);layer.setLanguage(language);
      for(const [id,on] of wantedLayers)layer.set(id,on);
      for(const start of pendingTours.splice(0))start();
      app.maintenance.featureTiming.completeMs=performance.now()-start;app.invalidate();return hardware;
    })).catch(error=>{loadTools=null;throw error;});
  }
  function sectionModule(){
    return loadEngine??=import('./installed-section.js').then(({mountedSection})=>{
      section=mountedSection(app.viewport,app.invalidate,()=>{app.renderer.shadowMap.needsUpdate=true;},app.shareMaterials,app);
      section.setReverse(reverse);return section;
    }).catch(error=>{loadEngine=null;throw error;});
  }
  function loadSection(){return window.studyModules.during('engine-core',sectionModule).then(s=>{sectionRequested=true;return s;});}
  function prepareSection(){return sectionModule().then(s=>s.prepareWarm(doorSamples));}
  const engineSection={
    get stats(){return section?.stats;},get warmStats(){return section?.warmStats;},
    beforePresent(foreground){section?.beforePresent(foreground);},afterPresent(){section?.afterPresent?.();},
    get loaded(){return sectionRequested;},get active(){return section?.active;},
    get route(){return section?.route??'all';},get playing(){return Boolean(section?.playing);},
    get bypassOnly(){return Boolean(section?.bypassOnly);},open(...args){return section.open(...args);},
    close(){section?.close();},syncFinish(){section?.syncFinish();},setReverse(on){reverse=on;section?.setReverse(on);},
    update(...args){return section?.update(...args)??false;},centerWorld(...args){return section?.centerWorld(...args);}
  };
  const overlays={get root(){return layer?.root;},pick(ray){return layer?.pick(ray);},
    focus(id){return layer?.focus(id);},isOn(id){return layer?layer.isOn(id):Boolean(wantedLayers.get(id));},
    set(id,on){wantedLayers.set(id,on);if(layer)return layer.set(id,on);if(on)loadMaintenance();return on;},
    setLanguage(value){language=value;layer?.setLanguage(value);}
  };
  function createTour(options){
    if(walkFactory)return walkFactory(options);
    let implementation;
    pendingTours.push(()=>{implementation=walkFactory(options);});
    const idle={index:-1,station:null,checks:[],progress:{checked:0,total:12},quizActive:false,
      found:[],score:0,totalFaults:0,complete:false,feedback:null};
    const tour={get state(){return implementation?.state??idle;}};
    for(const name of ['go','next','previous','check','startQuiz','report','locate','reset','stop']){
      tour[name]=(...args)=>{
        if(implementation)return implementation[name](...args);
        if(['stop','reset','report'].includes(name))return idle;
        return loadMaintenance().then(()=>implementation[name](...args));
      };
    }
    return tour;
  }
  return {loadMaintenance,prepareMaintenance,loadSection,prepareSection,engineSection,overlays,createTour};
}
