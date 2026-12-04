import { Color3, DirectionalLight, Effect, Engine, Scene, ShaderMaterial, Texture, Vector3 } from '@babylonjs/core';
import { BIOME_MATERIALS, BIOME_TEXTURE_GPU_BYTES, materialLayer } from './BiomeMaterialCatalog';
import { createBiomeTextureArrays } from './BiomeTextureArrays';
import { createTerrainMaterial as createLegacyMaterial } from './TerrainMaterialV2';
import type { TerrainMaterialConfig } from './TerrainMaterial';
import { LANDSCAPE_REGIONS } from '../landscapeRegions';
import { CASCADE_LAGOON } from '../lagoonData';
import { CRISOL_BANK_GLSL } from '../CrisolCaldera';
import { CRISOL_LEDGE_GLSL } from '../geography/MountainTerraces';
import { OCASO_DESERT_GLSL } from '../geography/OcasoDesert';
import { bindCharacterShadow, CHARACTER_SHADOW_GLSL, CHARACTER_SHADOW_UNIFORMS } from './CharacterShadowSampling';
import { MOUNTAIN_APPEARANCE_GLSL } from './MountainAppearance';
import { TerrainRoadPaint, ROAD_GLSL, ROAD_UNIFORMS, ROAD_SAMPLERS } from './TerrainRoadPaint';
import { bindGroundLight, GROUND_LIGHT_FRAGMENT, GROUND_LIGHT_UNIFORMS, GROUND_LIGHT_VERTEX } from './OutdoorGroundLight';
import { bindRiverBasins, RIVER_DISTANCE_GLSL, RIVER_TERRAIN_VERTEX, RIVER_TERRAIN_FRAGMENT } from '../water/DistantRiver';
import {activeGeography} from '../geography/ActiveGeography';
import {bindVillageCanopyFloor} from './VillageCanopyFloor';
import {getAuraliaTreeColors} from '../AuraliaFoliageWind';

const SHADER='auraliaBiomeTerrain';
const regionsGLSL=Object.entries(LANDSCAPE_REGIONS).map(([name,r])=>
  `float ${name}=regionMask(p,vec4(${[r.x,r.z,r.rx,r.rz].map(n=>n.toFixed(1)).join(',')}));`).join('\n');

Effect.ShadersStore[`${SHADER}VertexShader`]=`
precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec4 color;
attribute vec3 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vWeights;
varying vec3 vExtras;
#ifdef VILLAGE_CANOPY
uniform sampler2D villageCanopies;
uniform vec4 villageCanopyBounds;
varying float vVillageCover;
#endif
${RIVER_DISTANCE_GLSL}
${RIVER_TERRAIN_VERTEX}
${GROUND_LIGHT_VERTEX}
void main(){
  vec3 p=riverTerrainPosition(position,world);
  vWorldPos=(world*vec4(p,1.0)).xyz;
  #ifdef VILLAGE_CANOPY
  vec2 coverUV=(vWorldPos.xz-villageCanopyBounds.xy)/villageCanopyBounds.zw;
  vVillageCover=0.;
  if(all(greaterThan(coverUV,vec2(0.)))&&all(lessThan(coverUV,vec2(1.))))vVillageCover=texture2D(villageCanopies,coverUV).r;
  #endif
  vNormal=normalize(mat3(world)*normal);
  vLanternLight=lanternLightAt(vWorldPos,vNormal);
  vWeights=color;vExtras=uv;
  gl_Position=worldViewProjection*vec4(p,1.0);
}`;

