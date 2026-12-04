import { biomeWeightsAt, chunkOf, geographyMasks, hash01, isStarterArea, MAINLAND, sampleMainlandHeight } from './terrainData';
import { waterSurfaceAt } from './geographicFeatures';
import { ASSET_CATALOG, BRISALIA_PLANT_ASSETS, DECORATIVE_TREE_ASSETS } from './assetCatalog';
import { GEOLOGY_FORMATIONS, geologyFaceExcludes, geologyPoint } from './geologyData';
import { insideFoliageForest } from './foliageForestConfig';
import { landscapeVegetation } from './landscapeRegions';
import { regionalAssetAllowed } from './RegionCatalog';
import { mountainRouteExcludes } from './mountainRoutes';
import { nearTerrainSurfaceAt, terrainFootprintAt } from './terrainLod';
import { activeGeography } from './geography/ActiveGeography';
import { worldForestCandidates, worldForestCover, worldForestEnabled } from './geography/WorldForest';
import { castlePlantSteps } from './BrisaliaCastlePlanting';
import { NACAR_PALACE } from './geography/NacarPalace';
import { vegetationTouchesWater } from './geography/VegetationWater';
import { vegetationTouchesBeach } from './geography/VegetationBeach';
import { inBrisaliaCherryDistrict } from './BrisaliaCherryTrees';
import { BRISALIA_LANDING, BRISALIA_SCALE, brisaliaRoadEdge, inBrisaliaFootprint } from './brisaliaLayout';

export const VEGETATION_CONFIG = {
  seed: 89031,
  renderRadiusChunks: { trees: 12, plants: 2 },
  candidatesPerChunk: { arbolito1: 5, arbolito2: 6, arbolito3: 1, plantitas1: 16, arbolitoSeco: 2, tronco1: 4,
    brisaliaMargaritas:0,brisaliaMatorral:0,brisaliaYuyos:0 },
  // The player is roughly 4 m tall; these sizes keep the trees visually dominant.
  baseScale: {
    arbolito1:ASSET_CATALOG[DECORATIVE_TREE_ASSETS.arbolito1].referenceScale*1.95,
    arbolito2:ASSET_CATALOG[DECORATIVE_TREE_ASSETS.arbolito2].referenceScale*1.95,
    arbolito3:ASSET_CATALOG[DECORATIVE_TREE_ASSETS.arbolito3].referenceScale*1.95,
    plantitas1:ASSET_CATALOG.plantitas1.referenceScale,
    arbolitoSeco:ASSET_CATALOG[DECORATIVE_TREE_ASSETS.arbolitoSeco].referenceScale*1.5,
    tronco1:ASSET_CATALOG.tronco1.referenceScale,
    brisaliaMargaritas:ASSET_CATALOG.brisaliaMargaritas.referenceScale,
    brisaliaMatorral:ASSET_CATALOG.brisaliaMatorral.referenceScale,
    brisaliaYuyos:ASSET_CATALOG.brisaliaYuyos.referenceScale
  },
  scaleVariation: 0.16,
  crownRadius: { arbolito1: 2.7, arbolito2: 4, arbolito3: 2.4, plantitas1: 0.5, arbolitoSeco: 3.7, tronco1: .5,
    brisaliaMargaritas:.45,brisaliaMatorral:.55,brisaliaYuyos:.4 },
  clusterCellSize: 135,
  minHeightAboveWater: { trees: 1.5, plants: 0.55 },
  maxSlope: { trees: 0.45, plants: 0.62 },
  roadMaskLimit: 0.55,
  obstacleRadius: { arbolito1: 1.95, arbolito2: 2.275, arbolito3: 2.7625, arbolitoSeco: 1.8 }
} as const;

export type VegetationKind = keyof typeof VEGETATION_CONFIG.candidatesPerChunk;
export type VegetationExclusion = { x: number; z: number; radius: number;
  buildingId?:string;
  /** Coarse tree clearance can defer to the grass system's exact village mask. */
  excludeGrass?: boolean };
export type VegetationPlacement = {
  kind: VegetationKind;
  x: number;
  y: number;
  z: number;
  scale: number;
  yaw: number;
  obstacleRadius: number;
  castleBorder?:true;
  vergeAccent?:true;
};

const kinds: readonly VegetationKind[] = ['arbolito1','arbolito2','arbolito3','plantitas1','arbolitoSeco','tronco1'];
const clamp01 = (value:number):number => Math.max(0,Math.min(1,value));

