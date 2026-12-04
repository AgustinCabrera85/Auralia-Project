import {MaterialPluginBase,Mesh,PBRMaterial,VertexData} from '@babylonjs/core';

export const GRASS_CARD_HALF_WIDTH=.82;

/** Each wide authored strip carries three fine leaves. The bake uses the same
 * silhouette and albedo as the near mesh, without adding triangles or samplers. */
class GrassBladeSurface extends MaterialPluginBase{
 constructor(material:PBRMaterial){
  super(material,'AuraliaGrassBladeSurface',196,{},true,false);
  this._enable(true);
 }
 override getAttributes(attributes:string[]){attributes.push('grassBlade');}
 override getCustomCode(type:string):Record<string,string>|null{
  if(type==='vertex')return {
   CUSTOM_VERTEX_DEFINITIONS:'attribute vec2 grassBlade; varying vec2 vGrassBlade;',
   CUSTOM_VERTEX_MAIN_BEGIN:'vGrassBlade=grassBlade;'
  };
  if(type!=='fragment')return null;
  return {
   CUSTOM_FRAGMENT_DEFINITIONS:'varying vec2 vGrassBlade;',
   CUSTOM_FRAGMENT_MAIN_BEGIN:`
    if(vGrassBlade.y>=0.){
      float t=vGrassBlade.y;
      float axis=vGrassBlade.x-.036*t*(1.-t);
      float centre=.25*(1.-t)-abs(axis);
      float outerHeight=axis<0.?.78:.64;
      float outer=.23*(1.-t/outerHeight)-abs(abs(axis)-(.36-.10*t));
      if(max(centre,outer)<0.)discard;
    }`,
   CUSTOM_FRAGMENT_BEFORE_LIGHTS:`
    if(vGrassBlade.y>=0.){
      float rib=1.-smoothstep(.012,.095,abs(vGrassBlade.x));
      surfaceAlbedo*=mix(vec3(.82,.90,.78),vec3(1.26,1.17,.99),rib);
    }`
  };
 }
}

// Each authored blade is a two-triangle strip capped by a third tip triangle.
// Narrow it about its own midrib, preserving the duplicate vertices at UV seams.
// Stems, petals and other source topology pass through intact.
function shapeBlades(source:VertexData){
 const vertices=source.positions!,indices=source.indices!,shaped=Float32Array.from(vertices);
 const blade=new Uint8Array(vertices.length/3);
 const coordinates=new Float32Array(blade.length*2);
 for(let v=0;v<blade.length;v++)coordinates[2*v+1]=-1;
 for(let i=0;i+8<indices.length;i+=3){
  const ids=[...new Set(Array.from(indices.slice(i,i+9)))];
  if(ids.length!==7)continue;
  const base=ids.filter(v=>Math.abs(vertices[v*3+1])<.0001);
  // Babylon can reverse the GLB winding when baking its handedness transform.
  if(base.length!==2||!base.every(v=>indices.slice(i,i+3).includes(v)))continue;
  const top=ids.reduce((a,b)=>vertices[a*3+1]>vertices[b*3+1]?a:b);
  const rootX=(vertices[base[0]*3]+vertices[base[1]*3])*.5;
  const rootZ=(vertices[base[0]*3+2]+vertices[base[1]*3+2])*.5;
  const dx=vertices[top*3]-rootX,dz=vertices[top*3+2]-rootZ;
  const widthX=vertices[base[1]*3]-vertices[base[0]*3];
  const widthZ=vertices[base[1]*3+2]-vertices[base[0]*3+2];
  const widthSquared=Math.max(.000001,widthX*widthX+widthZ*widthZ);
  const length=Math.max(.001,Math.hypot(dx,dz));
  for(const v of ids){
   const p=v*3,y=vertices[p+1],row=ids.filter(k=>Math.abs(vertices[k*3+1]-y)<.0001);
   const x=row.reduce((sum,k)=>sum+vertices[k*3],0)/row.length;
   const z=row.reduce((sum,k)=>sum+vertices[k*3+2],0)/row.length;
   coordinates[v*2]=((vertices[p]-x)*widthX+(vertices[p+2]-z)*widthZ)/widthSquared;
   coordinates[v*2+1]=y/vertices[top*3+1];
   shaped[p]=x+.92*(vertices[p]-x)+.16*dx/length;
   shaped[p+2]=z+.92*(vertices[p+2]-z)+.16*dz/length;
   blade[v]=1;
  }
  i+=6;
 }
 return {shaped,blade,coordinates};
}

