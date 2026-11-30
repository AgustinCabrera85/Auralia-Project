import { BRISALIA_BENCHES, BRISALIA_BUILDINGS, BRISALIA_CARPENTRY, BRISALIA_SCALE, BRISALIA_ROADS, BRISALIA_LANDING, brisaliaRoadEdge } from '../src/world/brisaliaLayout.ts';
import { CharacterTraversalController } from '../src/game/CharacterTraversalController.ts';
import { auditCastleFloors } from './brisalia-castle-floor.browser.mjs';
import { brisaliaWayfinding } from '../src/world/wayfindingData.ts';

export async function walkBrisaliaPaths(world){
  const village=world.village,sites=brisaliaWayfinding(village.origin);
  const market=sites.find(s=>s.id==='central'),bank=sites.find(s=>s.id==='river-lane');
  const results=[];
  for(const route of [market.routes.find(r=>r.label==='Monasterio'),market.routes.find(r=>r.label==='Pasarela del Río'),bank.routes[0]]){
    const points=route.points,start=points[0],walker=new CharacterTraversalController(),zone=world.zones.get('brisalia');
    await world.travelGeographic(...start);
    walker.teleport(start[0],world.walkHeightAt(...start),start[1]);
    let frames=0;
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i];
      for(let ticks=0;;ticks++){
        const p=walker.position,dx=x-p.x,dz=z-p.z,d=Math.hypot(dx,dz);
        if(d<.45)break;
        if(ticks>800)throw Error(route.label+' blocked at '+JSON.stringify(p)+' heading to '+[x,z]);
        if(frames++%24===0)world.streamMainland(p.x,p.z,9);
        const physics=world.traversalWorld(zone,p.y);
        walker.step(1/30,{moveX:dx/d,moveZ:dz/d,forwardX:dx/d,forwardZ:dz/d,horizontal:0,vertical:1,
          run:false,sprint:false,jumpPressed:false},physics);
        if(walker.mode==='swimming'||walker.mode==='climbing')throw Error(route.label+' requires '+walker.mode);
      }
    }
    results.push({destination:route.label,metres:Math.round(route.distance/BRISALIA_SCALE),frames});
  }
  return results;
}

export async function rideBrisaliaFootbridge(world){
  const {fauna}=world,zone=world.zones.get('brisalia'),origin=world.village.origin;
  const bridge=BRISALIA_LANDING,S=BRISALIA_SCALE,z=origin.z+bridge.z*S;
  const west=origin.x+(bridge.start-2)*S,east=origin.x+(bridge.end+2)*S;
  for(const [from,to,direction] of [[west,east,1],[east,west,-1]]){
    await world.travelGeographic(from,z);
    fauna.restoreHorse({x:from,z,yaw:direction*Math.PI/2});
    const horse=fauna.horse,p=horse.root.position;
    p.y=world.walkHeightAt(from,z);horse.placed=true;horse.show(true);
    fauna.phase='montado';fauna.seatWeight=1;
    try{
      for(let i=0;i<500&&(to-p.x)*direction>0;i++){
        fauna.step(1/50,0,1,true,direction<0,world.traversalWorld(zone,p.y));
      }
      if((to-p.x)*direction>0||Math.abs(z-p.z)>S)
        throw Error('Horse blocked on the timber bridge at '+p.x+', '+p.z);
    }finally{fauna.leave();}
  }
  return ['trote','galope'];
}

export async function auditStreetFronts(world){
  const village=world.village,S=BRISALIA_SCALE;
  await village.ready;
  const check=(value,message)=>{if(!value)throw Error(message);};
  let straps=0;
  for(const {root} of village.buildings.values()){
    const anchors=root.metadata.authoredAnchors??[];
    for(const hinge of anchors){
      const key=/^(.*_window\d+)_hinge(-?1)/.exec(hinge.name);
      if(!key)continue;
      const panel=anchors.find(a=>a.name===key[1]+'_shutter'+key[2]);
      check(panel && panel.min[2]>=hinge.max[2]-.0002 && panel.min[2]-hinge.max[2]<.012,
        hinge.name+' sits on the outer shutter face');
      straps++;
    }
  }
  check(straps>100,'checked shutter hardware throughout the settlement');
  const o=village.origin,surface=world.geographicWorld.surface;
  for(const b of BRISALIA_BENCHES){
    const x=o.x+b.x*S,z=o.z+b.z*S;
    const y=surface.heightAt(x,z);
    const seat=village.ground(x,z,y+S,S);
    check(seat?.rockId.includes('mobiliario')&&Math.abs(seat.height-y-.4825*S)<.03,'seat matches the visible slats');
  }
  const shopX=o.x+BRISALIA_CARPENTRY.x*S,shopZ=o.z+BRISALIA_CARPENTRY.z*S;
  check(village.ground(shopX,shopZ,surface.heightAt(shopX,shopZ)+1.3*S,S)?.rockId.includes('carpinteria'),'solid work surface');
  check(brisaliaRoadEdge(shopX-o.x,shopZ-o.z-1.7*S)<0,'workbench connects to the street');
  const zone=world.zones.get('brisalia');
  for(const id of ['aro','mira','nilo','taller']){
    const actor=zone.nodes.find(a=>a.id===id);
    check(actor?.enabled&&actor.visual.isEnabled(),id+' interaction available');
  }
  return {straps,seats:BRISALIA_BENCHES.length};
}

