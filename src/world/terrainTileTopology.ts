import { TERRAIN_LOD_CONFIG, type TerrainLod } from './terrainLod';

type TileTopology={size:number;offsets:ReadonlyArray<readonly [number,number]>;indices:number[]};
const topologies=new Map<string,TileTopology>();
/** The 3 m World Studio source keeps far and middle mountains on one 18 m grid. */
export function terrainInteriorSubdivisions(lod:TerrainLod,unit:number):number{
  if(lod==='near')return TERRAIN_LOD_CONFIG.nearSize/unit;
  if(lod==='far'&&unit<=3)return TERRAIN_LOD_CONFIG.detailedSourceFarSubdivisions;
  return TERRAIN_LOD_CONFIG[`${lod}Subdivisions`];
}

/** Coarse interiors meet on the same canonical perimeter at every LOD.
 * Refining only boundary cells avoids T-junctions without overlapping skirts
 * or rebuilding a tile when its neighbour finishes streaming.
 */
export function terrainTileTopology(lod:TerrainLod,unit=TERRAIN_LOD_CONFIG.nearSize/TERRAIN_LOD_CONFIG.nearSubdivisions,interiorStep?:number):TileTopology{
  const key=`${lod}:${unit}:${interiorStep??0}`,cached=topologies.get(key);
  if(cached)return cached;
  const config=TERRAIN_LOD_CONFIG;
  const size=config[`${lod}Size`],subdiv=interiorStep&&lod!=='near'?size/interiorStep:terrainInteriorSubdivisions(lod,unit);
  const ratio=size/subdiv/unit,stride=subdiv+1;
  const offsets:Array<readonly [number,number]>=[],indices:number[]=[];
  const vertices=new Map<string,number>();
  const vertex=(x:number,z:number):number=>{
    const key=`${x}:${z}`,found=vertices.get(key);
    if(found!==undefined)return found;
    const index=offsets.length;
    offsets.push([x*unit,z*unit]);vertices.set(key,index);
    return index;
  };
  // Preserve the playable grid and its collision triangulation exactly.
  for(let z=0;z<=subdiv;z++)for(let x=0;x<=subdiv;x++)vertex(x*ratio,z*ratio);
  for(let z=0;z<subdiv;z++)for(let x=0;x<subdiv;x++){
    const a=z*stride+x,b=a+1,c=a+stride,d=c+1;
    const top=z===0,right=x===subdiv-1,bottom=z===subdiv-1,left=x===0;
    if(ratio===1||!(top||right||bottom||left)){
      indices.push(a,b,c,b,d,c);
      continue;
    }
    const polygon=[a];
    if(top)for(let i=1;i<ratio;i++)polygon.push(vertex(x*ratio+i,z*ratio));
    polygon.push(b);
    if(right)for(let i=1;i<ratio;i++)polygon.push(vertex((x+1)*ratio,z*ratio+i));
    polygon.push(d);
    if(bottom)for(let i=ratio-1;i>0;i--)polygon.push(vertex(x*ratio+i,(z+1)*ratio));
    polygon.push(c);
    if(left)for(let i=ratio-1;i>0;i--)polygon.push(vertex(x*ratio,z*ratio+i));
    // Anchor opposite the refined edges so collinear perimeter vertices
    // produce real surface triangles, never degenerate or vertical faces.
    const anchor=!(top||left)?a:!(top||right)?b:!(bottom||right)?d:c;
    const start=polygon.indexOf(anchor),count=polygon.length;
    for(let i=1;i<count-1;i++)
      indices.push(anchor,polygon[(start+i)%count],polygon[(start+i+1)%count]);
  }
  const topology={size,offsets,indices};
  topologies.set(key,topology);
  return topology;
}

/** Keep only feature-crossed coarse cells at the playable resolution. Fine edge
 * vertices are shared with adjacent coarse cells and all tile perimeters. */
