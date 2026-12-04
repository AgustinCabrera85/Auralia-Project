import {Constants,RawTexture,Scene,ShaderMaterial,Texture,Vector4} from '@babylonjs/core';
import {BRISALIA_CHERRY_PREFIX,brisaliaCherryCrown} from '../BrisaliaCherryTrees';
import {BRISALIA_SCALE} from '../brisaliaLayout';
import {getWorldDocument,type PlacedAsset} from '../editor/WorldEditState';

/** A single-channel plan of the village canopy, sampled once per ground vertex.
 * It describes overhead cover for skylight and leaf litter. Cast sunlight still
 * comes from the moving shadow map. */
const maps=new WeakMap<Scene,(placements:readonly PlacedAsset[])=>void>();
export function refreshVillageCanopyFloor(scene:Scene,placements:readonly PlacedAsset[]):void{
  maps.get(scene)?.(placements);
}
export function bindVillageCanopyFloor(scene:Scene,material:ShaderMaterial,town:{x:number;z:number}):void{
  const width=384,height=224,step=3;
  const west=town.x-150*BRISALIA_SCALE,north=town.z-155*BRISALIA_SCALE;
  const pixels=new Uint8Array(width*height);
  const texture=RawTexture.CreateRTexture(pixels,width,height,scene,false,false,Texture.BILINEAR_SAMPLINGMODE,Constants.TEXTURETYPE_UNSIGNED_BYTE);
  texture.name='Brisalia: cobertura de copas';texture.gammaSpace=false;
  texture.wrapU=texture.wrapV=Texture.CLAMP_ADDRESSMODE;
  material.setTexture('villageCanopies',texture);
  material.setVector4('villageCanopyBounds',new Vector4(west,north,width*step,height*step));
  const refresh=(placements:readonly PlacedAsset[])=>{
    pixels.fill(0);
    for(const p of placements){
      if(!p.id.startsWith(BRISALIA_CHERRY_PREFIX))continue;
      const radius=brisaliaCherryCrown(p)*.92/step,cx=(p.x-west)/step,cz=(p.z-north)/step;
      if(!(radius>0))continue;
      const left=Math.max(0,Math.floor(cx-radius)),right=Math.min(width-1,Math.ceil(cx+radius));
      const bottom=Math.max(0,Math.floor(cz-radius)),top=Math.min(height-1,Math.ceil(cz+radius));
      for(let z=bottom;z<=top;z++)for(let x=left;x<=right;x++){
        const dx=(x+.5-cx)/radius,dz=(z+.5-cz)/radius;
        const shape=1-dx*dx-dz*dz+.09*Math.sin(5*dx+p.yaw)*Math.cos(6*dz-p.yaw);
        const v=Math.max(0,Math.min(1,shape));
        pixels[z*width+x]=Math.max(pixels[z*width+x],Math.round(255*v*v*(3-2*v)));
      }
    }
    texture.update(pixels);
  };
  maps.set(scene,refresh);refresh(getWorldDocument().assets);
  material.onDisposeObservable.addOnce(()=>{if(maps.get(scene)===refresh)maps.delete(scene);texture.dispose();});
}
