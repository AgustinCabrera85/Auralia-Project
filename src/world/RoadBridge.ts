import {Color3,Material,Mesh,PBRMaterial,Scene,Texture,TransformNode,Vector3,VertexData} from '@babylonjs/core';
import type {BridgeRoute} from './mountainRoutes';
import {bridgeAlignment} from './BridgeAlignment';

export function createBridgeMaterials(scene:Scene){
  const shared='/assets/buildings/brisalia-rev3-final/shared_textures/';
  const material=(name:string,color:string,normal:string,orm:string)=>{
    const m=new PBRMaterial(name,scene);m.metallic=0;m.roughness=1;
    m.albedoTexture=new Texture(shared+color,scene);m.bumpTexture=new Texture(shared+normal,scene);
    m.metallicTexture=new Texture(shared+orm,scene);m.bumpTexture.gammaSpace=m.metallicTexture.gammaSpace=false;
    m.useRoughnessFromMetallicTextureAlpha=false;m.useRoughnessFromMetallicTextureGreen=true;
    m.useMetallnessFromMetallicTextureBlue=true;m.useAmbientOcclusionFromMetallicTextureRed=true;
    m.bumpTexture.level=.72;m.environmentIntensity=.55;
    for(const tex of m.getActiveTextures())tex.anisotropicFilteringLevel=8;
    return m;
  };
  const oak=material('puente-roble-curtido','27f84daddef3a566.webp','b783872ed6817d52.webp','d2df8faea144fb55.webp');
  const stone=material('puente-caliza-del-valle','240ccf7f2bc642e2.webp','547d2fce0d6ac5b7.webp','b439b1b7ace29354.webp');
  stone.albedoColor=new Color3(.89,.87,.83);
  return {oak,stone};
}

