// Executed in the WebGL document, in aircraft CAD inches.
module.exports = function meshClearance(T,root) {
  const toCad = root.matrixWorld.clone().invert();
  const point = (object,vec) => vec.clone().applyMatrix4(object.matrixWorld).applyMatrix4(toCad);
  const xyz = () => new T.Vector3();

  // Use the actual indexed skin after applying its accumulated transform.
  function triangles(object,clip) {
    const result=[];
    function append(g,matrix) {
      if (!g.boundingBox) g.computeBoundingBox();
      if (clip && !clip.intersectsBox(g.boundingBox.clone().applyMatrix4(matrix))) return;
      const p=g.attributes.position, vertices=Array.from({length:p.count},(_,i)=>xyz().fromBufferAttribute(p,i).applyMatrix4(matrix));
      const index=g.index,count=index?index.count:p.count;
      for (let i=0;i<count;i+=3) {
        const v=[0,1,2].map(k=>vertices[index?index.getX(i+k):i+k]);
        const box=new T.Box3().setFromPoints(v);
        if (!clip || box.intersectsBox(clip)) result.push({v,box});
      }
    }
    object.traverse(mesh => {
      if (!mesh.isMesh) return;
      const base=new T.Matrix4().multiplyMatrices(toCad,mesh.matrixWorld);
      if(!mesh.isInstancedMesh)return append(mesh.geometry,base);
      const matrix=new T.Matrix4();
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,matrix);
        append(mesh.geometry,matrix.premultiply(base));
      }
    });
    return result;
  }
  function tree(tris) {
    const box=tris.reduce((b,t)=>b.union(t.box),new T.Box3());
    if (tris.length<=16) return {box,tris};
    const size=box.getSize(xyz()),axis=size.x>=size.y&&size.x>=size.z?'x':size.y>=size.z?'y':'z';
    tris.sort((a,b)=>(a.box.min[axis]+a.box.max[axis])-(b.box.min[axis]+b.box.max[axis]));
    const mid=Math.floor(tris.length/2);
    return {box,children:[tree(tris.slice(0,mid)),tree(tris.slice(mid))]};
  }
  const ray=new T.Ray(), plane=new T.Plane(),direction=xyz(),hit=xyz();
  function crosses(a,b) {
    plane.setFromCoplanarPoints(...b);
    for (let k=0;k<3;k++) {
      const start=a[k],end=a[(k+1)%3],d=plane.distanceToPoint(start),e=plane.distanceToPoint(end);
      if (d*e>=0 || Math.min(Math.abs(d),Math.abs(e))<1e-6) continue;
      ray.set(start,direction.subVectors(end,start).normalize());
      if (ray.intersectTriangle(...b,false,hit)) return true;
    }
    return false;
  }
  function intersects(t,node) {
    if (!t.box.intersectsBox(node.box)) return false;
    if (node.children) return node.children.some(c=>intersects(t,c));
    return node.tris.some(u=>u.box.intersectsBox(t.box)&&(crosses(u.v,t.v)||crosses(t.v,u.v)));
  }
  function clearance(parts,obstacle,label) {
    for (const part of parts) {
      const contact=triangles(part,obstacle.box).find(t=>intersects(t,obstacle));
      if(contact) throw Error(label+' / '+part.name+' intersects at '+hit.toArray().join(','));
    }
  }
  return {toCad,point,xyz,triangles,tree,clearance};
};