/** World-space cluster centers cross chunk borders, while seeded candidates avoid a visible grid. */
function clusterAt(x:number,z:number):number {
  const size=VEGETATION_CONFIG.clusterCellSize;
  const gx=Math.floor(x/size),gz=Math.floor(z/size);
  let influence=0;
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
    const cx=gx+dx,cz=gz+dz;
    const px=(cx+.15+.7*hash01(cx,cz,VEGETATION_CONFIG.seed+1))*size;
    const pz=(cz+.15+.7*hash01(cx,cz,VEGETATION_CONFIG.seed+2))*size;
    const radius=42+36*hash01(cx,cz,VEGETATION_CONFIG.seed+3);
    influence=Math.max(influence,1-clamp01((Math.hypot(x-px,z-pz)-radius*.25)/(radius*.95)));
  }
  return influence;
}

const densityWeights:Record<VegetationKind,[number,number,number,number,number,number]>={
  // valle, bosque, sierras, humedales, costa, cumbres
  arbolito1:[.58,.4,.12,.15,.08,.02],
  arbolito2:[.1,.8,.08,.12,.025,.01],
  arbolito3:[.035,.1,.025,.055,.01,.02],
  plantitas1:[.72,.48,.12,.78,.18,.03],
  brisaliaMargaritas:[0,0,0,0,0,0],
  brisaliaMatorral:[0,0,0,0,0,0],
  brisaliaYuyos:[0,0,0,0,0,0],
  arbolitoSeco:[.01,.22,.05,.015,.005,.01],
  tronco1:[.035,.28,.02,.035,.005,.005]
};

function densityAt(kind:VegetationKind,x:number,z:number,w:ReturnType<typeof biomeWeightsAt>,wetness:number,cluster:number):number {
  const d=densityWeights[kind];
  let probability=d[0]*w.valle+d[1]*w.ecos+d[2]*w.sierras+d[3]*w.nacar+d[4]*w.costa+d[5]*w.cumbres;
  if(kind==='arbolito3'){
    const special=Math.max(
      Math.exp(-(Math.hypot(x+350,z+285)**2)/(115**2)),
      Math.exp(-(Math.hypot(x-200,z+660)**2)/(130**2))
    );
    probability+=special*.32;
  }
  const grouping=kind==='plantitas1'||kind==='tronco1' ? .42+.58*cluster : .12+.88*cluster;
  const moisture=kind==='plantitas1'||kind==='tronco1' ? .72+.65*wetness : 1-.48*wetness;
  const landscape=activeGeography()?.vegetationAt?.(x,z)??(activeGeography()?{grass:1,trees:1}:landscapeVegetation(x,z));
  return clamp01(probability*grouping*moisture*(kind==='plantitas1'?landscape.grass:landscape.trees));
}

/** Pure per-chunk distribution. Never reads the current player or load order. */
export function vegetationForChunk(cx:number,cz:number,exclusions:readonly VegetationExclusion[]=[]):VegetationPlacement[]{
  const work=vegetationForChunkSteps(cx,cz,exclusions);
  let step=work.next();
  while(!step.done)step=work.next();
  return step.value;
}

