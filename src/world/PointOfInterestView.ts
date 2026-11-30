import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, VertexData } from '@babylonjs/core';
import { ARROYO_CROSSING, WATERFALL } from './geographicFeatures';
import {BRIDGE_DEFINITIONS,createBridgeRoutes} from './mountainRoutes';
import {buildRoadBridge,createBridgeMaterials} from './RoadBridge';
import type { PointOfInterest } from './pointsOfInterest';
import type { PlayablePlace } from './geography/PlayablePlaces';

/** Existing bridges/portals own their world-space geometry; only their marker
 * needs an anchor. Other POIs are authored directly at the resolved position. */
export function createPlacedPointOfInterestView(scene:Scene,parent:TransformNode,place:PointOfInterest,
  destination:PlayablePlace,heightAt:(x:number,z:number)=>number,owner?:TransformNode):TransformNode{
  if(!owner)return createPointOfInterestView(scene,parent,{...place,x:destination.x,z:destination.z,name:destination.name},heightAt);
  const anchor=new TransformNode(`lugar-${place.id}-marcador`,scene);
  anchor.parent=parent;anchor.position.set(destination.x,heightAt(destination.x,destination.z),destination.z);
  anchor.setParent(owner);
  return anchor;
}

/** Reusable low-poly placeholders; place definitions live in pointsOfInterest.ts. */
export function createPointOfInterestView(
  scene:Scene,parent:TransformNode,place:PointOfInterest,heightAt:(x:number,z:number)=>number
):TransformNode{
  const root=new TransformNode(`lugar-${place.id}`,scene);
  root.parent=parent;
  root.position.set(place.x,heightAt(place.x,place.z),place.z);
  if(place.kind==='bridge'){
    // A standalone POI preview has no MountainPassSystem to supply an owner.
    const def=BRIDGE_DEFINITIONS.find(b=>b.id===place.id)??ARROYO_CROSSING;
    const a={x:(def.a.x-def.b.x)/2,z:(def.a.z-def.b.z)/2},b={x:-a.x,z:-a.z};
    const ground=(x:number,z:number)=>heightAt(place.x+x,place.z+z)-root.position.y;
    const [route]=createBridgeRoutes(ground,[{...def,a,b}]),materials=createBridgeMaterials(scene);
    const iron=new StandardMaterial('herrajes-puente',scene);
    iron.diffuseColor=new Color3(.23,.30,.28);
    buildRoadBridge(root,route,ground,materials,iron,def.id==='viaducto-canon'||def.id==='puente-cordillera');
    root.onDisposeObservable.addOnce(()=>{for(const mat of [...Object.values(materials),iron])mat.dispose(false,true);});
    return root;
  }
  const material=(name:string,color:string,alpha=1):StandardMaterial=>{
    const mat=new StandardMaterial(`lugar-${place.id}-${name}`,scene);
    mat.diffuseColor=Color3.FromHexString(color);
    mat.specularColor=new Color3(.12,.15,.16);
    mat.alpha=alpha;
    return mat;
  };
  const stone=material('piedra','#899497');
  const dark=material('sombra','#3a4449');
  const water=material('agua','#c1e9e5',.2);
  water.emissiveColor=new Color3(.018,.04,.045);
  water.backFaceCulling=false;
  const box=(name:string,w:number,h:number,d:number,x:number,y:number,z:number,mat:StandardMaterial):Mesh=>{
    const mesh=MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},scene);
    mesh.parent=root;mesh.position.set(x,y,z);mesh.material=mat;mesh.isPickable=false;
    return mesh;
  };
  const rock=(name:string,diameter:number,x:number,y:number,z:number,sx=1,sy=.65,sz=1):Mesh=>{
    const mesh=MeshBuilder.CreateSphere(name,{diameter,segments:6},scene);
    mesh.parent=root;mesh.position.set(x,y,z);mesh.scaling.set(sx,sy,sz);mesh.material=stone;mesh.isPickable=false;
    return mesh;
  };
  if(place.kind==='waterfall'){
    rock('roca-mirador',6,0,.9,0,1,.35,1);
    for(const dx of [-3,3])rock('roca-cascada',4,dx,1,-4);
    // Narrow streaks follow the actual falling river profile; no floating wall.
    for(const offset of [-6,0,6]){
      const stripe=new Mesh('veta-cascada',scene);
      const data=new VertexData();
      data.positions=[
        WATERFALL.x+offset-.45,WATERFALL.top+.08,WATERFALL.topZ,
        WATERFALL.x+offset+.45,WATERFALL.top+.08,WATERFALL.topZ,
        WATERFALL.x+offset+1.45,WATERFALL.bottom+.08,WATERFALL.bottomZ,
        WATERFALL.x+offset+.55,WATERFALL.bottom+.08,WATERFALL.bottomZ
      ];
      data.indices=[0,1,2,0,2,3];
      data.normals=[0,1,0,0,1,0,0,1,0,0,1,0];
      data.applyToMesh(stripe);
      stripe.parent=parent;stripe.material=water;stripe.isPickable=false;
    }
    const foam=MeshBuilder.CreateDisc('espuma-cascada',{radius:WATERFALL.width*.52,tessellation:24},scene);
    foam.parent=parent;foam.rotation.x=Math.PI/2;
    foam.position.set(WATERFALL.x,WATERFALL.bottom+.1,WATERFALL.z+4);
    foam.scaling.y=.18;foam.material=water;foam.isPickable=false;
  } else if(place.kind==='ruins'){
    for(const [x,z,h] of [[-4,-2,5],[3,-3,3.5],[0,4,4]] as const){
      box('columna-ruina',1.5,h,1.5,x,h/2,z,stone);
      rock('base-ruina',2.6,x,.3,z,1,.25,1);
    }
    box('dintel-caido',5,.8,1.4,-1,.45,5,stone).rotation.y=.25;
  } else if(place.kind==='lookout'){
    rock('terraza-natural',12,0,.5,0,1,.16,1);
    for(const [x,z] of [[-5,0],[5,0],[0,-5]] as const)box('hito-mirador',1.3,2,1.3,x,1,z,stone);
  } else if(place.kind==='cave'){
    box('interior-cueva',7,6,.35,0,3,-2,dark);
    for(const x of [-4,4])rock('pared-cueva',6,x,2,-1,.8,1.2,1);
    rock('arco-cueva',10,0,6,-1,1,.32,.8);
  }
  return root;
}
