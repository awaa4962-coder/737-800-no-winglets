import {travel} from './motion.js';

// All open doorways share the same frame allowance, including a region-wide
// command. Geometry generators yield at seats, hardware rows or mesh joins.
// The following merge and synchronous scene registration need a fresh frame.
export const freshPanelSlice=Symbol('fresh panel slice');
const pendingSteps=[];
let scheduled=false;
function runSlices(){
  scheduled=false;
  const until=performance.now()+4;
  let used=false;
  while(pendingSteps.length){
    const work=pendingSteps[0],now=performance.now();
    if(used&&(work.fresh||now+work.reserve>=until))break;
    pendingSteps.shift();
    if(!work.step())pendingSteps.push(work);
    // Count the CPU cost of both geometry and its synchronous renderer/picker
    // registration. Peak estimates decay as a generator passes a costly stage.
    work.reserve=Math.max(.35,work.reserve*.85,performance.now()-now);
    used=true;
  }
  if(pendingSteps.length)scheduleSlice();
}
function scheduleSlice(){
  if(scheduled)return;
  scheduled=true;
  requestAnimationFrame(()=>setTimeout(runSlices,0));
}
export function panelWork(iterator,instant,emit){
  return new Promise((resolve,reject)=>{
    const work={reserve:.35,fresh:false,step(){
      try{
        const result=iterator.next();
        work.fresh=result.value===freshPanelSlice;
        if(result.done)resolve(result.value);
        else if(result.value&&!work.fresh)emit?.(result.value);
        return result.done;
      }catch(error){reject(error);return true;}
    }};
    if(instant){while(!work.step()){}}
    else{pendingSteps.push(work);scheduleSlice();}
  });
}

// A door owns one rigid-body pose. Its interior can arrive asynchronously,
// including after the user has already closed it or requested another pose.
export function makePanelController(descriptors) {
  const byId = new Map(), listeners = new Set(), active = new Set();
  let pendingShadow = false, pendingDraw = false, interlock;
  const records = descriptors.map(spec => {
    if (byId.has(spec.id)) throw new Error('Duplicate movable panel: ' + spec.id);
    const motion = travel(0, spec.duration ?? .72);
    const record = {spec, motion, ready: false, loading: null, request: 0, wanted: 0};
    const entry = {...spec,
      get detailReady(){return Boolean(record.detailReady);},
      get value() { return spec.read ? Number(spec.read()) : motion.value; },
      get target() { return spec.command && spec.target ? Number(spec.target()) : record.wanted; }
    };
    record.entry = entry;
    byId.set(spec.id, record);
    return record;
  });

  function notify(branch) {
    if (branch?.isObject3D) for (const fn of listeners) fn(branch);
  }
  function prepare(record, instant) {
    if (record.ready || !record.spec.ensure) return;
    if (record.loading) return record.loading;
    const finished = result => {
      const branches=result?.branches||result;
      for (const branch of Array.isArray(branches) ? branches : [branches]) notify(branch);
      record.ready = true;
      record.detailReady=!result?.complete;
      record.detail=result?.complete?.then(()=>{record.detailReady=true;});
      if(record.detail)record.detail.catch(()=>{record.ready=false;});
    };
    const result = record.spec.ensure(instant,instant?undefined:notify);
    if (!result?.then) return finished(result);
    record.loading = Promise.resolve(result).then(finished).finally(() => { record.loading = null; });
    return record.loading;
  }
  async function set(id, opening, instant = false, owner) {
    const record = byId.get(id);
    if (!record) throw new RangeError('Unknown movable panel: ' + id);
    if (interlock && !interlock(id, opening, owner)) return record.entry;
    const fraction = Number(opening);
    if (!Number.isFinite(fraction)) throw new TypeError('Expected a finite opening');
    const to = Math.max(0, Math.min(1, fraction)), ticket = ++record.request;
    record.wanted = to;
    if (to > 0) {
      try {
        const loading = prepare(record,instant);
        if (loading) await loading;
        if (instant && record.detail) await record.detail;
      } catch (error) {
        if (ticket === record.request) record.wanted = record.entry.value;
        throw error;
      }
    }
    if (ticket !== record.request) return record.entry;
    const {spec, motion} = record;
    if (spec.command) await spec.command(to, instant);
    else {
      const before = motion.value;
      record.fromClosed=before===0&&to>0;
      motion.set(to, instant);
      if (instant && before !== to) {
        spec.pose(to);
        pendingDraw = true;
        pendingShadow ||= Boolean(spec.large);
      }
      if (motion.moving) active.add(record);
      else active.delete(record);
    }
    return record.entry;
  }
  function closedShadowFits(){
    let moving=false;
    for(const record of active){
      if(!record.spec.large)continue;
      moving=true;
      if(!record.fromClosed||!record.spec.shadowTravel||record.spec.shadowTravel(record.motion.value)>.45)return false;
    }
    return moving;
  }
  function advance(dt, instant) {
    let changed = pendingDraw, largeChanged = pendingShadow, largeMoving = false;
    pendingDraw = pendingShadow = false;
    for (const record of active) {
      if (record.motion.step(dt, instant)) {
        record.spec.pose(record.motion.value);
        changed = true;
        largeChanged ||= Boolean(record.spec.large);
      }
      if (record.motion.moving) largeMoving ||= Boolean(record.spec.large);
      else active.delete(record);
    }
    return {changed, boundsChanged: changed, moving: active.size > 0,
      active: active.size > 0, largeMoving, largeChanged};
  }
  return {entries: records.map(r => r.entry), get: id => byId.get(id)?.entry,
    set, advance, closedShadowFits, setInterlock(fn){interlock=fn;}, reset: (instant = false) => Promise.all(records.map(r => set(r.spec.id, false, instant))),
    onBuild(fn) { listeners.add(fn); return () => listeners.delete(fn); }};
}