export function buildRoadBridge(root:TransformNode,route:BridgeRoute,heightAt:(x:number,z:number)=>number,
  materials:ReturnType<typeof createBridgeMaterials>,iron:Material,arches=false):void{
  const {oak,stone}=materials,scene=root.getScene(),line=bridgeAlignment(route);
  const {length,stations,apron:start}=line,end=length-start,half=route.width/2;
  const v=(d:number,s:number,y:number)=>{
    const p=line.sample(d);return new Vector3(p.x-p.dz*s,y,p.z+p.dx*s);
  };
  const top=(d:number,s:number,h=0)=>{
    const p=line.sample(d);
    return new Vector3(p.x-p.dz*s,p.y+Math.abs(s)/half*(s<0?p.left:p.right)+h,p.z+p.dx*s);
  };
  type Batch={positions:number[];indices:number[];uvs:number[];colors:number[]};
  const batches=new Map<Material,Batch>();
  const face=(m:Material,points:Vector3[],out:Vector3,uv:number[][],shade=1)=>{
    let batch=batches.get(m);
    if(!batch){batch={positions:[],indices:[],uvs:[],colors:[]};batches.set(m,batch);}
    const start=batch.positions.length/3;
    for(let i=0;i<points.length;i++){
      const p=points[i];batch.positions.push(p.x,p.y,p.z);batch.uvs.push(...uv[i]);batch.colors.push(shade,shade,shade,1);
    }
    const reverse=Vector3.Dot(Vector3.Cross(points[1].subtract(points[0]),points[2].subtract(points[0])),out)>0;
    for(let i=1;i<points.length-1;i++)batch.indices.push(start,start+(reverse?i+1:i),start+(reverse?i:i+1));
  };
  let seed=73651;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  // A hewn board shares its wavy sawn edge with its neighbour. Three slices
  // across the span give each board a slight crown and a visible bevel.
  const cuts=[0];
  for(const limit of [start,end,length]){
    while(limit-cuts.at(-1)!>1.3)cuts.push(cuts.at(-1)!+.59+rand()*.38);
    cuts.push(limit);
  }
  const joints=cuts.map(d=>[-1,0,1].map(()=>d+([0,start,end,length].includes(d)?0:(rand()-.5)*.14)));
  for(let i=0;i<cuts.length-1;i++){
    const {dx,dz}=line.sample((cuts[i]+cuts[i+1])/2);
    const u=rand(),wv=rand(),shade=.81+rand()*.18,crown=.012+rand()*.022;
    const sides=[-half-.03-rand()*.09,(rand()-.5)*.32,half+.03+rand()*.09];
    const a=joints[i],b=joints[i+1];
    const profile=(j:number)=>[[a[j]+.012,-.24],[a[j]+.012,-.045],[a[j]+.046,0],[b[j]-.046,0],[b[j]-.012,-.04],[b[j]-.012,-.24]];
    const rings=sides.map((s,j)=>profile(j).map(([d,h])=>top(d,s,h+(j===1?crown:0))));
    for(let j=0;j<2;j++)for(let e=0;e<6;e++){
      const next=(e+1)%6,vertices=[rings[j][e],rings[j][next],rings[j+1][next],rings[j+1][e]];
      const outward=e===5?Vector3.Down():e===2?Vector3.Up():new Vector3((e<2?-1:1)*dx,e===1||e===3?1:0,(e<2?-1:1)*dz);
      face(oak,vertices,outward,[[j,e],[j,next],[j+1,next],[j+1,e]].map(([k,n])=>[
        u+(profile(k)[n][0]-cuts[i]+profile(k)[n][1])*.47,wv+sides[k]*.32]),shade);
    }
    for(const j of [0,2])face(oak,rings[j],new Vector3(-dz*(j-1),0,dx*(j-1)),profile(j).map(([d,h])=>[u+d*.4,wv+h*.4]),shade);
  }
  // Beam-local UVs put oak grain along the member, including tilted braces.
  const beam=(m:Material,a:Vector3,b:Vector3,width:number,depth:number)=>{
    const axis=b.subtract(a),len=axis.length();axis.normalize();
    const side=Vector3.Cross(axis,Math.abs(axis.y)>.99?Vector3.Right():Vector3.Up()).normalize();
    const up=Vector3.Cross(side,axis).normalize(),u=rand(),w=rand();
    const offsets=[[-1,-1],[-1,1],[1,1],[1,-1]].map(([s,h])=>side.scale(s*width/2).addInPlace(up.scale(h*depth/2)));
    const rings=[a,b].map(p=>offsets.map(o=>p.add(o)));
    for(let j=0;j<4;j++){
      const k=(j+1)%4,across=Vector3.Distance(offsets[j],offsets[k])*.42;
      face(m,[rings[0][j],rings[0][k],rings[1][k],rings[1][j]],offsets[j].add(offsets[k]),
        [[u,w],[u+across,w],[u+across,w+len*.32],[u,w+len*.32]]);
    }
    for(const i of [0,1])face(m,rings[i],axis.scale(i?1:-1),[[0,0],[0,.4],[.4,.4],[.4,0]]);
  };
  const pier=(d:number,s:number,bottom:number,height:number,w:number,l:number)=>{
    const topY=bottom+height;
    const ring=(y:number,width:number,long:number)=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>v(d+a*long/2,s+b*width/2,y));
    const low=ring(bottom,w,l),high=ring(topY,w*.91,l*.91),center=v(d,s,bottom);
    for(let i=0;i<4;i++){
      const j=(i+1)%4,run=Vector3.Distance(low[i],low[j])/3;
      const out=Vector3.Center(low[i],low[j]).subtract(center);
      face(stone,[low[i],low[j],high[j],high[i]],out,[[0,0],[run,0],[run,height/3],[0,height/3]]);
    }
    face(stone,high,Vector3.Up(),[[0,0],[l/3,0],[l/3,w/3],[0,w/3]]);
  };
  const foundation=(d:number,s:number,topY:number,width:number,depth:number)=>{
    let low=topY-1,high=-Infinity;
    for(const across of [-.5,0,.5])for(const along of [-.5,0,.5]){
      const p=v(d+along*depth,s+across*width,0),ground=heightAt(p.x,p.z);
      low=Math.min(low,ground-1.4);high=Math.max(high,ground);
    }
    pier(d,s,low,topY-low,width,depth);
    if(topY-high>4) pier(d,s,low,high+1-low,width*1.16,depth*1.18);
  };
  const railSide=half-.27;
  const masonryWall=(a:Vector3,b:Vector3,footA:Vector3,footB:Vector3,out:Vector3,u:number)=>{
    const endU=u+Vector3.Distance(a,b)/3;
    face(stone,[a,b,footB,footA],out,[[u,a.y/3],[endU,b.y/3],[endU,footB.y/3],[u,footA.y/3]]);
  };
  // Stone fill extends below the bank on each side and under the full width
  // of the sill. At a cliff the exposed end is the abutment carrying the deck.
  for(const [from,to] of [[0,start],[end,length]]){
    const n=Math.ceil((to-from)/.8);
    const strip=[...new Set([...Array.from({length:n+1},(_,i)=>from+(to-from)*i/n),
      ...stations.filter(s=>s>from+.01&&s<to-.01)])].sort((a,b)=>a-b);
    const rows=strip.map(d=>{
      const surface=[-half+.16,0,half-.16].map(s=>top(d,s,-.38));
      const floor=Math.min(...surface.flatMap(p=>[p.y-.55,heightAt(p.x,p.z)-1.2]));
      return {surface,foot:surface.map(p=>new Vector3(p.x,floor,p.z))};
    });
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1],b=rows[i],{dx,dz}=line.sample(strip[i]);
      for(const j of [0,1]){
        const corners=[a.surface[j],b.surface[j],b.surface[j+1],a.surface[j+1]];
        face(stone,corners,Vector3.Up(),corners.map(p=>[p.x/3,p.z/3]));
      }
      for(const j of [0,2]){
        const sign=j-1;
        masonryWall(a.surface[j],b.surface[j],a.foot[j],b.foot[j],new Vector3(-dz*sign,0,dx*sign),strip[i-1]/3);
      }
      face(stone,[a.foot[0],b.foot[0],b.foot[2],a.foot[2]],Vector3.Down(),[[0,0],[0,1],[1,1],[1,0]]);
    }
    for(const i of [0,rows.length-1]){
      const {dx,dz}=line.sample(strip[i]),sign=i===0?-1:1,{surface,foot}=rows[i];
      for(const j of [0,1])masonryWall(surface[j],surface[j+1],foot[j],foot[j+1],new Vector3(sign*dx,0,sign*dz),j*half/3);
    }
    // At the road end a short run of dressed edging settles into the soil.
    // Individual stones follow the grade, including the crossfall at the toe.
    const bank=from===0?to:from;
    const toe=from===0?from:to,inward=from===0?1:-1;
    const roadside=(d:number,s:number)=>{const p=top(d,s);p.y=heightAt(p.x,p.z)+.04;return p;};
    for(const sign of [-1,1]){
      const s=sign*railSide,p=top(bank,s),wing=toe+inward*Math.min(.85,start*.18),q=top(wing,s);
      foundation(bank,s,p.y+1.62,1.12,1.4);
      pier(bank,s,p.y+1.62,.22,1.22,1.5);
      foundation(wing,s,q.y+1.04,.88,1.02);
      pier(wing,s,q.y+1.04,.17,.95,1.10);
      beam(oak,top(bank,s,1.49),top(wing,s,.94),.28,.31);
      beam(oak,top(bank,s,.49),top(wing,s,.39),.20,.21);
      const edge=sign*(half-.15);
      for(let i=1;i<strip.length;i++)
        beam(oak,top(strip[i-1],edge,-.34),top(strip[i],edge,-.34),.44,.45);
      // Only the dry road has stone edging. It dies into the soil before
      // the landing, with the first oak board acting as the transverse sill.
      const curbLength=2.5,count=3;
      for(let j=0;j<count;j++){
        const t=j/count,d0=toe-inward*t*curbLength,d1=toe-inward*(j+1)/count*curbLength;
        const a=roadside(d0-inward*.012,edge),b=roadside(d1+inward*.012,edge);
        const reveal=.13*(1-t*t);
        a.y+=reveal-.13;b.y+=reveal-.13;
        beam(stone,a,b,.35,.26);
      }
    }
  }
  const spans=Math.ceil((end-start)/24);
  for(let i=0;i<=spans;i++){
    const d=start+(end-start)*i/spans;
    if(i>0&&i<spans){
      const p=top(d,0);
      foundation(d,0,p.y-.77,route.width-.35,3.6);
      pier(d,0,p.y-1.15,.48,route.width+.12,3.9);
      for(const sign of [-1,1])for(const s of [-half+.5,half-.5])
        beam(oak,top(d,s,-4.9),top(d+sign*4.3,s,-.48),.48,.59);
    }
    if(i===spans)break;
    const next=start+(end-start)*(i+1)/spans;
    // Seat each stringer beneath the boards even where the bank changes
    // grade or the trail bends between two piers.
    const bearings=[d,...stations.filter(at=>at>d+.01&&at<next-.01),next];
    for(const s of [-half+.42,0,half-.42])for(let j=1;j<bearings.length;j++)
      beam(oak,top(bearings[j-1],s,-.58),top(bearings[j],s,-.58),.63,.67);
    if(arches){
      const spring=top(d,0),far=top(next,0);
      if(Math.min(spring.y-heightAt(spring.x,spring.z),far.y-heightAt(far.x,far.z))>8){
        for(const side of [-half+.65,half-.65]){
          let previous=top(d,side,-7.8);
          for(let k=1;k<=10;k++){
            const t=k/10,p=top(d+(next-d)*t,side,-7.8+6.7*Math.sin(Math.PI*t));
            beam(stone,previous,p,1.05,1.25);previous=p;
          }
        }
      }
    }
  }
  const bays=Math.ceil((end-start)/6.9);
  for(const sign of [-1,1])for(let i=0;i<=bays;i++){
    const d=start+(end-start)*i/bays,s=sign*railSide,next=start+(end-start)*(i+1)/bays;
    if(i>0&&i<bays){
      beam(oak,top(d,s,-.68),top(d,s,1.68),.44,.42);
      beam(iron,top(d,s,1.20),top(d,s,1.31),.458,.438);
    }
    if(i===bays)continue;
    beam(oak,top(d,s,1.49),top(next,s,1.49),.28,.33);
    beam(oak,top(d,s,.49),top(next,s,.49),.20,.21);
    if(i%2===0)beam(oak,top(d,s,.48),top(next,s,1.42),.15,.17);
  }
  for(const [mat,b] of batches){
    const mesh=new Mesh(route.id+'-'+mat.name,scene),data=new VertexData(),normals:number[]=[];
    VertexData.ComputeNormals(b.positions,b.indices,normals);
    Object.assign(data,b,{normals});data.applyToMesh(mesh);
    mesh.parent=root;mesh.material=mat;
    mesh.receiveShadows=true;mesh.isPickable=false;
  }
}