/** Runs against the actual playable world, including imported geometry. */
export async function auditVillage(world){
  await world.village.ready;
  const check=(condition,message)=>{if(!condition)throw new Error(message);};
  check(world.village.errors.length===0,'Every prefab loads');
  await auditStreetFronts(world);
  check(world.village.buildings.size===28,'Exactly 28 unique building IDs');
  check(!world.zones.get('brisalia').root.getDescendants().some(n=>n.name==='casa-pueblo'),'Old placeholder houses removed');
  const buildings=[];
  for(const b of BRISALIA_BUILDINGS){
    const placed=world.village.buildings.get(b.id);
    check(!!placed,`${b.id} exists`);
    check(placed.root.metadata.revision===b.revision,`${b.id} loads the intended revision`);
    check(world.scene.transformNodes.filter(n=>n.name===`brisalia:${b.id}`).length===1,`${b.id} unique root`);
    check(Math.abs(placed.root.scaling.x-BRISALIA_SCALE)<1e-8,`${b.id} uses the 1.40 m Santi reference`);
    const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
    for(const m of placed.meshes){
      m.computeWorldMatrix(true);const bounds=m.getBoundingInfo().boundingBox;
      bounds.minimumWorld.asArray().forEach((v,i)=>min[i]=Math.min(min[i],v));
      bounds.maximumWorld.asArray().forEach((v,i)=>max[i]=Math.max(max[i],v));
    }
    const localMin=[Infinity,Infinity],localMax=[-Infinity,-Infinity];
    for(const mesh of placed.meshes){
      const box=mesh.getBoundingInfo().boundingBox;
      for(const [i,k] of ['x','z'].entries()){
        localMin[i]=Math.min(localMin[i],box.minimum[k]);localMax[i]=Math.max(localMax[i],box.maximum[k]);
      }
    }
    check(Math.abs((localMax[0]-localMin[0])*BRISALIA_SCALE-b.width)<.05,`${b.id} correct local width`);
    check(Math.abs((localMax[1]-localMin[1])*BRISALIA_SCALE-b.depth)<.05,`${b.id} correct local depth`);
    check(Math.abs(max[1]-min[1]-b.height)<.05,`${b.id} upright`);
    const yaw=b.yaw*Math.PI/180,c=Math.cos(yaw),s=Math.sin(yaw),p=placed.root.position;
    for(const u of [-b.width/2,b.width/2])for(const v of [-b.depth/2,b.depth/2]){
      const h=world.geographicWorld.surface.heightAt(p.x+u*c+v*s,p.z-u*s+v*c);
      check(Math.abs(h-p.y)<.04,`${b.id} foundation meets terrain at its rotated corners`);
    }
    buildings.push({id:b.id,boundsMin:min,boundsMax:max,batches:placed.meshes.length});
  }
  for(let i=0;i<buildings.length;i++)for(let j=i+1;j<buildings.length;j++){
    const a=buildings[i],b=buildings[j];
    check(a.boundsMax[0]+1<b.boundsMin[0]||b.boundsMax[0]+1<a.boundsMin[0]||
      a.boundsMax[2]+1<b.boundsMin[2]||b.boundsMax[2]+1<a.boundsMin[2],`${a.id}/${b.id} separated`);
  }
  const o=world.geographicWorld.palace,S=BRISALIA_SCALE,x=o.x;
  const castle=world.village.buildings.get('B28');
  // Babylon splits multi-primitive GLB meshes into individual render objects.
  check(castle.root.metadata.revision===5&&castle.sourceMeshes>=2062,'Rev5 replaces the old castle');
  const castleMaterials=castle.meshes.flatMap(m=>m.material?.subMaterials??[m.material]);
  check(castleMaterials.some(m=>m?.bumpTexture&&m?.metallicTexture),'Rev5 PBR normal and roughness maps retained');
  // Walk the real capsule through source steps and the opened gate into the yard.
  const startZ=o.z+38*S,endZ=o.z+19*S,controller=new CharacterTraversalController();
  await world.travelGeographic(x,startZ,'Palacio de Nácar');
  world.traversal.teleport(x,world.walkHeightAt(x,startZ),startZ);
  world.player.position.set(x,world.walkHeightAt(x,startZ),startZ);
  world.streamMainland(x,startZ,true);
  for(let i=0;i<120&&world.mainland.coverageAt(x,endZ)!=='near';i++)
    await new Promise(r=>setTimeout(r,100));
  controller.teleport(x,world.walkHeightAt(x,startZ),startZ);
  let frames=0;
  for(;frames<1400&&controller.position.z>endZ;frames++){
    const physics=world.traversalWorld(world.zones.get('brisalia'),controller.position.y);
    controller.step(1/60,{moveX:0,moveZ:-1,forwardX:0,forwardZ:-1,horizontal:0,vertical:1,
      run:false,sprint:false,jumpPressed:false},physics);
  }
  check(controller.position.z<=endZ,`Castle entrance walk: ${JSON.stringify(controller.position)}, target Z ${endZ}`);
  const yardZ=o.z+16*S,ground=world.geographicWorld.surface.heightAt(x,yardZ);
  const yardMesh=world.village.ground(x,yardZ,ground+.15,.3);
  check(yardMesh===null,'Courtyard has no building floor over the map terrain');
  const roadMesh=world.scene.getMeshByName('brisalia:connected-streets');
  check(roadMesh.getVerticesData('normal')[1]>.85,'Road normals face up');
  return {count:buildings.length,sourceMetersToWorldUnits:S,buildings,castleWalkFrames:frames,
    courtyardGround:ground,courtyardUsesMapTerrain:true,connectedRoads:BRISALIA_ROADS.length,
    castleFloors:auditCastleFloors(world.village,world.geographicWorld)};
}
