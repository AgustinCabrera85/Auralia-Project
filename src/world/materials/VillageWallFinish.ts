import {MaterialPluginBase,Mesh,PBRMaterial,Vector3} from '@babylonjs/core';
import type {StaticVerticalIndex} from '../StaticVerticalIndex';

/** Clearance to the actual covering roof and base height, in prefab metres.
 * The imported wall is already batched. Its UVs and collision geometry stay intact. */
export function bakeWallShelter(wall:Mesh,roofs:readonly StaticVerticalIndex[],base:number,scale:number):void{
  const vertices=wall.getVerticesData('position')!;
  const distances=new Float32Array(vertices.length/3*2);
  const point=new Vector3(),world=new Vector3(),matrix=wall.getWorldMatrix();
  const heights=new Map<string,number>();
  for(let i=0;i<vertices.length;i+=3){
    Vector3.FromArrayToRef(vertices,i,point);Vector3.TransformCoordinatesToRef(point,matrix,world);
    const key=Math.round(world.x*8)+','+Math.round(world.z*8)+','+Math.floor((world.y-base)/scale);
    let top=heights.get(key);
    if(top===undefined){
      top=Infinity;
      for(const roof of roofs){
        const hit=roof.hit(world.x,world.z,world.y-.18*scale,24*scale,true);
        if(hit)top=Math.min(top,hit.height);
      }
      heights.set(key,top);
    }
    distances[2*i/3]=Math.min(24,Math.max(0,(top-world.y)/scale));
    distances[2*i/3+1]=(world.y-base)/scale;
  }
  wall.setVerticesData('wallShelter',distances,false,2);
}

export class VillageWallFinish extends MaterialPluginBase{
  constructor(material:PBRMaterial,private readonly stone:boolean){
    super(material,'BrisaliaWallFinish',198,{BRISALIA_WALL_FINISH:true,BRISALIA_STONE_FOOT:stone},true,false);
    this._enable(true);
  }
  override getAttributes(attributes:string[]){attributes.push('wallShelter');}
  override getCustomCode(type:string):Record<string,string>|null{
    if(type==='vertex')return {
      CUSTOM_VERTEX_DEFINITIONS:'attribute vec2 wallShelter; varying vec2 vWallShelter;',
      CUSTOM_VERTEX_MAIN_BEGIN:'vWallShelter=wallShelter;'
    };
    if(type!=='fragment')return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS:'varying vec2 vWallShelter;',
      CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
        float verticalWall=1.-smoothstep(.3,.82,abs(normalW.y));
        float shelter=(1.-smoothstep(.04,1.25,vWallShelter.x))*verticalWall;
        surfaceAlbedo*=mix(vec3(1.),vec3(.54,.57,.60),shelter);
        float mineral=sin(vPositionW.x*.73+vPositionW.z*.57+1.4*sin(vPositionW.y*.61))*
          sin(vPositionW.y*1.67+.34*vPositionW.z+.52*vPositionW.x);
        surfaceAlbedo*=1.+vec3(.072,.059,.041)*mineral*verticalWall;
        ${this.stone?`
          // Mortar and the foot of the wall retain most moisture. Let the
          // existing stone values break the patina up along individual joints.
          float joint=1.-smoothstep(.065,.26,dot(surfaceAlbedo,vec3(.25,.6,.15)));
          float broken=.5+.5*sin(vPositionW.x*.76+vPositionW.z*.47+sin(vPositionW.y*1.6));
          float patina=(1.-smoothstep(.06,.93+.32*broken,vWallShelter.y))*verticalWall*joint;
          surfaceAlbedo=mix(surfaceAlbedo,surfaceAlbedo*vec3(.64,.82,.48),patina*(.40+.56*broken));
        `:''}
      `
    };
  }
}
