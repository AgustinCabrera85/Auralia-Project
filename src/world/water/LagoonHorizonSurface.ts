import { Mesh, VertexData, type Scene, type ShaderMaterial, type TransformNode } from '@babylonjs/core';
import type { ActiveWorldGeography, HorizonLagoon } from '../geography/ActiveGeography';
import { chunkKey, MAINLAND } from '../terrainData';
import { INLAND_SURFACE_OFFSET, WATER_DEPTH_SCALE } from './InlandWaterSurface';

/** One low-resolution sheet from bank to bank, ready before the individual
 * water sectors. Each sector hands its footprint to the detailed sheet when
 * that mesh is published, and takes it back immediately when it is evicted. */
export class LagoonHorizonSurface {
  readonly mesh:Mesh;
  private readonly groups:{key:string;start:number;end:number;visible:boolean}[]=[];
  private readonly indices:Uint16Array;

  constructor(scene:Scene,parent:TransformNode,material:ShaderMaterial,
      geography:ActiveWorldGeography,lagoon:HorizonLagoon){
    const {bounds,level}=lagoon,size=MAINLAND.chunkSize,divisions=6,step=size/divisions;
    const west=Math.floor(bounds[0]/size),north=Math.floor(bounds[1]/size);
    const east=Math.ceil(bounds[2]/size),south=Math.ceil(bounds[3]/size);
    const columns=(east-west)*divisions+1,rows=(south-north)*divisions+1;
    const positions:number[]=[],colors:number[]=[],uvs:number[]=[],normals:number[]=[];
    const depths=new Float32Array(columns*rows),indices:number[]=[];
    for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
      const x=west*size+col*step,z=north*size+row*step;
      const inside=x>=bounds[0]&&x<=bounds[2]&&z>=bounds[1]&&z<=bounds[3];
      const field=inside?geography.waterFieldAt!(x,z):null;
      // The 12 m far-water grid is aligned to the canonical 3 m terrain vertices.
      // Keep signed depth through the shore so the pool shader fades at
      // the actual waterline. Tributaries above the lake own their water.
      const depth=field?.kind==='lagoon'&&Math.abs(field.level-level)<.001?
        level-geography.source.heightAt(x,z):-1;
      depths[row*columns+col]=depth;
      positions.push(x,level+INLAND_SURFACE_OFFSET,z);
      normals.push(0,1,0);uvs.push(x/16,z/16);
      colors.push(1-Math.min(1,Math.max(0,depth)/.8),0,.02,depth/WATER_DEPTH_SCALE);
    }
    for(let cz=north;cz<south;cz++)for(let cx=west;cx<east;cx++){
      const start=indices.length;
      for(let j=0;j<divisions;j++)for(let i=0;i<divisions;i++){
        const a=((cz-north)*divisions+j)*columns+(cx-west)*divisions+i,b=a+1,d=a+columns,c=d+1;
        if(Math.max(depths[a],depths[b],depths[d])>0)indices.push(a,b,d);
        if(Math.max(depths[b],depths[c],depths[d])>0)indices.push(b,c,d);
      }
      if(indices.length>start)this.groups.push({key:chunkKey(cx,cz),start,end:indices.length,visible:true});
    }
    const mesh=this.mesh=new Mesh('laguna-tres-vertientes-horizonte',scene);
    const data=new VertexData();
    this.indices=new Uint16Array(indices);
    data.positions=positions;data.indices=this.indices;data.normals=normals;
    data.uvs=uvs;data.uvs2=new Float32Array(depths.length*2);data.colors=colors;
    data.applyToMesh(mesh);
    mesh.parent=parent;mesh.material=material;mesh.isPickable=false;
    mesh.metadata={inlandWater:true};mesh.freezeWorldMatrix();
  }

  update(near:ReadonlyMap<string,Mesh|null>,far:ReadonlyMap<string,Mesh|null>):void{
    let changed=false,count=0;
    for(const group of this.groups){
      const visible=!near.has(group.key)&&!far.has(group.key);
      if(group.visible!==visible)changed=true;
      group.visible=visible;
      if(visible)count+=group.end-group.start;
    }
    if(!changed)return;
    this.mesh.setEnabled(count>0);
    if(!count)return;
    const indices=new Uint16Array(count);
    let offset=0;
    for(const group of this.groups)if(group.visible){
      indices.set(this.indices.subarray(group.start,group.end),offset);
      offset+=group.end-group.start;
    }
    this.mesh.setIndices(indices);
  }
}
