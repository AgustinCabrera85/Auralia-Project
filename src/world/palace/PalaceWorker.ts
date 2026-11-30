import {buildPalaceModel,type Part} from './PalaceModel';
import {palaceFurnishing} from './PalaceFurnishing';
import {geometry,type Geometry} from './PalaceGeometry';
import {expandGeometry,expandX,expandZ} from './PalaceExpansion';
import {palaceFountainGeometry,palaceReservoirGeometry,palaceOverflowGeometry} from './PalaceFountainGeometry';
function pack(g:Geometry){
  return {positions:new Float32Array(g.positions),normals:new Float32Array(g.normals),
    uvs:new Float32Array(g.uvs),indices:new Uint32Array(g.indices)};
}
export function compilePalace(){
  const {parts,doors,anchors}=buildPalaceModel(),{lamps}=palaceFurnishing(parts,doors);
  const batches=new Map<string,Part>();
  const plants=parts.flatMap(p=>p.plant?[{...p.plant,x:expandX(p.plant.x),z:expandZ(p.plant.z)}]:[]);
  for(const part of parts){if(part.plant)continue;const g=part.expanded?part.data:expandGeometry(part.data,part.rigid,part.material==='banner');
    for(let i=0;i<g.indices.length;i+=3){
      const ids=g.indices.slice(i,i+3),cx=ids.reduce((s,n)=>s+g.positions[n*3],0)/3,cy=ids.reduce((s,n)=>s+g.positions[n*3+1],0)/3,cz=ids.reduce((s,n)=>s+g.positions[n*3+2],0)/3;
      const material=['SL-PA','portico-balcony-slab'].includes(part.id)&&g.normals[ids[0]*3+1]<-.9?'plaster':part.material;
      const cell=part.detail?20:40,key=`${material}:${part.detail}:${part.solid}:${Math.floor(cx/cell)}:${Math.floor(cz/cell)}:${cy<4.5?0:1}`;
      let batch=batches.get(key);if(!batch){batch={id:key,material,solid:part.solid,detail:part.detail,data:geometry()};batches.set(key,batch);}
      const b=batch.data,base=b.positions.length/3;
      for(const n of ids){b.positions.push(...g.positions.slice(n*3,n*3+3));b.normals.push(...g.normals.slice(n*3,n*3+3));b.uvs.push(...g.uvs.slice(n*2,n*2+2));}
      b.indices.push(base,base+1,base+2);
    }
  }
  const fountain={parts:palaceFountainGeometry().map(p=>({...p,data:pack(p.data)})),
    reservoir:pack(palaceReservoirGeometry()),lower:pack(palaceOverflowGeometry()),upper:pack(palaceOverflowGeometry(true))};
  return {batches:[...batches.values()].map(p=>({...p,data:pack(p.data)})),fountain,
    plants,doors:doors.map(({opening:o,thickness})=>{
      const [x,y,z]=o.center_xyz,acrossX=o.span_axis==='X',span=acrossX?expandX:expandZ,depth=acrossX?expandZ:expandX;
      const c=acrossX?x:z,wall=acrossX?z:x,left=span(c-o.width/2),right=span(c+o.width/2),mid=(left+right)/2;
      return {thickness:depth(wall+thickness/2)-depth(wall-thickness/2),
        opening:{...o,center_xyz:[acrossX?mid:expandX(x),y,acrossX?expandZ(z):mid],width:right-left}};
    }),
    anchors:anchors.map(a=>({...a,bounds:[expandX(a.bounds[0]),expandX(a.bounds[1]),expandZ(a.bounds[2]),expandZ(a.bounds[3])],point:[expandX(a.point[0]),a.point[1],expandZ(a.point[2])]})),lamps:lamps.map(p=>[expandX(p[0]),p[1],expandZ(p[2])] as [number,number,number])};
}
// Runs only when the palace is requested; no scene work or document access here.
const scope=globalThis as unknown as {postMessage:(v:unknown,transfer:Transferable[])=>void;onmessage:()=>void};
scope.onmessage=()=>{try{
  const result=compilePalace(),f=result.fountain;
  const geometry=[...result.batches.map(p=>p.data),...f.parts.map(p=>p.data),f.reservoir,f.lower,f.upper];
  scope.postMessage({result},geometry.flatMap(g=>Object.values(g).map(v=>v.buffer)));
}
  catch(error){scope.postMessage({error:String(error)},[]);}};