Effect.ShadersStore[`${SHADER}FragmentShader`]=`
precision highp float;
precision highp sampler2DArray;
#ifdef VILLAGE_CANOPY
uniform float villageAutumn;
varying float vVillageCover;
#endif
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec4 vWeights;
varying vec3 vExtras;
uniform sampler2DArray biomeAlbedos;
uniform sampler2DArray biomeNormals;
uniform sampler2D bedCaustics;
uniform vec3 surfaceParams[${BIOME_MATERIALS.length}];
uniform vec3 surfaceMeans[${BIOME_MATERIALS.length}];
uniform vec3 cameraPosition;
uniform vec3 sunDirection;
uniform vec3 sunColor;
uniform vec3 fogColor;
uniform float fogDensity;
uniform float macroStrength;
uniform float waterTime;
uniform float legacyGeography;
${GROUND_LIGHT_FRAGMENT}
${RIVER_DISTANCE_GLSL}
${RIVER_TERRAIN_FRAGMENT}
${ROAD_GLSL}
${CHARACTER_SHADOW_GLSL}
${OCASO_DESERT_GLSL}
${CRISOL_BANK_GLSL}
${CRISOL_LEDGE_GLSL}
vec3 geometricNormal,dpdx,dpdy;
float bumpFade,stoneTextureDetail;
struct Surface {vec3 color;vec3 normal;float roughness;};
vec2 rotateUV(vec2 p,float a){float c=cos(a),s=sin(a);return vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
    mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
float regionMask(vec2 p,vec4 region){
  return 1.0-smoothstep(.48,1.08,length((p-region.xy)/region.zw));
}
vec3 tangentNormal(vec3 sampleN,vec2 du,vec2 dv){
  vec3 p2=cross(dpdy,geometricNormal),p1=cross(geometricNormal,dpdx);
  vec3 T=p2*du.x+p1*dv.x,B=p2*du.y+p1*dv.y;
  float scale=inversesqrt(max(max(dot(T,T),dot(B,B)),.00000001));
  // OpenGL tangent normal follows the rotated projection, including steep faces.
  return normalize((T*sampleN.x+B*sampleN.y)*scale+geometricNormal*sampleN.z);
}
Surface layer(float index,vec2 plane,vec2 du,vec2 dv){
  vec3 params=surfaceParams[int(index)];
  float rotation=.17+index*.31;
  vec2 uv=rotateUV(plane*params.x,rotation);
  du=rotateUV(du*params.x,rotation);dv=rotateUV(dv*params.x,rotation);
  vec3 color=textureGrad(biomeAlbedos,vec3(uv,index),du,dv).rgb;
  // Blend two differently oriented scales over broad irregular patches. No
  // repeating crack grid, extra texture atlas, or per-sector texture copies.
  vec2 uv2=rotateUV(uv*.37,1.13)+vec2(17.4,9.2);
  vec3 broadColor=textureGrad(biomeAlbedos,vec3(uv2,index),
    rotateUV(du*.37,1.13),rotateUV(dv*.37,1.13)).rgb;
  float patchMix=noise(plane*.018+index*7.0);
  if(index==${materialLayer('pradera_templada')}.0){
    color=mix(color,broadColor,.065+.13*patchMix);
    color=meadowPigment(color,patchMix);
  }else color=mix(color,broadColor,.22+patchMix*.24);
  vec3 n=vec3(0,0,1);
  if(bumpFade>.001)n=textureGrad(biomeNormals,vec3(uv,index),du,dv).rgb*2.0-1.0;
  n.xy*=params.y*bumpFade;n=normalize(n);
  return Surface(color,tangentNormal(n,du,dv),params.z);
}
Surface mixSurface(Surface a,Surface b,float weight){
  return Surface(mix(a.color,b.color,weight),mix(a.normal,b.normal,weight),mix(a.roughness,b.roughness,weight));
}
${MOUNTAIN_APPEARANCE_GLSL}
Surface floorLayer(float index){return layer(index,vWorldPos.xz,dpdx.xz,dpdy.xz);}
Surface cliffProjection(float index,vec2 plane,vec2 du,vec2 dv){
  if(legacyGeography>.5)return layer(index,plane,du,dv);
  return stoneLayer(index,plane,du,dv);
}
Surface cliffLayer(float index){
  vec3 axes=pow(abs(geometricNormal),vec3(4.0));axes/=max(dot(axes,vec3(1.0)),.00001);
  // Drop negligible projections before texture fetches. On a steep face this
  // usually removes the floor projection; gradients were computed beforehand.
  axes*=step(vec3(.01),axes);axes/=max(dot(axes,vec3(1.0)),.00001);
  Surface x=Surface(vec3(0.0),vec3(0.0),0.0),y=x,z=x;
  if(axes.x>0.0)x=cliffProjection(index,vWorldPos.zy,dpdx.zy,dpdy.zy);
  if(axes.y>0.0)y=cliffProjection(index,vWorldPos.xz,dpdx.xz,dpdy.xz);
  if(axes.z>0.0)z=cliffProjection(index,vWorldPos.xy,dpdx.xy,dpdy.xy);
  return Surface(x.color*axes.x+y.color*axes.y+z.color*axes.z,
    x.normal*axes.x+y.normal*axes.y+z.normal*axes.z,x.roughness*axes.x+y.roughness*axes.y+z.roughness*axes.z);
}
void paint(inout Surface ground,float index,float amount){
  if(amount>.001)ground=mixSurface(ground,floorLayer(index),amount);
}
void main(){
  geometricNormal=normalize(vNormal);
  if(!gl_FrontFacing)geometricNormal=-geometricNormal;
  dpdx=dFdx(vWorldPos);dpdy=dFdy(vWorldPos);
  // On escarpments a vertex at the crest can have a meadow normal even
  // though the fragment is on the wall. Use its real plane for projection.
  vec3 face=cross(dpdx,dpdy);
  face*=inversesqrt(max(dot(face,face),1.e-16));
  if(dot(face,geometricNormal)<0.)face=-face;
  geometricNormal=normalize(mix(geometricNormal,face,1.-smoothstep(.28,.65,abs(face.y))));
  float distanceToCamera=length(vWorldPos-cameraPosition);
  bumpFade=1.0-smoothstep(70.0,240.0,distanceToCamera);
  // Keep filtered grain on distant slopes; stochastic cells break the motif
  // without flattening the material to a single colour at landscape distance.
  stoneTextureDetail=mix(1.0,.55,smoothstep(65.0,800.0,distanceToCamera));
  vec2 p=vWorldPos.xz;
  ${regionsGLSL}
  if(legacyGeography<.5){
    forest=wetland=lake=steppe=sierra=alpine=volcanic=cursed=jungle=0.0;
    desert=ocasoDesertMask(p);
  }
  wetland=max(wetland,lake);
  float summitBank=(1.-legacyGeography)*crisolBank(vWorldPos);
  volcanic=max(volcanic,summitBank);
  vec4 weights=max(vWeights,vec4(0.0));vec2 extra=max(vExtras.xy,vec2(0.0));
  float total=max(dot(weights,vec4(1.0))+extra.x+extra.y,.00001);
  weights/=total;extra/=total;
  if(legacyGeography<.5)shadeCrisolLedge(vWorldPos,vExtras.z,geometricNormal,weights);
  // Resolve material from the actual interpolated surface as well as vertex
  // paint. Vertical faces cannot carry stretched meadow/sand/snow projections.
  float cliff=1.0-smoothstep(.40,.78,geometricNormal.y);
  float toRock=(weights.x+weights.y+weights.w+extra.x)*cliff;
  weights.xyw*=1.0-cliff;extra.x*=1.0-cliff;weights.z+=toRock;
  Surface ground=floorLayer(${materialLayer('pradera_templada')}.0);
  if(weights.x>.12&&distanceToCamera<105.){
    // Bare mineral pockets interrupt the sward on worn and exposed ground.
    // Both the pigment and relief follow the photographed gravel in the array.
    float exposure=.54*noise(p*.16)+.31*noise(p*.048+11.)+.15*noise(p*.59);
    exposure+=(1.-geometricNormal.y)*.55;
    float pocket=smoothstep(.48,.72,exposure)*weights.x*(1.-smoothstep(65.,105.,distanceToCamera));
    if(pocket>.02){
      Surface gravel=floorLayer(${materialLayer('sierra_grava_pasto')}.0);
      float grains=smoothstep(.17,.53,dot(gravel.color,vec3(.28,.55,.17)));
      ground=mixSurface(ground,gravel,pocket*(.28+.62*grains));
    }
  }
  float canopyShade=1.;
  #ifdef VILLAGE_CANOPY
  canopyShade-=vVillageCover*.46;
  float litter=villageAutumn*vVillageCover*weights.x;
  if(litter>.015){
    vec3 leaves=texture(biomeAlbedos,vec3(rotateUV(p*.23,.7),${materialLayer('bosque_templado_suelo')}.0)).rgb;
    ground.color=mix(ground.color,leaves,litter*(.33+.54*smoothstep(.18,.54,leaves.r)));
  }
  #endif
  paint(ground,${materialLayer('valle_cultivo_tierra_fertil')}.0,weights.y/max(weights.x+weights.y,.00001));
  paint(ground,${materialLayer('bosque_templado_suelo')}.0,forest*.92);
  paint(ground,${materialLayer('pantano_humedo')}.0,wetland*.85);
  paint(ground,${materialLayer('orilla_rio_fangosa')}.0,wetland*weights.y*.7);
  paint(ground,${materialLayer('estepa_seca')}.0,steppe*.9);
  paint(ground,${materialLayer('sierra_grava_pasto')}.0,sierra*.88);
  paint(ground,${materialLayer('alpino_roca_nieve')}.0,alpine*.92);
  paint(ground,${materialLayer('desierto_arena')}.0,desert);
  paint(ground,${materialLayer('volcanico_basalto')}.0,volcanic);
  paint(ground,${materialLayer('tierra_maldita')}.0,cursed);
  paint(ground,${materialLayer('selva_humeda')}.0,jungle);
  // Rock uses all three world projections; high cliffs do not stretch floor UVs.
  Surface rock=ground;
  if(weights.z>.001){
    rock=cliffLayer(${materialLayer('volcanico_basalto')}.0);
    if(legacyGeography>.5){
      float stoneValue=dot(rock.color,vec3(.299,.587,.114));
      rock.color=mix(rock.color,vec3(stoneValue)*vec3(1.10,1.12,1.10),.78)*1.22;
    }else weatherMountain(rock,desert,volcanic,cursed);
    if(desert>.001)rock=mixSurface(rock,cliffLayer(${materialLayer('badlands_arcilla_roja')}.0),desert);
    if(volcanic>.001)rock=mixSurface(rock,cliffLayer(${materialLayer('volcanico_basalto')}.0),volcanic);
    if(cursed>.001)rock=mixSurface(rock,cliffLayer(${materialLayer('tierra_maldita')}.0),cursed*.75);
  }
  Surface sand=ground;
  if(weights.w>.001){
    sand=floorLayer(${materialLayer('costa_playa')}.0);
    paint(sand,${materialLayer('orilla_rio_fangosa')}.0,wetland);
    paint(sand,${materialLayer('desierto_arena')}.0,desert);
  }
  float groundWeight=weights.x+weights.y;
  vec3 albedo=ground.color*groundWeight+rock.color*weights.z+sand.color*weights.w;
  vec3 normal=ground.normal*groundWeight+rock.normal*weights.z+sand.normal*weights.w;
  float roughness=ground.roughness*groundWeight+rock.roughness*weights.z+sand.roughness*weights.w;
  if(extra.x>.001){Surface snow=floorLayer(${materialLayer('snow')}.0);
    albedo+=snow.color*extra.x;normal+=snow.normal*extra.x;roughness+=snow.roughness*extra.x;}
  vec3 emission=vec3(0.0);
  if(extra.y>.001){Surface lava=floorLayer(${materialLayer('lava')}.0);
    albedo+=lava.color*extra.y;normal+=lava.normal*extra.y;roughness+=lava.roughness*extra.y;
    emission=toLinearSpace(lava.color)*extra.y*(.25+1.1*clamp((lava.color.r-lava.color.g)*2.2,0.0,1.0));}
  float snowLine=vWorldPos.y+(noise(p*.013)-.5)*32.0;
  float snowCover=smoothstep(195.0,310.0,snowLine)*max(alpine,sierra*.45)*
    smoothstep(.48,.86,geometricNormal.y)*(1.0-volcanic)*(1.0-extra.y);
  if(snowCover>.001){Surface snow=floorLayer(${materialLayer('snow')}.0);
    albedo=mix(albedo,snow.color,snowCover);normal=mix(normal,snow.normal,snowCover);roughness=mix(roughness,.97,snowCover);}
  vec4 road=terrainRoad(p);
  if(road.a>.001){
    vec2 uv=p/7.27;
    vec3 cobbles=texture2D(roadAlbedo,uv).rgb*road.rgb;
    vec3 detail=texture2D(roadNormal,uv).rgb*2.0-1.0;detail.xy*=.55*bumpFade;
    albedo=mix(albedo,cobbles,road.a);
    normal=mix(normal,tangentNormal(normalize(detail),dpdx.xz/7.27,dpdy.xz/7.27),road.a);
    roughness=mix(roughness,.92,road.a);
  }
  vec3 N=normalize(normal);
  prepareGround(albedo,roughness,smoothstep(.1,.78,geometricNormal.y)*(1.-extra.y),mix(.32,.18,weights.z+road.a*(1.-weights.z)));
  vec3 lit=nightGround(albedo,N,canopyShade*characterAmbientVisibility(vWorldPos,geometricNormal));
  if(sunColor.r>0.0){
    float sunVisibility=characterSunVisibility(vWorldPos);
    vec3 H=normalize(normalize(cameraPosition-vWorldPos)+sunDirection);
    float shine=pow(max(dot(N,H),0.0),mix(100.0,6.0,roughness))*(1.0-roughness)*.20;
    lit+=sunColor*(albedo*max(dot(N,sunDirection),0.0)+shine)*sunVisibility;
  }
  float broad=noise(p*.009)*.65+noise(p*.027)*.35;
  lit*=1.0+macroStrength*(broad-.5)*2.0;
  lit+=emission;
  // Light absorption and soft moving caustics on the actual submerged bed.
  // Bound to this basin, with no second terrain mesh or render target.
  float basinRadius=length((p-vec2(${CASCADE_LAGOON.x}.0,${CASCADE_LAGOON.z}.0))/
    vec2(${CASCADE_LAGOON.radiusX}.0,${CASCADE_LAGOON.radiusZ}.0));
  float waterDepth=max(0.0,${CASCADE_LAGOON.level}.0-vWorldPos.y);
  float wetBed=(1.0-smoothstep(.98,1.03,basinRadius))*smoothstep(.1,1.5,waterDepth)*legacyGeography;
  if(wetBed>.001){
    vec2 q=p*.065+vec2(sin(p.y*.12+waterTime*.25),cos(p.x*.15-waterTime*.22))*.06;
    float caustic=smoothstep(.3,.9,texture2D(bedCaustics,q+vec2(waterTime*.008,-waterTime*.006)).r);
    vec3 underwater=lit*vec3(.48,.78,.76)+vec3(.025,.08,.09);
    underwater+=vec3(.16,.30,.27)*caustic*exp(-waterDepth*.055)*max(N.y,0.0)*clamp(length(sunColor),0.0,1.0);
    lit=mix(lit,underwater,wetBed);
  }
  lit=crisolBankLight(lit,summitBank,vWorldPos);
  lit=distantRiverColor(lit,vWorldPos,geometricNormal,cameraPosition,fogColor,waterTime);
  gl_FragColor=vec4(groundOutput(lit,fogColor,distanceToCamera,fogDensity),1.0);
}`;

