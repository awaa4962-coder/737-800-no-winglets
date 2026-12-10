import * as T from 'three';
import {GLTFLoader} from './vendor/GLTFLoader.js';
import {HDRLoader} from './vendor/HDRLoader.js';

// The glTF is in metres. Its open door faces +Z; the aircraft nose faces -X.
export async function loadHangar(renderer, apronSlope){
  const [asset, light] = await Promise.all([
    new GLTFLoader().loadAsync('./hangar/aircraft-hangar.glb'),
    new HDRLoader().loadAsync('./hangar/hangar-interior.hdr')
  ]);
  light.mapping=T.EquirectangularReflectionMapping;
  const pmrem=new T.PMREMGenerator(renderer);
  const reflection=pmrem.fromEquirectangular(light);
  pmrem.dispose();light.dispose();
  const room=asset.scene;
  room.rotation.order='ZXY';room.rotation.y=-Math.PI/2;room.rotation.z=apronSlope;
  const sections=[new T.Plane(),new T.Plane(),new T.Plane()];
  const eye=new T.Vector3();
  room.traverse(object=>{
    if(!object.isMesh)return;
    const material=object.material;
    const floor=material.name==='hangar_floor'||material.name.startsWith('line_');
    if(!floor)material.clippingPlanes=sections;
    if(material.name==='hangar_floor'){
      material.color.setHex(0xbac2c1);material.metalness=0;
      material.roughnessMap=null;material.roughness=.82;material.normalScale.setScalar(.3);
    }
    if(['liner_panel','wall_cladding','door_cladding'].includes(material.name)){
      material.metalness=.14;material.roughnessMap=null;material.roughness=.71;
    }
    if(material.name==='window_glass'){
      material.color.setHex(0x456475);material.roughness=.25;material.metalness=.35;
    }
    if(material.name==='rooflight'){
      material.transmission=0;material.emissive.setHex(0xffefd0);material.emissiveIntensity=.7;
    }
    object.receiveShadow=floor;
  });
  function cutNearWalls(camera){
    room.worldToLocal(eye.copy(camera.position));
    // Remove the near wall only after the camera has passed it. Keep the
    // ceiling and side bays in view while inspecting from inside the hall.
    sections[0].normal.set(eye.x>0?-1:1,0,0);
    sections[0].constant=Math.abs(eye.x)>28?28:300;
    sections[1].normal.set(0,0,eye.z>0?-1:1);
    sections[1].constant=eye.z>21?21:eye.z< -21?20:300;
    sections[2].normal.set(0,-1,0);
    sections[2].constant=eye.y>15.5?12.5:300;
    for(const plane of sections)plane.applyMatrix4(room.matrixWorld);
  }
  return {room,reflection,cutNearWalls};
}
