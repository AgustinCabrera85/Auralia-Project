import {Matrix,Quaternion,Vector3} from '@babylonjs/core';
import type {ActiveWorldGeography} from '../geography/ActiveGeography';
import {hash01} from '../terrainData';
import {nearTerrainHeightAt,nearTerrainSurfaceAt} from '../terrainLod';
import {grassHabitatSampler} from './GrassHabitat';
import {TRAVERSAL} from '../../game/traversalRules';
import {BRISALIA_BENCHES,BRISALIA_CARPENTRY,BRISALIA_SCALE,brisaliaPlatformWeight,brisaliaRoadEdge,inBrisaliaFootprint} from '../brisaliaLayout';
import {vegetationTouchesWater} from '../geography/VegetationWater';

export const GRASS_PATCH={size:24,spacing:1.5,nearStart:30,nearEnd:46,
 detailFadeStart:72,detailEnd:96,fadeStart:180,farEnd:240,prefetch:48,
 maxNear:4096,maxSprites:16384,budgetMs:2.5,refreshDistance:6} as const;
export const GRASS_VARIANTS=['short','medium','tall','flower'] as const;
// SantiCharacter uses this same height to scale the avatar. Clumps have unit height.
export const GRASS_HEIGHT={short:[.15,.22],medium:[.23,.34],tall:[.35,.45],flower:[.26,.36]} as const;
export type GrassVariant=typeof GRASS_VARIANTS[number];
export type GrassPlacement={x:number;z:number;variant:GrassVariant;distant:boolean;matrix:Float32Array};
const smooth=(t:number)=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
function noise(x:number,z:number,scale:number):number{
 const gx=Math.floor(x/scale),gz=Math.floor(z/scale),tx=smooth(x/scale-gx),tz=smooth(z/scale-gz);
 const a=hash01(gx,gz,784),b=hash01(gx+1,gz,784),c=hash01(gx,gz+1,784),d=hash01(gx+1,gz+1,784);
 return (a+(b-a)*tx)*(1-tz)+(c+(d-c)*tx)*tz;
}
/** Continuous patches, independent of camera and sector boundaries. */
export function grassPatchDensity(x:number,z:number):number{
 const field=.7*noise(x,z,68)+.3*noise(x,z,23);
 return .06+.89*smooth((field-.22)/.48);
}
/** Small disposable height cache; roots sit on the same triangles as collision. */
export function* generateGrassPatchSteps(px:number,pz:number,world:ActiveWorldGeography,detail=true):Generator<void,GrassPlacement[],void>{
 const size=GRASS_PATCH.size,minX=px*size,minZ=pz*size;
 if(!world.source.isReady([minX-6,minZ-6,minX+size+6,minZ+size+6]))return [];
 const cache=new Map<string,number>(),heightAt=(x:number,z:number)=>{
  const key=x+':'+z;let h=cache.get(key);if(h===undefined){h=world.source.heightAt(x,z);cache.set(key,h);}return h;
 };
 const biome=world.biomeWeights(minX+12,minZ+12);
 const fertility=Math.max(.1,1-biome.costa*.8-biome.cumbres*.9-biome.sierras*.45);
 const isGreen=grassHabitatSampler(world.source),result:GrassPlacement[]=[];
 for(let iz=0;iz<16;iz++)for(let ix=0;ix<16;ix++){
  if(ix===0)yield;
  const gx=px*16+ix,gz=pz*16+iz;
  // A stable quarter of the same clumps supplies the distant silhouette.
  // Sparse patches skip all height/habitat work for the remaining candidates.
  const distant=gx%2===0&&gz%2===0;
  if(!detail&&!distant)continue;
  const x=(gx+.04+.92*hash01(gx,gz,300))*GRASS_PATCH.spacing;
  const z=(gz+.04+.92*hash01(gx,gz,301))*GRASS_PATCH.spacing;
  const dryDensity=Math.pow(1-(world.desertAt?.(x,z)??0),2);
  if(dryDensity===0)continue;
  const localX=x-(world.town?.x??Infinity),localZ=z-(world.town?.z??Infinity);
  const village=world.town?brisaliaPlatformWeight(localX,localZ):0;
  const regionalGrass=world.vegetationAt?.(x,z).grass??1;
  const pasture=noise(x,z,11);
  const density=grassPatchDensity(x,z)*(1-village)+(.52+.44*pasture)*village;
  if(hash01(gx,gz,302)>density*fertility*dryDensity*(regionalGrass*(1-village)+village))continue;
  const width=.85+hash01(gx,gz,305)*.45+village*(.18+.23*pasture);
  const radius=width*.85+.15;
  let verge=1;
  if((world.vegetationClearanceAt?.(x,z)??Infinity)<radius+.4)continue;
  // The old geography mask clears a whole circle around town. Only this
  // settlement uses its exact layout; other geographic road masks still apply.
  if(village>0){
   const xM=localX/BRISALIA_SCALE,zM=localZ/BRISALIA_SCALE;
   const edge=brisaliaRoadEdge(localX,localZ);
   verge=smooth((edge-radius)/3);
   if(inBrisaliaFootprint(localX,localZ,radius+2.6)||edge<radius+.45||hash01(gx,gz,308)>.54+.46*verge||
    BRISALIA_BENCHES.some(b=>Math.abs(xM-b.x)<3.2&&Math.abs(zM-b.z)<1.6)||
    Math.abs(xM-BRISALIA_CARPENTRY.x)<3.1&&Math.abs(zM-BRISALIA_CARPENTRY.z)<2.3)continue;
  }
  const surface=nearTerrainSurfaceAt(x,z,heightAt,world.source.meshSpacing),slope=Math.hypot(surface.slopeX,surface.slopeZ);
  if(slope>.65||surface.height<=world.source.seaLevel+1.1)continue;
  if(!isGreen(x,z)||!isGreen(x-radius,z)||!isGreen(x+radius,z)||!isGreen(x,z-radius)||!isGreen(x,z+radius))continue;
  const water=world.waterAt(x,z),mask=world.masks(x,z);
  if(water&&surface.height<=water.level+.55||village===0&&(mask.road>.4||mask.existingRoadClearance<2))continue;
  if(vegetationTouchesWater(world,x,z,radius+.4))continue;
  const flowers=.022+village*(.035+.25*smooth((noise(x,z,9)-.42)/.32)+.09*(1-verge));
  const choice=hash01(gx,gz,304);
  const tallChance=.13*fertility*verge*density;
  const variant=hash01(gx,gz,303)>1-flowers?'flower':choice<.54?'short':choice>1-tallChance?'tall':'medium';
  const [lo,hi]=GRASS_HEIGHT[variant];
  const height=TRAVERSAL.playerHeight*(lo+(hi-lo)*hash01(gx,gz,306));
  const matrix=Float32Array.from(Matrix.Compose(new Vector3(width,height,width),
   Quaternion.RotationAxis(Vector3.Up(),hash01(gx,gz,307)*Math.PI*2),new Vector3(x,surface.height,z)).m);
  matrix[1]=surface.slopeX*matrix[0]+surface.slopeZ*matrix[2];
  matrix[9]=surface.slopeX*matrix[8]+surface.slopeZ*matrix[10];
  // Shear the vertical axis only. Near blades and atlas cards keep the same root and lean.
  const lean=(hash01(gx,gz,309)-.5)*.30*height;
  matrix[4]=matrix[0]*lean;matrix[6]=matrix[2]*lean;
  // Sink a tiny margin at triangle creases, keeping the whole card footprint grounded.
  let gap=0;
  for(const [dx,dz] of [[.45,0],[-.45,0],[0,.45],[0,-.45]])
   gap=Math.max(gap,surface.height+surface.slopeX*dx+surface.slopeZ*dz-nearTerrainHeightAt(x+dx,z+dz,heightAt,world.source.meshSpacing));
  matrix[13]-=gap+.018;
  result.push({x,z,variant,distant,matrix});
 }
 return result;
}
export function generateGrassPatch(px:number,pz:number,world:ActiveWorldGeography):GrassPlacement[]{
 const iterator=generateGrassPatchSteps(px,pz,world);let step=iterator.next();while(!step.done)step=iterator.next();return step.value;
}