export function createTerrainMaterial(scene:Scene,config:TerrainMaterialConfig,useLegacyGeography=true,distantRivers=false):
  {material:ShaderMaterial;dispose:()=>void}{
  // WebGL1 and non-browser tests retain the established 8-sampler material.
  const legacy=typeof location!=='undefined'&&new URLSearchParams(location.search).get('terrainMaterials')==='legacy';
  const engine=scene.getEngine();
  if(!(engine instanceof Engine)||engine.webGLVersion<2||typeof createImageBitmap==='undefined'||legacy)
    return createLegacyMaterial(scene,config,distantRivers);
  const textures=createBiomeTextureArrays(scene);
  const town=useLegacyGeography?undefined:activeGeography()?.town;
  const material=new ShaderMaterial('auralia-biome-terrain',scene,{vertex:SHADER,fragment:SHADER},{
    attributes:['position','normal','color','uv',...(distantRivers?['riverDepth']:[])],
    defines:[...(town?['#define VILLAGE_CANOPY']:[]),...(distantRivers?['#define DISTANT_RIVERS']:[]),...(engine.useExactSrgbConversions?['#define USE_EXACT_SRGB_CONVERSIONS 1']:[])],
    uniforms:['world','worldViewProjection','surfaceParams','surfaceMeans','cameraPosition','sunDirection','sunColor','fogColor','fogDensity','macroStrength','waterTime','legacyGeography','riverBasins','villageAutumn','villageCanopyBounds',...CHARACTER_SHADOW_UNIFORMS,...ROAD_UNIFORMS,...GROUND_LIGHT_UNIFORMS],
    samplers:['biomeAlbedos','biomeNormals','bedCaustics','characterShadowMap',...ROAD_SAMPLERS,...(town?['villageCanopies']:[])]});
  if(town)bindVillageCanopyFloor(scene,material,town);
  const roads=new TerrainRoadPaint(scene,material);
  if(distantRivers)bindRiverBasins(material);
  material.backFaceCulling=false;
  material.setTexture('biomeAlbedos',textures.albedo);material.setTexture('biomeNormals',textures.normal);
  // Babylon shares the existing water mask's internal GPU texture by URL.
  const caustics=new Texture('/assets/water/caustics-refractive-1k.png',scene);
  caustics.wrapU=caustics.wrapV=Texture.WRAP_ADDRESSMODE;material.setTexture('bedCaustics',caustics);
  material.setArray3('surfaceParams',BIOME_MATERIALS.flatMap(m=>[m.scale,m.normalStrength,m.roughness]));
  material.setArray3('surfaceMeans',Array.from(textures.meanColors));
  material.setFloat('macroStrength',config.macroStrength);
  material.setFloat('legacyGeography',useLegacyGeography?1:0);
  material.metadata={biomeMaterials:{status:'loading',layers:BIOME_MATERIALS.length,
    samplers:town?8:7,gpuBytes:BIOME_TEXTURE_GPU_BYTES,canopyMaskBytes:town?384*224:0,sharedWaterMask:true,sourceSize:1024,runtimeSize:512}};
  void textures.ready.then(()=>{
    material.setArray3('surfaceMeans',Array.from(textures.meanColors));
    material.metadata.biomeMaterials.status='ready';
  }).catch(error=>{
    if(error?.name==='AbortError')return;
    material.metadata.biomeMaterials.status='failed';
    console.error('[Auralia] No se pudieron cargar los materiales de biomas',error);
  });
  const light=scene.lights.find(l=>l instanceof DirectionalLight) as DirectionalLight|undefined;
  const direction=new Vector3(.5,1,-.4),color=new Color3(.88,.82,.72);
  const observer=scene.onBeforeRenderObservable.add(()=>{
    if(town)material.setFloat('villageAutumn',getAuraliaTreeColors(scene).autumnAmount);
    bindCharacterShadow(material,scene);
    bindGroundLight(material,scene);
    if(light){direction.copyFrom(light.direction).scaleInPlace(-1).normalize();color.copyFrom(light.diffuse).scaleInPlace(light.intensity*.65);}
    material.setVector3('sunDirection',direction);material.setColor3('sunColor',color);
    material.setFloat('waterTime',performance.now()*.001);
    if(scene.activeCamera)material.setVector3('cameraPosition',scene.activeCamera.globalPosition);
    material.setColor3('fogColor',scene.fogColor);
    material.setFloat('fogDensity',scene.fogMode===Scene.FOGMODE_EXP2?scene.fogDensity:0);
  });
  return {material,dispose:()=>{scene.onBeforeRenderObservable.remove(observer);roads.dispose();textures.dispose();caustics.dispose();material.dispose();}};
}