/** Shared by the offline sprite bake and runtime near LOD; original GLB stays unchanged. */
export function makeGrassClump(mesh:Mesh):void{
 const source=VertexData.ExtractFromMesh(mesh),data=new VertexData();
 const positions:number[]=[],normals:number[]=[],colors:number[]=[],indices:number[]=[],uvs:number[]=[];
 const layout=[[0,0,.17,1],[-.52,.30,1.23,.64],[.41,.23,2.69,.83],[-.19,-.46,3.86,.74],[.53,-.29,5.22,.52]];
 const petals=[[1,.91,.73],[.84,.49,.73],[1,.69,.28],[.78,.61,.88],[1,.94,.86]];
 const {shaped,blade,coordinates}=shapeBlades(source);
 const leafCoordinates:number[]=[];
 const vertices=source.positions!;
 let sourceTop=0;
 for(let i=1;i<vertices.length;i+=3)sourceTop=Math.max(sourceTop,vertices[i]);
 for(const [copy,[dx,dz,angle,scale]] of layout.entries()){
  const offset=positions.length/3,c=Math.cos(angle),s=Math.sin(angle);
  for(let i=0;i<source.positions!.length;i+=3){
   const t=vertices[i+1]/sourceTop;
   // Fold the broad leaf bases inward. The midrib fans out as it rises,
   // with its last segment curling down. The original triangles and UVs survive.
   const spread=(blade[i/3]?(.82+.37*t+.92*t*t):.8)*scale;
   const x=shaped[i]*spread+.075*t*t*scale,z=shaped[i+2]*spread;
   positions.push(x*c-z*s+dx,vertices[i+1]*(1-.15*t*t)*scale,x*s+z*c+dz);
  }
  for(const index of source.indices!)indices.push(offset+index);
  for(const coordinate of coordinates)leafCoordinates.push(coordinate);
  if(source.uvs)for(const uv of source.uvs)uvs.push(uv);
  if(source.colors)for(let i=0;i<source.colors.length;i+=4){
   const r=source.colors[i],g=source.colors[i+1],b=source.colors[i+2];
   const t=vertices[i/4*3+1]/sourceTop;
   if(r>g*.92){
    // Keep the painted petals visible among the olive blades.
    colors.push(r*petals[copy][0],g*petals[copy][1],b*petals[copy][2],source.colors[i+3]);
   }else{
    colors.push(r*(.46+.51*t),g*(.29+.22*t),b*(.27+.09*t),source.colors[i+3]);
   }
  }
 }
 // Low broad leaves fill the base of short tufts and wildflowers. They share
 // the blade material, wind, contact and sprite bake with the original strip.
 if(source.colors&&/grass_(short|flower)/i.test(mesh.name)){
  const flower=mesh.name.includes('flower'),count=flower?7:5;
  const rootX=flower?.23:-.22,rootZ=flower?-.23:.27;
  for(let leaf=0;leaf<count;leaf++){
   const angle=2.4*leaf+(flower?.3:1.2),c=Math.cos(angle),s=Math.sin(angle);
   const length=.27+.055*(leaf%4),width=.058+.014*(leaf%3);
   const start=positions.length/3;
   const profile=[[0,.025,0],[.52,.19,-1],[.49,.26,0],[.58,.185,1],[1,.20,0]];
   for(const [t,h,side] of profile){
    positions.push(rootX+c*length*t-s*side*width,h*sourceTop,rootZ+s*length*t+c*side*width);
    const fold=side<0?.69:side>0?.88:1.10;
    colors.push((.085+.09*t)*fold,(.15+.14*t)*fold,(.032+.036*t)*fold,1);
    leafCoordinates.push(0,-1);
    if(source.uvs)uvs.push(.5+side*.5,t);
   }
   for(const v of [0,1,2,0,2,3,1,4,2,2,4,3])indices.push(start+v);
  }
 }
 // Normalize every variant, including flowers, so instance Y scale is its actual height.
 let bottom=Infinity,top=-Infinity;
 for(let i=1;i<positions.length;i+=3){bottom=Math.min(bottom,positions[i]);top=Math.max(top,positions[i]);}
 const height=top-bottom;
 if(!(height>0))throw new Error('Grass clump has no vertical extent');
 for(let i=1;i<positions.length;i+=3)positions[i]=(positions[i]-bottom)/height;
 // Keep the splayed geometry inside the existing orthographic atlas cell.
 const halfWidth=GRASS_CARD_HALF_WIDTH*.97;
 let radius=halfWidth;
 for(let i=0;i<positions.length;i+=3)radius=Math.max(radius,Math.hypot(positions[i],positions[i+2]));
 for(let i=0;i<positions.length;i+=3){positions[i]*=halfWidth/radius;positions[i+2]*=halfWidth/radius;}
 VertexData.ComputeNormals(positions,indices,normals);
 for(let i=0;i<normals.length;i+=3){
  const nx=normals[i]*.66,ny=.76+Math.abs(normals[i+1])*.24,nz=normals[i+2]*.66;
  const len=Math.hypot(nx,ny,nz);normals[i]=nx/len;normals[i+1]=ny/len;normals[i+2]=nz/len;
 }
 data.positions=positions;data.normals=normals;data.indices=indices;if(colors.length)data.colors=colors;
 if(uvs.length)data.uvs=uvs;
 data.applyToMesh(mesh);mesh.refreshBoundingInfo();
 mesh.setVerticesData('grassBlade',leafCoordinates,false,2);
 if(mesh.material instanceof PBRMaterial&&!mesh.material.pluginManager?.getPlugin('AuraliaGrassBladeSurface')){
  new GrassBladeSurface(mesh.material);
 }
}
