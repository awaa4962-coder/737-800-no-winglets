const assert=require('node:assert/strict');

// Measure the rendered white islands from cameras aligned with the actual
// local skin. Lighting, artwork, UV interpolation and mip filtering are the
// same as in the lesson. Enclosure by blue distinguishes spots from bare skin.
async function photographSpots(){
  const T=await import('three'),app=inspection.scene.userData.lessonApp,renderer=app.renderer;
  const cad=(await import('cad-data')).default,root=app.root;
  const width=336,height=176;
  const target=new T.WebGLRenderTarget(width,height,{colorSpace:T.SRGBColorSpace});
  const previous=renderer.getRenderTarget(),pixels=new Uint8Array(width*height*4);
  let barrel;root.traverse(o=>{if(o.userData.paintedBarrel)barrel=o;});
  root.updateMatrixWorld(true);
  function islands(){
    const count=width*height,mask=new Uint8Array(count),queue=new Int32Array(count);
    for(let k=0;k<count;k++){
      const i=k*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2];
      if(b-r>34 && g-r>13)mask[k]=2;
      else if(r>90 && Math.max(r,g,b)-Math.min(r,g,b)<30)mask[k]=1;
    }
    const shapes=[];
    for(let k=0;k<count;k++)if(mask[k]===1){
      let head=0,length=1,minX=width,maxX=0,minY=height,maxY=0;
      let sx=0,sy=0,xx=0,xy=0,yy=0;
      mask[k]=3;queue[0]=k;
      while(head<length){
        const j=queue[head++],x=j%width,y=Math.floor(j/width);
        minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
        sx+=x;sy+=y;xx+=x*x;xy+=x*y;yy+=y*y;
        for(const t of [x>0?j-1:-1,x<width-1?j+1:-1,j-width,j+width]){
          if(t>=0&&t<count&&mask[t]===1){mask[t]=3;queue[length++]=t;}
        }
      }
      if(length<20||length>1800||minX<5||minY<5||maxX>=width-5||maxY>=height-5)continue;
      const cx=sx/length,cy=sy/length;
      const dx=xx/length-cx*cx,dy=yy/length-cy*cy,cov=xy/length-cx*cy;
      const spread=Math.hypot(dx-dy,2*cov),minor=(dx+dy-spread)/2,major=(dx+dy+spread)/2;
      if(minor<=0||major<=0)continue;
      // For a filled ellipse the eigenvalues equal the squared semi-axes / 4.
      // Exclude letters, compound markings and disconnected fragments by area.
      const ellipseFill=length/(4*Math.PI*Math.sqrt(minor*major));
      if(ellipseFill<.84||ellipseFill>1.18)continue;
      const orientation=.5*Math.atan2(2*cov,dx-dy),co=Math.cos(orientation),si=Math.sin(orientation);
      let sea=0;
      for(let i=0;i<16;i++){
        const t=i*Math.PI/8,u=(2*Math.sqrt(major)+3)*Math.cos(t),v=(2*Math.sqrt(minor)+3)*Math.sin(t);
        const x=Math.round(cx+co*u-si*v),y=Math.round(cy+si*u+co*v);
        if(x>=0&&x<width&&y>=0&&y<height&&mask[y*width+x]===2)sea++;
      }
      if(sea>=13)shapes.push({pixels:length,aspect:+Math.sqrt(major/minor).toFixed(3),blueSurround:sea});
    }
    return shapes;
  }
  const rows=[];
  try{
    renderer.setRenderTarget(target);
    for(const side of [1,-1])for(const station of [165,280])for(const theta of [24,75]){
      const right=cad.body.findIndex(row=>row[0]>=station),a=cad.body[right-1],b=cad.body[right];
      const f=(station-a[0])/(b[0]-a[0]),mid=(a[1]+a[2]+f*(b[1]+b[2]-a[1]-a[2]))*.5;
      const dir=new T.Vector3(0,Math.cos(theta*Math.PI/180),side*Math.sin(theta*Math.PI/180));
      const center=root.localToWorld(new T.Vector3(station,mid,0));
      const hit=new T.Raycaster(center.clone().addScaledVector(dir,4),dir.clone().negate(),0,6).intersectObject(barrel,false)[0];
      if(!hit)throw Error('No fuselage at spot survey station '+station+' / '+theta);
      const normal=hit.face.normal.clone().transformDirection(barrel.matrixWorld);
      const span=1.5;
      const cam=new T.OrthographicCamera(-span*width/height/2,span*width/height/2,span/2,-span/2,.01,20);
      cam.position.copy(hit.point).addScaledVector(normal,3.9);
      cam.up.set(0,Math.sin(theta*Math.PI/180),-side*Math.cos(theta*Math.PI/180));
      cam.lookAt(hit.point);cam.updateMatrixWorld();
      renderer.render(app.scene,cam);
      renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
      rows.push({side,station,theta,normal:normal.toArray(),spots:islands()});
    }
  }finally{
    renderer.setRenderTarget(previous);target.dispose();app.invalidate();
  }
  return rows;
}

module.exports=async function surfaceCheck({run},baseline=false){
  const views=await run('('+photographSpots.toString()+')()');
  const measures={};
  for(const [name,theta] of [['crown',24],['flank',75]]){
    const spots=views.filter(x=>x.theta===theta).flatMap(x=>x.spots).map(x=>x.aspect).sort((a,b)=>a-b);
    const quantile=q=>spots.length?spots[Math.min(spots.length-1,Math.floor(spots.length*q))]:null;
    measures[name]={count:spots.length,median:quantile(.5),p90:quantile(.9)};
    if(!baseline){
      assert(spots.length>=6,'Too few enclosed markings in '+name+' tangent photographs: '+spots.length);
      assert(quantile(.5)<=1.65,'Stretched spot field at '+name+': '+JSON.stringify(measures[name]));
    }
  }
  return {method:'Local tangent cameras, production paint and lighting, blue-enclosed spot covariance',measures,views};
};
