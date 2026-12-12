import {runJob,taskModuleURL} from './tasks.js';
export {runSync} from './tasks.js';

const limit=Math.max(1,Math.min(4,(globalThis.navigator?.hardwareConcurrency||2)-1));
const queue=[],agents=[];
let unsupported=typeof Worker!=='function',fallbackActive=false,bootstrap;
const offline=globalThis.location?.protocol==='file:', portableModules=new Map();
// A file URL has an opaque origin. Its workers cannot import another blob
// owned by the document. Pass self-contained ESM sources as local data URLs.
function portable(url){
  if(!offline||!url?.startsWith('blob:'))return url;
  if(!portableModules.has(url))portableModules.set(url,fetch(url).then(r=>r.blob()).then(blob=>new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);
  })));
  return portableModules.get(url);
}
export const workerStats={limit,workers:0,peak:0,active:0,completed:{},fallback:{},
  get busy(){return this.active>0||fallbackActive||queue.length>0;}};
globalThis.__airframeWorkerStats=workerStats;
function count(table,kind){table[kind]=(table[kind]||0)+1;}
function createAgent(){
  if(!bootstrap){
    const source='self.onmessage=async({data:{kind,input,module}})=>{try{const {runJob}=await import(module);const value=await runJob(kind,input);'+
      'const list=Object.values(value).filter(v=>ArrayBuffer.isView(v)||typeof ImageBitmap!=="undefined"&&v instanceof ImageBitmap).map(v=>v.buffer||v);self.postMessage({value},list);'+
      '}catch(e){self.postMessage({error:String(e)})}};';
    bootstrap=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  }
  const worker=new Worker(bootstrap,{type:offline?'classic':'module'}),agent={worker,task:null};
  worker.onmessage=({data})=>{
    const task=agent.task;if(!task)return;agent.task=null;workerStats.active--;
    if(data.error){workerStats.lastError={kind:task.kind,message:data.error};task.local=true;queue.unshift(task);}else{count(workerStats.completed,task.kind);task.resolve(data.value);}
    dispatch();
  };
  worker.onerror=event=>{
    event.preventDefault();workerStats.lastError={kind:agent.task?.kind,message:event.message};unsupported=true;
    for(const a of agents){a.worker.terminate();if(a.task){workerStats.active--;queue.unshift(a.task);a.task=null;}}
    agents.length=0;dispatch();
  };
  agents.push(agent);workerStats.workers=agents.length;return agent;
}
async function local(task){
  fallbackActive=true;
  try{await task.localReady?.();const result=task.canContinue&&!task.canContinue()?{aborted:true}:await runJob(task.kind,task.input,true,task.canContinue);count(workerStats.fallback,task.kind);task.resolve(result);}
  catch(error){task.reject(error);}
  finally{fallbackActive=false;dispatch();}
}
function dispatch(){
  while(queue.length){
    if(queue[0].canContinue&&!queue[0].canContinue()){queue.shift().resolve({aborted:true});continue;}
    if(unsupported||queue[0].local){
      if(fallbackActive)return;
      void local(queue.shift());continue;
    }
    let agent=agents.find(a=>!a.task);
    if(!agent&&agents.length>=limit)return;
    try{agent??=createAgent();}catch{unsupported=true;continue;}
    const task=queue.shift();agent.task=task;workerStats.active++;workerStats.peak=Math.max(workerStats.peak,workerStats.active);
    // Geometry belongs to WebGL, so input is structured-cloned. The freshly
    // generated buffers and ImageBitmaps are exclusively owned and transferred back.
    try{agent.worker.postMessage({kind:task.kind,input:task.input,module:task.module});}
    catch{agent.task=null;workerStats.active--;task.local=true;queue.unshift(task);}
  }
}
export async function submit(kind,input,{localReady,canContinue}={}){
  const module=await portable(taskModuleURL);
  if(offline&&(kind==='livery'||kind==='liveryTile'||kind==='liveryAtlas'||kind==='batchLOD')){
    input={...input};
    for(const key of ['url','ink','fuselage','marks'])if(input[key])input[key]=await portable(input[key]);
  }
  return new Promise((resolve,reject)=>{queue.push({kind,input,module,localReady,canContinue,resolve,reject});dispatch();});
}
