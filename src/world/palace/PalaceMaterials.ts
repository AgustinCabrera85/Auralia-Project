import {Color3,DynamicTexture,PBRMaterial,RawTexture,Scene,Texture} from '@babylonjs/core';
import {setMaterialLightBudget} from '../SceneLightBudget';
import type {PalaceSurface} from './PalaceSurfaceMaps';
import type {PreparedSurface} from './PalaceSurfaceWorker';
import {PalaceWeathering} from './PalaceWeathering';
import {ExposedRainMaterial} from '../materials/ExposedRainMaterial';
const SHARED='/assets/buildings/brisalia-rev3-final/shared_textures/';
async function surfaceDetail(file:string){
  const image=new Image();image.src=SHARED+file;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1024;
  const context=canvas.getContext('2d',{willReadFrequently:true})!;context.drawImage(image,0,0,1024,1024);
  return context.getImageData(0,0,1024,1024).data;
}
export async function palaceMaterials(scene:Scene,floorHeight=0,signal?:AbortSignal){
  const [stoneDetail,clayDetail]=await Promise.all([surfaceDetail('0040a7db35e55792.jpg'),surfaceDetail('18c7fb962f5ea055.webp')]);
  signal?.throwIfAborted();
  const surfaces=await new Promise<Record<PalaceSurface,PreparedSurface>>((resolve,reject)=>{
    const worker=new Worker(new URL('./PalaceSurfaceWorker.ts',import.meta.url),{type:'module'});
    const abort=()=>{worker.terminate();reject(signal?.reason);};
    const finish=()=>{signal?.removeEventListener('abort',abort);worker.terminate();};
    signal?.addEventListener('abort',abort,{once:true});
    worker.onmessage=({data})=>{finish();data.error?reject(new Error(data.error)):resolve(data.surfaces);};
    worker.onerror=e=>{finish();reject(new Error(e.message));};
    worker.postMessage({stone:stoneDetail,clay:clayDetail},[stoneDetail.buffer,clayDetail.buffer]);
  });
  // A single copy serves every material using the same surface. Cross a real
  // frame boundary between uploads and mip generation while the player moves.
  const textures=new Map<PalaceSurface,{albedo:RawTexture;normal:RawTexture;orm:RawTexture}>();
  const uploaded:RawTexture[]=[];
  const upload=async(surface:PalaceSurface,name:string,bytes:Uint8Array,gamma:boolean)=>{
    await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    signal?.throwIfAborted();
    const {size}=surfaces[surface];
    const texture=RawTexture.CreateRGBATexture(bytes,size,size,scene,true,false,Texture.TRILINEAR_SAMPLINGMODE);
    uploaded.push(texture);
    texture.name='palace:'+surface+':'+name;texture.gammaSpace=gamma;
    texture.wrapU=texture.wrapV=Texture.WRAP_ADDRESSMODE;texture.anisotropicFilteringLevel=8;
    return texture;
  };
  try{
    for(const surface of Object.keys(surfaces) as PalaceSurface[]){
      const maps=surfaces[surface];
      const albedo=await upload(surface,'albedo',maps.albedo,true);
      const normal=await upload(surface,'normal-height',maps.normalHeight,false);
      const orm=await upload(surface,'occlusion-roughness-metallic',maps.orm,false);
      textures.set(surface,{albedo,normal,orm});
    }
  }catch(error){for(const texture of uploaded)texture.dispose();throw error;}
  const result=new Map<string,PBRMaterial>();
  const make=(name:string,color:string,surface?:PalaceSurface)=>{
    const m=new PBRMaterial('palace:'+name,scene);
    // These materials are unattached until the palette is complete.
    m.blockDirtyMechanism=true;
    m.albedoColor=Color3.FromHexString(color);m.metallic=0;m.roughness=.82;m.environmentIntensity=.46;
    if(surface){
      const maps=surfaces[surface],set=textures.get(surface)!;
      m.albedoTexture=set.albedo;m.bumpTexture=set.normal;m.metallicTexture=set.orm;
      m.useRoughnessFromMetallicTextureAlpha=false;m.useRoughnessFromMetallicTextureGreen=true;m.useMetallnessFromMetallicTextureBlue=true;m.useAmbientOcclusionFromMetallicTextureRed=true;m.roughness=1;
      const dressed=['limestone','cutstone','flagstone','masonry'].includes(surface);
      // RGB perturbs the lighting normal; alpha drives a second, view-dependent
      // height lookup. Keep it shallow so stone edges do not swim at grazing angles.
      m.useParallax=dressed;m.useParallaxOcclusion=dressed;m.parallaxScaleBias=surface==='masonry'?.018:surface==='flagstone'?.012:surface==='limestone'?.009:.006;
      m.bumpTexture.level=dressed?.8:1;
      m.metadata={surface,normalMap:'height derivatives',bumpMap:'normal texture alpha',heightRelief:dressed?'parallax occlusion':'normal only',maps:['albedo','normal','height','roughness','occlusion'],resolution:maps.size};
    }
    setMaterialLightBudget(m,5);result.set(name,m);return m;
  };
  make('floorOak','#ffffff','floorboards');make('plaster','#ffffff');make('stone','#d9c9aa','limestone');make('oak','#ffffff');make('roof','#ffffff','clay');make('paving','#ffffff','flagstone');make('masonry','#ffffff','masonry');make('stairStone','#d5c4a5','cutstone');
  make('roofTile','#ffffff','clay');
  make('trim','#cdbb9c','cutstone');make('column','#d2c2a5','cutstone');
  const photographic=(name:string,color:string,normal:string,orm:string,sx:number,sy:number,bump:number)=>{
    const m=result.get(name)!;
    for(const [property,file,gamma] of [['albedoTexture',color,true],['bumpTexture',normal,false],['metallicTexture',orm,false]] as const){
      const t=new Texture(SHARED+file,scene);t.gammaSpace=gamma;t.uScale=sx;t.vScale=sy;t.wrapU=t.wrapV=Texture.WRAP_ADDRESSMODE;t.anisotropicFilteringLevel=8;m[property]=t;
    }
    m.bumpTexture!.level=bump;m.useRoughnessFromMetallicTextureAlpha=false;m.useRoughnessFromMetallicTextureGreen=true;m.useMetallnessFromMetallicTextureBlue=true;m.roughness=1;
    m.metadata={maps:['albedo','normal','roughness'],source:SHARED,color,normal,orm};
  };
  photographic('plaster','a9220690d19deace.webp','e91ab1e504b229b7.webp','3e57033da8fca235.webp',.55,.55,.45);
  photographic('oak','eb32264c64539bb8.webp','b783872ed6817d52.webp','d2df8faea144fb55.webp',.33,.5,.25);
  for(const [name,metres] of [['stone',2.4],['paving',3.8],['masonry',3]] as const)for(const t of result.get(name)!.getActiveTextures()){
    if(t instanceof Texture){t.uScale=t.vScale=1/metres;}
  }
  // Reuse the authored oak grain and its matching normal map. Both maps use
  // the same longitudinal UVs; a solid beam never inherits world-axis mapping.
  const oak=result.get('oak')!;
  oak.albedoColor.set(.93,.78,.59);oak.useParallax=false;
  oak.metadata={...oak.metadata,grainAxis:'local V / timber length'};
  make('garden','#ffffff','earth');
  for(const name of ['roof','roofTile','garden'])new ExposedRainMaterial(result.get(name)!);
  for(const name of ['stone','trim','column','plaster','oak','paving','garden','masonry','stairStone'])new PalaceWeathering(result.get(name)!,floorHeight,name==='garden');
  const flowers=make('flowers','#ffffff');flowers.roughness=.92;flowers.backFaceCulling=false;flowers.environmentIntensity=.25;
  for(const [name,color,metal,roughness] of [
    ['iron','#343936',.72,.63],['brass','#c89c4c',.67,.45],['gold','#d3a544',.76,.38]
  ] as const){
    const material=make(name,color);material.metallic=metal;material.roughness=roughness;
  }
  make('velvet','#803d42','cloth');make('linen','#f4e4c1','cloth');make('rose','#e99ab0','cloth');make('sage','#4b692f');make('ceramic','#e8e6d6');make('pottery','#a77b51');make('hidden','#ffffff');
  const glass=make('glass','#b9dedc');glass.alpha=.26;glass.roughness=.18;glass.backFaceCulling=false;
  const wax=make('wax','#e8cb95');wax.roughness=.84;
  const glow=make('light','#ffe4a1');glow.emissiveColor.set(1,.63,.2);
  const banner=make('banner','#ffffff','cloth'),texture=new DynamicTexture('palace:lantern-banner',{width:256,height:512},scene,false),ctx=texture.getContext() as unknown as CanvasRenderingContext2D;
  const cloth=ctx.createLinearGradient(0,0,256,0);cloth.addColorStop(0,'#c99838');cloth.addColorStop(.2,'#f2cd68');cloth.addColorStop(.5,'#edc05a');cloth.addColorStop(.8,'#ffe093');cloth.addColorStop(1,'#c99838');
  ctx.fillStyle=cloth;ctx.fillRect(0,0,256,512);ctx.strokeStyle='#925021';ctx.lineWidth=4;ctx.strokeRect(13,13,230,486);
  ctx.strokeStyle='#873d2d';ctx.fillStyle='#873d2d';ctx.lineWidth=8;ctx.lineJoin='round';
  // The palace device is a lantern, with a clear cap, frame and warm flame.
  ctx.beginPath();ctx.moveTo(128,103);ctx.lineTo(91,154);ctx.lineTo(165,154);ctx.closePath();ctx.fill();
  ctx.fillRect(83,157,90,10);ctx.fillRect(93,272,70,10);
  ctx.beginPath();ctx.moveTo(92,172);ctx.lineTo(103,270);ctx.lineTo(153,270);ctx.lineTo(164,172);ctx.closePath();ctx.stroke();
  ctx.beginPath();ctx.moveTo(128,167);ctx.lineTo(128,276);ctx.moveTo(104,284);ctx.lineTo(152,284);ctx.moveTo(128,285);ctx.lineTo(128,308);ctx.stroke();
  ctx.beginPath();ctx.arc(128,93,10,0,Math.PI*2);ctx.stroke();
  ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(128,400);ctx.bezierCurveTo(67,361,45,322,55,281);ctx.moveTo(128,400);ctx.bezierCurveTo(189,361,211,322,201,281);ctx.stroke();
  for(const [x,y] of [[61,312],[80,347],[103,374],[195,312],[176,347],[153,374]])for(let i=0;i<5;i++){
    const a=i*Math.PI*2/5;ctx.fillStyle=i%2?'#f6bbc0':'#f5d4ce';ctx.beginPath();ctx.arc(x+Math.cos(a)*8,y+Math.sin(a)*8,7,0,Math.PI*2);ctx.fill();}
  texture.wrapU=texture.wrapV=Texture.CLAMP_ADDRESSMODE;texture.update();banner.albedoTexture=texture;banner.backFaceCulling=false;
  for(const material of result.values())material.blockDirtyMechanism=false;
  return result;
}