export function featureTerrainTopology(lod:TerrainLod,refine:(x:number,z:number,size:number)=>boolean,
  unit=TERRAIN_LOD_CONFIG.nearSize/TERRAIN_LOD_CONFIG.nearSubdivisions,interiorStep?:number):TileTopology{
  if(lod==='near')return terrainTileTopology(lod,unit);
  const config=TERRAIN_LOD_CONFIG,size=config[`${lod}Size`],count=interiorStep?size/interiorStep:terrainInteriorSubdivisions(lod,unit);
  const step=size/count,ratio=step/unit;
  const fine=Array.from({length:count*count},(_,i)=>refine(i%count*step,Math.floor(i/count)*step,step));
  if(!fine.some(Boolean))return terrainTileTopology(lod,unit,interiorStep);
  const offsets:Array<readonly [number,number]>=[],indices:number[]=[],vertices=new Map<string,number>();
  const vertex=(x:number,z:number)=>{const key=`${x}:${z}`,found=vertices.get(key);if(found!==undefined)return found;
    const i=offsets.length;offsets.push([x,z]);vertices.set(key,i);return i;};
  const isFine=(x:number,z:number)=>x<0||z<0||x>=count||z>=count||fine[z*count+x];
  for(let z=0;z<count;z++)for(let x=0;x<count;x++){
    const x0=x*step,z0=z*step;
    if(fine[z*count+x]){
      for(let iz=0;iz<ratio;iz++)for(let ix=0;ix<ratio;ix++){
        const xx=x0+ix*unit,zz=z0+iz*unit;
        const a=vertex(xx,zz),b=vertex(xx+unit,zz),c=vertex(xx,zz+unit),d=vertex(xx+unit,zz+unit);
        indices.push(a,b,c,b,d,c);
      }continue;
    }
    const top=isFine(x,z-1),right=isFine(x+1,z),bottom=isFine(x,z+1),left=isFine(x-1,z);
    const a=vertex(x0,z0),b=vertex(x0+step,z0),c=vertex(x0,z0+step),d=vertex(x0+step,z0+step);
    if(!(top||right||bottom||left)){indices.push(a,b,c,b,d,c);continue;}
    const outline=[a];
    if(top)for(let i=1;i<ratio;i++)outline.push(vertex(x0+i*unit,z0));outline.push(b);
    if(right)for(let i=1;i<ratio;i++)outline.push(vertex(x0+step,z0+i*unit));outline.push(d);
    if(bottom)for(let i=ratio-1;i>0;i--)outline.push(vertex(x0+i*unit,z0+step));outline.push(c);
    if(left)for(let i=ratio-1;i>0;i--)outline.push(vertex(x0,z0+i*unit));
    const center=vertex(x0+step/2,z0+step/2);
    for(let i=0;i<outline.length;i++)indices.push(center,outline[i],outline[(i+1)%outline.length]);
  }
  return {size,offsets,indices};
}

/** Split a triangle where it crosses a contour. Each strip follows the ledge
 * across the grid diagonal. Shared edges reuse the same intersection vertex. */
export function* contourTerrainTopology(base:TileTopology,contour:(x:number,z:number)=>number):Generator<void,TileTopology,void>{
  const offsets=base.offsets.slice(),indices:number[]=[];
  const levels:number[]=[];
  for(let i=0;i<offsets.length;i++){
    if(i%128===0)yield;
    levels.push(contour(...offsets[i]));
  }
  const edgeCuts=new Map<number,Map<number,number>>();
  function intersection(i:number,j:number,level:number):number{
    if(level===levels[i])return i;
    if(level===levels[j])return j;
    const key=Math.min(i,j)*levels.length+Math.max(i,j);
    let cuts=edgeCuts.get(key);
    if(!cuts){cuts=new Map();edgeCuts.set(key,cuts);}
    const previous=cuts.get(level);
    if(previous!==undefined)return previous;
    const a=offsets[i],b=offsets[j],t=(level-levels[i])/(levels[j]-levels[i]);
    const index=offsets.length;
    offsets.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);
    cuts.set(level,index);
    return index;
  }
  function triangle(a:number,b:number,c:number,reversed:boolean){
    if(a===b||b===c||a===c)return;
    if(reversed)indices.push(a,c,b);else indices.push(a,b,c);
  }
  for(let i=0;i<base.indices.length;i+=3){
    if(i%384===0)yield;
    let low=base.indices[i],mid=base.indices[i+1],high=base.indices[i+2],reversed=true;
    if(levels[low]>levels[mid]){[low,mid]=[mid,low];reversed=!reversed;}
    if(levels[mid]>levels[high]){[mid,high]=[high,mid];reversed=!reversed;}
    if(levels[low]>levels[mid]){[low,mid]=[mid,low];reversed=!reversed;}
    const first=Math.floor(levels[low])+1;
    if(first>=levels[high]){indices.push(base.indices[i],base.indices[i+1],base.indices[i+2]);continue;}
    let left=low,right=low,middlePending=true;
    // Walk both sides of the triangle from its lowest point to its highest.
    for(let cut=first;;cut++){
      const last=cut>=levels[high],upper=last?levels[high]:cut;
      const nextLeft=last?high:intersection(low,high,upper);
      const nextRight=last?high:upper<levels[mid]?intersection(low,mid,upper):intersection(mid,high,upper);
      triangle(left,nextLeft,nextRight,reversed);
      if(middlePending&&levels[mid]<=upper){
        triangle(left,nextRight,mid,reversed);
        triangle(left,mid,right,reversed);
        middlePending=false;
      }else triangle(left,nextRight,right,reversed);
      if(last)break;
      left=nextLeft;right=nextRight;
    }
  }
  return {size:base.size,offsets,indices};
}
