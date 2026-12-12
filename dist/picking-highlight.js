import {submit} from './workers/pool.js';
import {inspectionFade} from './render-policy.js';
import * as T from 'three';

export function tagged(node,key){
  while(node&&!node.userData[key])node=node.parent;
  return node;
}

const blockTrees=new WeakMap(),highlightGeometry=new WeakMap(),masks=new Map();
const vertex=new T.Vector3(),intersection=new T.Vector3(),inverse=new T.Matrix4(),localRay=new T.Ray();
const indexCount=g=>g.index?.count??g.attributes.position.count;
const center=(b,axis)=>b.min[axis]+b.max[axis];
function split(blocks){
  if(blocks.length===1)return blocks[0];
  const box=new T.Box3();
  for(const block of blocks)box.union(block.box);
  const size=box.getSize(new T.Vector3()),axis=size.x>size.y&&size.x>size.z?'x':size.y>size.z?'y':'z';
  blocks.sort((a,b)=>center(a.box,axis)-center(b.box,axis));
  const half=blocks.length>>1;
  return {box,low:split(blocks.slice(0,half)),high:split(blocks.slice(half))};
}
// A block keeps original triangle order, material groups and draw ranges.
// Three's own triangle intersector handles winding, groups and side settings.
function triangleTree(g){
  if(blockTrees.has(g))return blockTrees.get(g);
  const position=g.attributes.position,index=g.index?.array,count=indexCount(g);
  const tree={data:null,ready:Promise.resolve()};
  if(count>1800&&position.itemSize===3&&!position.normalized&&!position.isInterleavedBufferAttribute&&!g.morphAttributes.position?.length){
    tree.ready=submit('bvh',{position:position.array,index}).then(data=>{tree.data=data;});
  }
  blockTrees.set(g,tree);return tree;
}
const blockBox=new T.Box3();
const instanceMatrix=new T.Matrix4(),instanceMesh=new T.Mesh();
function instanceTree(obj){
  const geometry=obj.geometry;
  if(!geometry.boundingBox)geometry.computeBoundingBox();
  const leaves=[];
  for(let i=0;i<obj.count;i++){
    obj.getMatrixAt(i,instanceMatrix);
    leaves.push({box:geometry.boundingBox.clone().applyMatrix4(instanceMatrix),instance:i});
  }
  return leaves.length?split(leaves):null;
}
function within(node,root){
  while(node&&node.visible&&node!==root)node=node.parent;
  return node===root&&root.visible;
}
// Share all index, normal, tangent, position and texture buffers. Selecting a
// mesh changes only a one-byte vertex selection mask. Also share its original
// mutable draw range, so the current tire/fitting LOD remains unchanged.
function selectedGeometry(g){
  let view=highlightGeometry.get(g);
  if(view)return view;
  view=new T.BufferGeometry();
  for(const [name,a] of Object.entries(g.attributes))view.setAttribute(name,a);
  const count=g.attributes.position.count,size=2**Math.ceil(Math.log2(Math.max(count,1)));
  if(!masks.has(size))masks.set(size,new T.Uint8BufferAttribute(new Uint8Array(size).fill(255),1,true));
  view.setAttribute('inspectionMask',masks.get(size));view.setIndex(g.index);
  view.morphAttributes=g.morphAttributes;view.morphTargetsRelative=g.morphTargetsRelative;
  view.drawRange=g.drawRange;view.groups=g.groups;view.name=g.name;
  view.boundingBox=g.boundingBox;view.boundingSphere=g.boundingSphere;
  highlightGeometry.set(g,view);return view;
}
export function createPartPicker(root){
  let target=null,current=null;const jobs=[];
  let pinned=null,preview=null,drawn=null;
  const borders=new WeakMap();
  // Use the same transparent-line program as the visible skin seams, so
  // selecting a hatch does not compile a shader on its first inspection.
  const enamel=new T.LineBasicMaterial({color:0xffbf38,transparent:true,depthTest:true,depthWrite:false});
  // WebGL lines are one device pixel on ANGLE. Offset four strokes behind
  // the centreline to keep it readable against white paint and dark recesses.
  // Only five small draw matrices change; the surface vertices stay intact.
  const underlay=new T.LineBasicMaterial({color:0x293d38,transparent:true,opacity:.92,depthWrite:false});
  const viewportSize=new T.Vector2(),eyeOffset=new T.Vector3(),sample=new T.Vector3();
  function projectStroke(border,dx,dy){
    return function(renderer,scene,camera){
      const owner=border.parent;
      if(!owner)return;
      renderer.getSize(viewportSize);
      sample.copy(border.geometry.boundingSphere.center).applyMatrix4(owner.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const pixel=2*(camera.isPerspectiveCamera?Math.abs(sample.z):1)/
        (camera.projectionMatrix.elements[5]*Math.max(1,viewportSize.y));
      eyeOffset.set(dx*pixel,dy*pixel,.12*pixel).applyQuaternion(camera.quaternion);
      this.matrixWorld.copy(owner.matrixWorld);
      const e=this.matrixWorld.elements;e[12]+=eyeOffset.x;e[13]+=eyeOffset.y;e[14]+=eyeOffset.z;
    };
  }
  function newBorder(name){
    const border=new T.LineLoop(new T.BufferGeometry(),enamel);
    border.name=name;border.renderOrder=8;border.raycast=()=>{};
    border.onBeforeRender=projectStroke(border,0,0);
    for(const [dx,dy] of [[-.85,0],[.85,0],[0,-.85],[0,.85]]){
      const stroke=new T.LineLoop(border.geometry,underlay);
      stroke.renderOrder=7;stroke.frustumCulled=false;stroke.raycast=()=>{};
      stroke.onBeforeRender=projectStroke(border,dx,dy);border.add(stroke);
    }
    return border;
  }
  const primary=newBorder('panel-perimeter-highlight');let companion;
  function attach(border,owner,points,id){
    border.removeFromParent();
    if(!owner||!points?.length)return;
    let geometry=borders.get(points);
    if(!geometry){
      geometry=new T.BufferGeometry().setFromPoints(points);geometry.computeBoundingSphere();borders.set(points,geometry);
    }
    border.geometry=geometry;for(const stroke of border.children)stroke.geometry=geometry;
    border.userData.panelId=id;owner.add(border);
  }
  function drawBorder(){
    const entry=preview||pinned;
    if(drawn===entry)return;
    drawn=entry;attach(primary,entry?.leaf,entry?.outline,entry?.id);
    if(entry?.companionLeaf)companion??=newBorder('panel-companion-perimeter');
    if(companion)attach(companion,entry?.companionLeaf,entry?.companionOutline,entry?.id);
  }
  function previewPanel(entry){preview=entry||null;drawBorder();}
  const groups=new Map(),registered=new WeakMap(),selected=new Map(),hits=[],candidates=[];
  const metrics={lastPickMs:0,candidates:0,triangleTests:0,winner:null};
  const dirtyGroups=new Set();
  const prepared=new WeakMap(),direct=new Set();
  let allDirty=true;
  function makeEntry(obj,bucket){
    const g=obj.geometry,shape=obj.isInstancedMesh?obj:g;
    if(!shape.boundingBox)shape.computeBoundingBox();
    if(!shape.boundingSphere)shape.computeBoundingSphere();
    const entry={obj,shape,bucket,box:shape.boundingBox.clone().applyMatrix4(obj.matrixWorld),
      tree:obj.isInstancedMesh?null:triangleTree(g),instances:obj.isInstancedMesh?instanceTree(obj):null,
      matrix:obj.matrixWorld.clone(),version:obj.instanceMatrix?.version};
    if(entry.tree)jobs.push(entry.tree.ready);
    return entry;
  }
  // A movable assembly keeps its own local acceleration structures when
  // detached or moved to the opposite engine. Detached buckets are never
  // traversed by a pick or included in any active world-space bounds.
  function prepareBranch(branch){
    let b=prepared.get(branch);if(b)return b.ready;
    b={owner:branch,box:new T.Box3(),meshes:[],active:false,complete:false};prepared.set(branch,b);
    b.ready=new Promise(resolve=>{
      const stack=[branch];
      function slice(){
        const end=performance.now()+4;
        do{
          const obj=stack.pop();
          if(!obj){
            b.complete=true;
            if(b.active){direct.delete(branch);groups.set(branch,b);dirtyGroups.add(b);}
            resolve();return;
          }
          for(const child of obj.children)stack.push(child);
          if(obj.isMesh&&obj.geometry?.attributes.position&&!obj.userData.renderBatch&&!obj.userData.transientLiner){
            const entry=makeEntry(obj,b);
            // This box is initially local; refresh() performs the first world
            // projection once the bucket is attached at its actual mount.
            b.meshes.push(entry);
          }
        }while(performance.now()<end);
        setTimeout(slice,0);
      }
      setTimeout(slice,0);
    });
    return b.ready;
  }
  function attachBranch(branch){
    prepareBranch(branch);
    const b=prepared.get(branch);b.active=true;
    if(b.complete){groups.set(branch,b);dirtyGroups.add(b);}
    else direct.add(branch);
  }
  function detachBranch(branch){
    const b=prepared.get(branch);if(!b)return;
    b.active=false;groups.delete(branch);dirtyGroups.delete(b);direct.delete(branch);
  }
  function register(branch){
    branch.updateWorldMatrix(true,true);
    branch.traverse(obj=>{
      if(!obj.isMesh||obj.userData.renderBatch||obj.userData.transientLiner)return;
      let owner=obj;
      while(owner.parent&&owner.parent!==root)owner=owner.parent;
      const previous=registered.get(obj);
      if(previous?.bucket.owner===owner)return;
      if(!groups.has(owner))groups.set(owner,{owner,box:new T.Box3(),meshes:[]});
      const bucket=groups.get(owner);dirtyGroups.add(bucket);
      if(previous){
        // The installed cutaway moves between the two engine mounts.
        dirtyGroups.add(previous.bucket);
        const prior=previous.bucket.meshes;
        prior.splice(prior.indexOf(previous),1);
        previous.bucket=bucket;bucket.meshes.push(previous);return;
      }
      const geometry=obj.geometry;
      if(!geometry?.attributes.position)return;
      const entry=makeEntry(obj,bucket);
      registered.set(obj,entry);bucket.meshes.push(entry);
      bucket.box.union(entry.box);
    });
  }
  function boundsChanged(branch){
    if(!branch){allDirty=true;return;}
    let owner=branch;while(owner.parent&&owner.parent!==root)owner=owner.parent;
    const bucket=groups.get(owner);if(bucket)dirtyGroups.add(bucket);
  }
  function refresh(){
    // The scene already updates world transforms before rendering. The explicit
    // update here also supports a click immediately following a preset change.
    for(const bucket of allDirty?groups.values():dirtyGroups){
      bucket.owner.updateWorldMatrix(true,true);
      bucket.box.makeEmpty();
      for(const entry of bucket.meshes){
        const instancesChanged=entry.obj.isInstancedMesh&&entry.obj.instanceMatrix.version!==entry.version;
        if(instancesChanged){
          entry.version=entry.obj.instanceMatrix.version;
          entry.instances=instanceTree(entry.obj);entry.shape.computeBoundingBox();
        }
        if(instancesChanged||!entry.matrix.equals(entry.obj.matrixWorld)){
          entry.matrix.copy(entry.obj.matrixWorld);
          entry.box.copy(entry.shape.boundingBox).applyMatrix4(entry.matrix);
        }
        bucket.box.union(entry.box);
      }
    }
    allDirty=false;dirtyGroups.clear();
  }
  function intersect(raycaster,firstHit=false){
    const start=performance.now(),originalFar=raycaster.far;
    candidates.length=0;let tested=0;
    if(allDirty||dirtyGroups.size)refresh();
    for(const bucket of groups.values()){
      if(!bucket.owner.visible||!raycaster.ray.intersectsBox(bucket.box))continue;
      for(const entry of bucket.meshes){
        const {box,obj}=entry;
        if(obj.material.visible===false||!within(obj,root)||!raycaster.ray.intersectBox(box,intersection))continue;
        const distance=box.containsPoint(raycaster.ray.origin)?0:intersection.distanceTo(raycaster.ray.origin);
        if(distance<=originalFar)candidates.push({entry,distance});
      }
    }

    candidates.sort((a,b)=>a.distance-b.distance);
    let nearest=originalFar,winner,materialIndex,record;
    function test(obj,n,precise=obj){
      hits.length=0;precise.raycast(raycaster,hits);tested+=n;
      for(const hit of hits){
        if(hit.distance<nearest-.00015||hit.distance<=nearest+.00015&&tagged(obj,'inspectId')&&!tagged(winner,'inspectId')){
          nearest=hit.distance;winner=obj;if(firstHit)record={...hit,object:obj};materialIndex=hit.face?.materialIndex??0;raycaster.far=nearest+.00015;
        }
      }
    }
    try{
      // A click can beat the idle job. Use real geometry immediately and
      // switch to its index only when every leaf is available.
      for(const branch of direct){
        if(!within(branch,root))continue;
        branch.updateWorldMatrix(true,true);branch.traverseVisible(obj=>{
          if(obj.isMesh&&obj.material?.visible!==false&&!obj.userData.renderBatch&&!obj.userData.transientLiner)
            test(obj,indexCount(obj.geometry)/3);
        });
      }
      for(const {entry,distance} of candidates){
        if(distance>raycaster.far)break;
        const {obj,tree}=entry,g=obj.geometry;
        if(entry.instances){
          localRay.copy(raycaster.ray).applyMatrix4(inverse.copy(obj.matrixWorld).invert());
          instanceMesh.material=obj.material;instanceMesh.geometry=g;
          function visitInstances(node){
            if(!localRay.intersectsBox(node.box))return;
            if(node.low){visitInstances(node.low);visitInstances(node.high);return;}
            obj.getMatrixAt(node.instance,instanceMatrix);
            instanceMesh.matrixWorld.multiplyMatrices(obj.matrixWorld,instanceMatrix);
            test(obj,indexCount(g)/3,instanceMesh);
          }
          visitInstances(entry.instances);continue;
        }
        // A settled cut can replace the element buffer while sharing positions.
        // Its predecessor's triangle leaf offsets cannot index the new view.
        if(!tree?.data||g.index!==entry.shape.index){test(obj,indexCount(g)/3);continue;}
        localRay.copy(raycaster.ray).applyMatrix4(inverse.copy(obj.matrixWorld).invert());
        const original=g.drawRange,range={start:0,count:0};
        const low=original.start,high=Math.min(indexCount(g),low+original.count);
        const {boxes,links}=tree.data;
        function visit(node){
          blockBox.min.fromArray(boxes,node*6);blockBox.max.fromArray(boxes,node*6+3);
          if(!localRay.intersectsBox(blockBox))return;
          const child=links[node*2],end=links[node*2+1];
          if(child>=0){visit(child);visit(end);return;}
          range.start=Math.max(low,-1-child);range.count=Math.min(high,end)-range.start;
          if(range.count>0)test(obj,range.count/3);
        }
        try{g.drawRange=range;visit(0);}finally{g.drawRange=original;}
      }
    }finally{raycaster.far=originalFar;}
    if(firstHit)return record??null;
    metrics.candidates=candidates.length;metrics.triangleTests=tested;
    const material=Array.isArray(winner?.material)?winner.material[materialIndex]:winner?.material;
    metrics.winner=winner?{
      materialName:material?.name||'',materialType:material?.type||'',
      inspectId:tagged(winner,'inspectId')?.userData.inspectId||'',
      part:tagged(winner,'part')?.userData.part||'',meshName:winner.name||''
    }:null;
    metrics.lastPickMs=performance.now()-start;
    root.userData.lastPickStats=metrics;
    return winner;
  }
  function swap(node){
    current=node;
    const batches=root.parent?.userData.lessonApp?.batches;
    for(const [mesh,g] of selected){mesh.geometry=g;delete mesh.userData.inspectionHighlighted;batches?.changed(mesh);}
    selected.clear();
    node?.traverseVisible(mesh=>{
      if(!mesh.isMesh||mesh.userData.renderBatch)return;
      const mats=Array.isArray(mesh.material)?mesh.material:[mesh.material];
      if(!mats.some(m=>m.isMeshStandardMaterial))return;
      const original=mesh.geometry;
      selected.set(mesh,original);mesh.geometry=selectedGeometry(original);
      mesh.userData.inspectionHighlighted=true;
      batches?.changed(mesh);
    });
  }
  function mark(node,entry){
    if(entry===undefined&&node){
      let top=node;while(top.parent)top=top.parent;
      const id=tagged(node,'inspectId')?.userData.inspectId;
      entry=top.userData.lessonApp?.panels?.get(id);
    }
    pinned=entry||null;preview=null;drawBorder();
    target=pinned?null:node||null;if(!current&&target){swap(target);inspectionFade.value=0;}
    if(globalThis.__NG_VERIFY__||new URLSearchParams(location.search).get('capture')==='1'||matchMedia('(prefers-reduced-motion: reduce)').matches)advance(0,true);
  }
  function advance(dt,instant){
    const before=inspectionFade.value,step=instant?1:dt/.20;
    if(current!==target){
      inspectionFade.value=Math.max(0,before-step);
      if(!inspectionFade.value)swap(target);
    }
    if(current&&current===target)inspectionFade.value=Math.min(1,inspectionFade.value+step);
    return current!==target||Boolean(current&&inspectionFade.value<1)||before!==inspectionFade.value;
  }
  register(root);return {register,prepareBranch,attachBranch,detachBranch,mark,previewPanel,pick:ray=>intersect(ray),firstHit:ray=>intersect(ray,true),boundsChanged,metrics,advance,get ready(){return Promise.all(jobs);}};
}