export function *vegetationForChunkSteps(cx:number,cz:number,exclusions:readonly VegetationExclusion[]=[]):Generator<void,VegetationPlacement[]>{
  const size=MAINLAND.chunkSize,placements:VegetationPlacement[]=[];
  const world=activeGeography();
  const forest=worldForestEnabled(),forestCandidates=forest?worldForestCandidates(cx,cz):[];
  const grid=new Map<string,number>();
  const gridHeight=(x:number,z:number):number=>{
    const key=`${x}:${z}`;
    let h=grid.get(key);
    if(h===undefined){h=sampleMainlandHeight(x,z);grid.set(key,h);}
    return h;
  };
  for(const kind of kinds){
    const newTrees=forest&&kind!=='plantitas1'&&kind!=='tronco1';
    const candidates=newTrees?forestCandidates.filter(p=>p.kind===kind):[];
    const count=newTrees?candidates.length:VEGETATION_CONFIG.candidatesPerChunk[kind];
    for(let i=0;i<count;i++){
      if(i%4===0)yield;
      const seed=VEGETATION_CONFIG.seed+i*17+kinds.indexOf(kind)*1009;
      const candidate=candidates[i];
      const x=candidate?.x??(cx+hash01(cx,cz,seed+1))*size;
      const z=candidate?.z??(cz+hash01(cx,cz,seed+2))*size;
      const desert=activeGeography()?.desertAt?.(x,z)??0;
      const dryDensity=Math.pow(1-desert*(kind==='arbolitoSeco'?.82:1),2);
      // The dry interior has only occasional dead wood; skip height sampling there.
      if(dryDensity===0)continue;
      if(isStarterArea(x,z)||(!activeGeography()&&(geologyFaceExcludes(x,z)||insideFoliageForest(x,z)||
        mountainRouteExcludes(x,z)||!regionalAssetAllowed(kind,x,z))))continue;
      const water=activeGeography()?.source.seaLevel??MAINLAND.waterLevel;
      const tree=kind!=='plantitas1'&&kind!=='tronco1';
      if(tree&&world&&inBrisaliaCherryDistrict(x-world.town.x,z-world.town.z))continue;
      const variation=1+VEGETATION_CONFIG.scaleVariation*(2*(candidate?.variation??hash01(cx,cz,seed+4))-1);
      const scale=VEGETATION_CONFIG.baseScale[kind]*variation;
      const crownRadius=VEGETATION_CONFIG.crownRadius[kind]*scale;
      if(world){
        if((world.vegetationClearanceAt?.(x,z)??Infinity)<crownRadius+1)continue;
        const tx=x-world.town.x,tz=z-world.town.z;
        if(Math.abs(tx)<600&&Math.abs(tz)<600&&
          (brisaliaRoadEdge(tx,tz)<crownRadius+1||inBrisaliaFootprint(tx,tz,crownRadius)))continue;
      }else if(mountainRouteExcludes(x,z,crownRadius))continue;
      const masks=geographyMasks(x,z);
      if(masks.road>VEGETATION_CONFIG.roadMaskLimit)continue;
      if(exclusions.some(o=>Math.hypot(x-o.x,z-o.z)<o.radius+crownRadius))continue;
      const cluster=clusterAt(x,z);
      const w=biomeWeightsAt(x,z);
      const wetness=clamp01(masks.lake*.7+masks.river*.55+w.nacar*.65);
      const probability=newTrees?(.015+.925*worldForestCover(x,z))*(.6+.4*cluster)*(1-.8*w.cumbres-.35*w.sierras)*
        (world?.vegetationAt?.(x,z).trees??1):densityAt(kind,x,z,w,wetness,cluster);
      if((candidate?.chance??hash01(cx,cz,seed+3))>=probability*dryDensity)continue;
      const h=nearTerrainSurfaceAt(x,z,gridHeight).height;
      if(h<water+(tree?VEGETATION_CONFIG.minHeightAboveWater.trees:VEGETATION_CONFIG.minHeightAboveWater.plants))continue;
      const inlandWater=waterSurfaceAt(x,z);
      if(inlandWater&&h<inlandWater.level+(tree?1.7:.35))continue;
      if(tree&&world&&vegetationTouchesBeach(world.source,x,z,crownRadius+1,gridHeight))continue;
      if(world&&vegetationTouchesWater(world,x,z,crownRadius+(tree?1.5:.4)))continue;
      const radius=tree?VEGETATION_CONFIG.obstacleRadius[kind as keyof typeof VEGETATION_CONFIG.obstacleRadius]*variation:kind==='tronco1'?.7*variation:0;
      const support=terrainFootprintAt(x,z,tree?Math.max(.6,radius*.65):kind==='tronco1'?1.5:.35,gridHeight);
      if(support.maxSlope>(tree?VEGETATION_CONFIG.maxSlope.trees:VEGETATION_CONFIG.maxSlope.plants)||
        support.maxHeight-support.minHeight>(tree?1:kind==='tronco1'?.65:.4))continue;
      const clearance=Math.max(tree?5:2.5,crownRadius);
      if([[-clearance,0],[clearance,0],[0,-clearance],[0,clearance]].some(([dx,dz])=>sampleMainlandHeight(x+dx,z+dz)<=water+.2))continue;
      if(tree&&placements.some(p=>p.obstacleRadius>0&&Math.hypot(p.x-x,p.z-z)<.6*(VEGETATION_CONFIG.crownRadius[p.kind]*p.scale+crownRadius)))continue;
      placements.push({kind,x,y:support.minHeight-.03,z,scale,yaw:(candidate?.yaw??hash01(cx,cz,seed+5))*Math.PI*2,obstacleRadius:radius});
    }
  }
  for(const formation of activeGeography()?[]:GEOLOGY_FORMATIONS)for(let i=-1;i<=1;i++){
    const across=formation.kind==='canyon'?68+(i===0?8:0):51+(i===0?8:0);
    const point=geologyPoint(formation,i*22,across);
    const cell=chunkOf(point.x,point.z);
    if(cell.cx!==cx||cell.cz!==cz)continue;
    const support=terrainFootprintAt(point.x,point.z,.35,gridHeight),y=support.minHeight-.03;
    const scale=VEGETATION_CONFIG.baseScale.plantitas1;
    if(support.maxSlope>VEGETATION_CONFIG.maxSlope.plants||support.maxHeight-support.minHeight>.4||
      y<=MAINLAND.waterLevel+1||geologyFaceExcludes(point.x,point.z)||insideFoliageForest(point.x,point.z)||
      exclusions.some(e=>Math.hypot(point.x-e.x,point.z-e.z)<e.radius+2)||
      placements.some(p=>p.obstacleRadius>0&&Math.hypot(point.x-p.x,point.z-p.z)<3))continue;
    placements.push({kind:'plantitas1',x:point.x,y,z:point.z,scale,
      yaw:hash01(i,formation.seed,9)*Math.PI*2,obstacleRadius:0});
  }
  const town=world?.town;
  if(town&&cx*size<town.x+BRISALIA_LANDING.start*BRISALIA_SCALE&&(cx+1)*size>town.x-140*BRISALIA_SCALE&&
    cz*size<town.z+326&&(cz+1)*size>town.z-143*BRISALIA_SCALE){
    // Only the objects touching this sector can exclude its low, non-solid plants.
    const obstacles=exclusions.filter(e=>e.excludeGrass!==false&&
      Math.abs(e.x-(cx+.5)*size)<size/2+e.radius+3&&Math.abs(e.z-(cz+.5)*size)<size/2+e.radius+3);
    for(const [index,kind] of BRISALIA_PLANT_ASSETS.entries()){
      const count=[14,9,17][index],chance=[.46,.36,.53][index];
      // A handful of existing flowering assets punctuate the walking view.
      // Their candidates use a separate seed range so the original planting stays in place.
      const vergeLimit=[9,4,4][index];
      let filled=0;
      for(let i=0;i<count+64&&filled<vergeLimit;i++){
        if(i%4===0)yield;
        const seed=VEGETATION_CONFIG.seed+19000+index*1009+i*17;
        const x=(cx+hash01(cx,cz,seed+1))*size,z=(cz+hash01(cx,cz,seed+2))*size;
        const lx=x-town.x,lz=z-town.z;
        const edge=brisaliaRoadEdge(lx,lz);
        const inVerge=edge<7*BRISALIA_SCALE&&lz<-8*BRISALIA_SCALE;
        const accent=i>=count;
        const meadowPocket=accent&&edge>5.5&&edge<24&&clusterAt(x,z)>.47&&lz<-8*BRISALIA_SCALE;
        if(accent&&!(inVerge&&edge>=1.5&&edge<=6.5||meadowPocket))continue;
        if(!inVerge&&!meadowPocket&&(Math.hypot(lx,lz)>300||isStarterArea(x,z)))continue;
        const patch=clusterAt(x,z);
        if(!accent&&hash01(cx,cz,seed+3)>chance*(inVerge?1.35:.8)*(.35+.95*patch))continue;
        const masks=geographyMasks(x,z);
        if((!inVerge&&!meadowPocket&&masks.road>VEGETATION_CONFIG.roadMaskLimit)||masks.lake>.2||masks.river>.2)continue;
        const surface=nearTerrainSurfaceAt(x,z,gridHeight),h=surface.height;
        if(h<(activeGeography()?.source.seaLevel??MAINLAND.waterLevel)+.8)continue;
        const inlandWater=waterSurfaceAt(x,z);
        if(inlandWater&&h<inlandWater.level+.45)continue;
        const support=terrainFootprintAt(x,z,.4,gridHeight);
        if(support.maxSlope>.46||support.maxHeight-support.minHeight>.35)continue;
        const scale=VEGETATION_CONFIG.baseScale[kind]*(.85+.3*hash01(cx,cz,seed+4))*(accent?1.15:1);
        const clearance=VEGETATION_CONFIG.crownRadius[kind]*scale;
        if(edge<clearance+1.4||inBrisaliaFootprint(lx,lz,clearance+1.6)||
          (world.vegetationClearanceAt?.(x,z)??Infinity)<clearance+.5||vegetationTouchesWater(world,x,z,clearance+.4))continue;
        if(obstacles.some(e=>Math.hypot(x-e.x,z-e.z)<e.radius+clearance)||
          placements.some(p=>p.obstacleRadius>0&&Math.hypot(x-p.x,z-p.z)<p.obstacleRadius+clearance))continue;
        placements.push({kind,x,y:support.minHeight-.03,z,scale,
          yaw:hash01(cx,cz,seed+5)*Math.PI*2,obstacleRadius:0,...(accent?{vergeAccent:true as const}:{})});
        if(accent)filled++;
      }
    }
  }
  const border=world?yield* castlePlantSteps(cx,cz,NACAR_PALACE,exclusions,gridHeight):[];
  for(let i=0;i<border.length;i++){
    if(i%4===0)yield;
    const plant=border[i];
    const radius=VEGETATION_CONFIG.crownRadius[plant.kind]*plant.scale;
    // These plants hug the actual walls, inside the coarse castle clearing.
    if(world&&vegetationTouchesWater(world,plant.x,plant.z,radius+.4))continue;
    placements.push(plant);
  }
  return placements;
}
