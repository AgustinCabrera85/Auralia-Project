import {buildPalaceModel,type Part} from './PalaceModel';
import {palaceFurnishing} from './PalaceFurnishing';
import {geometry,type Geometry} from './PalaceGeometry';
import {expandGeometry,expandX,expandZ} from './PalaceExpansion';
import {palaceFountainGeometry,palaceReservoirGeometry,palaceOverflowGeometry} from './PalaceFountainGeometry';
function pack(g:Geometry){
  return {positions:new Float32Array(g.positions),normals:new Float32Array(g.normals),
    uvs:new Float32Array(g.uvs),indices:new Uint32Array(g.indices)};
}
// Each group shares all PBR settings. Keep its authored tints on the vertices
// so a bed or roof sector can be submitted in one draw.
const tints=new Map<string,{material:string;rgba:number[]}>();
for(const [material,variants] of Object.entries({
  flowers:{leaf:0x45612a,flowerPink:0xe679a1,flowerCream:0xfff1d9,flowerBlue:0x9986cc,pollen:0xd9a836},
  roofTile:{roofTile:0xffffff,roofHoney:0xffdfb2,roofRusset:0xd9a48b}
})){
  for(const [name,rgb] of Object.entries(variants))
    tints.set(name,{material,rgba:[(rgb>>16)/255,((rgb>>8)&255)/255,(rgb&255)/255,1]});
}
export function compilePalace(){
  const {parts,doors,anchors}=buildPalaceModel(),{lamps,chandeliers}=palaceFurnishing(parts,doors);
  const expandLight=([x,y,z]:readonly number[])=>[expandX(x),y,expandZ(z)] as [number,number,number];
  const batches=new Map<string,Part & {colors?:number[]}>();
  const plants=parts.flatMap(p=>p.plant?[{...p.plant,x:expandX(p.plant.x),z:expandZ(p.plant.z)}]:[]);
  for(const part of parts){if(part.plant)continue;const g=part.expanded?part.data:expandGeometry(part.data,part.rigid,part.material==='banner');
    const tint=tints.get(part.material);
    const cell=part.detail?20:part.solid||tint?40:64;
    for(let i=0;i<g.indices.length;i+=3){
      const ids=g.indices.slice(i,i+3),cx=ids.reduce((s,n)=>s+g.positions[n*3],0)/3,cy=ids.reduce((s,n)=>s+g.positions[n*3+1],0)/3,cz=ids.reduce((s,n)=>s+g.positions[n*3+2],0)/3;
      const material=['SL-PA','portico-balcony-slab'].includes(part.id)&&g.normals[ids[0]*3+1]<-.9?'plaster':tint?.material??part.material;
      const level=(part.detail||part.solid)&&cy>=4.5?1:0;
      const key=`${material}:${part.detail}:${part.solid}:${Math.floor(cx/cell)}:${Math.floor(cz/cell)}:${level}`;
      let batch=batches.get(key);if(!batch){batch={id:key,material,solid:part.solid,detail:part.detail,data:geometry(),colors:tint?[]:undefined};batches.set(key,batch);}
      const b=batch.data,base=b.positions.length/3;
      for(const n of ids){b.positions.push(...g.positions.slice(n*3,n*3+3));b.normals.push(...g.normals.slice(n*3,n*3+3));b.uvs.push(...g.uvs.slice(n*2,n*2+2));}
      if(tint)batch.colors!.push(...tint.rgba,...tint.rgba,...tint.rgba);
      b.indices.push(base,base+1,base+2);
    }
  }
  const fountain={parts:palaceFountainGeometry().map(p=>({...p,data:pack(p.data)})),
    reservoir:pack(palaceReservoirGeometry()),lower:pack(palaceOverflowGeometry()),upper:pack(palaceOverflowGeometry(true))};
  return {batches:[...batches.values()].map(({colors,...p})=>({...p,data:{...pack(p.data),colors:colors?new Float32Array(colors):undefined}})),fountain,
    plants,doors:doors.map(({opening:o,thickness})=>{
      const [x,y,z]=o.center_xyz,acrossX=o.span_axis==='X',span=acrossX?expandX:expandZ,depth=acrossX?expandZ:expandX;
      const c=acrossX?x:z,wall=acrossX?z:x,left=span(c-o.width/2),right=span(c+o.width/2),mid=(left+right)/2;
      return {thickness:depth(wall+thickness/2)-depth(wall-thickness/2),
        opening:{...o,center_xyz:[acrossX?mid:expandX(x),y,acrossX?expandZ(z):mid],width:right-left}};
    }),
    anchors:anchors.map(a=>({...a,bounds:[expandX(a.bounds[0]),expandX(a.bounds[1]),expandZ(a.bounds[2]),expandZ(a.bounds[3])],point:[expandX(a.point[0]),a.point[1],expandZ(a.point[2])]})),lamps:lamps.map(expandLight),chandeliers:chandeliers.map(expandLight)};
}
