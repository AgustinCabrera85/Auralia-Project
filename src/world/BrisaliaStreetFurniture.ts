import {Color3, Matrix, Mesh, PBRMaterial, Quaternion, Scene, Texture, TransformNode, Vector3, VertexData} from '@babylonjs/core';
import {BRISALIA_BENCHES, BRISALIA_CARPENTRY, BRISALIA_FISHING_BANK, BRISALIA_LANDING, BRISALIA_SCALE as S} from './brisaliaLayout';

type Layer = 'wood' | 'stone' | 'color' | 'leaves';
type Batch = {positions:number[]; normals:number[]; uvs:number[]; colors:number[]; indices:number[]};

/** Static street furniture, built in metres and batched per street and surface. */
export function createBrisaliaStreetFurniture(scene: Scene, parent: TransformNode, origin: {x:number;z:number},
  ground: (x:number,z:number)=>number, hasRiverCrossing:boolean) {
  const meshes:Mesh[]=[];
  const materials = new Map<Layer,PBRMaterial>();
  const makeMaterial=(id:Layer, file?:string)=>{
    const m=new PBRMaterial('brisalia:'+id,scene);
    m.metallic=0; m.roughness=.92; m.backFaceCulling=id!=='color';
    if(file) m.albedoTexture=new Texture('/assets/buildings/brisalia-rev3-final/shared_textures/'+file,scene);
    materials.set(id,m);
  };
  makeMaterial('wood','27f84daddef3a566.webp'); makeMaterial('stone','1bbe0f45c058afe1.webp');
  makeMaterial('color'); makeMaterial('leaves');
  const cube=VertexData.CreateBox({size:1});
  const pot=VertexData.CreateCylinder({diameterTop:1,diameterBottom:.7,height:1,tessellation:12});
  const round=VertexData.CreateCylinder({diameter:1,height:1,tessellation:12});
  const leaf=VertexData.CreateSphere({diameter:1,segments:3});
  const batches=new Map<string,{data:Batch;layer:Layer}>();
  const p=new Vector3(),n=new Vector3(),rot=Matrix.Identity(),offset=Vector3.Zero();
  const colors=new Map<string,Color3>();
  let anchor=Vector3.Zero(),yaw=0,street='';
  const place=(x:number,z:number,turn:number,group:string)=>{
    const wx=origin.x+S*x,wz=origin.z+S*z;
    anchor=new Vector3(wx,ground(wx,wz),wz);yaw=turn*Math.PI/180;street=group;
  };
  function add(shape:VertexData,layer:Layer,tint:string,x:number,y:number,z:number,
    width:number,height:number,depth:number,rx=0,rz=0,ry=0) {
    const key=street+'/'+layer;
    let batch=batches.get(key);
    if(!batch){batch={layer,data:{positions:[],normals:[],uvs:[],colors:[],indices:[]}};batches.set(key,batch);}
    const data=batch.data,base=data.positions.length/3;
    const color=colors.get(tint)??Color3.FromHexString(tint).toLinearSpace();colors.set(tint,color);
    Quaternion.RotationAxis(Vector3.Up(),yaw).multiply(Quaternion.RotationYawPitchRoll(ry,rx,rz)).toRotationMatrix(rot);
    offset.set(x*Math.cos(yaw)+z*Math.sin(yaw),y,z*Math.cos(yaw)-x*Math.sin(yaw));
    const pos=shape.positions!,norm=shape.normals!,uv=shape.uvs!;
    for(let i=0;i<pos.length;i+=3){
      p.set(pos[i]*width,pos[i+1]*height,pos[i+2]*depth);
      Vector3.TransformNormalToRef(p,rot,p);p.addInPlace(offset).scaleInPlace(S).addInPlace(anchor);
      data.positions.push(p.x,p.y,p.z);
      n.set(norm[i]/width,norm[i+1]/height,norm[i+2]/depth);
      Vector3.TransformNormalToRef(n,rot,n);n.normalize();data.normals.push(n.x,n.y,n.z);
      data.colors.push(color.r,color.g,color.b,1);
      data.uvs.push(uv[2*i/3],uv[2*i/3+1]);
    }
    for(const i of shape.indices!)data.indices.push(base+i);
  }
  const wood=(x:number,y:number,z:number,w:number,h:number,d:number,rx=0,rz=0)=>
    add(cube,'wood','#eed7b2',x,y,z,w,h,d,rx,rz);
  const iron='#423b34',clay='#b86d48';
  for(const [index,b] of BRISALIA_BENCHES.entries()){
    place(b.x,b.z,b.yaw,index<4?'plaza':b.z<-90?'calle-norte':'calle-sur');
    for(const x of [-.77,.77]){
      add(cube,'stone','#d1c4a9',x,.205,0,.24,.41,.5);
      wood(x,.67,-.20,.085,.56,.09,-.10);
    }
    for(let i=0;i<3;i++)wood(0,.44,-.18+i*.18,2.15,.085,.16);
    wood(0,.72,-.23,2.15,.13,.055,-.10);
    wood(0,.89,-.25,2.15,.12,.055,-.10);
    for(const x of [-.77,.77])add(round,'color',iron,x,.89,-.215,.036,.018,.036,Math.PI/2);
    // Lavender and white flowers in turned clay pots, sheltered beside the seats.
    const x=index%2===0?-1.44:1.44;
    add(pot,'color',clay,x,.205,-.06,.49,.41,.49);
    add(round,'color','#ca8764',x,.415,-.06,.53,.07,.53);
    add(round,'color','#514132',x,.453,-.06,.45,.018,.45);
    for(let j=0;j<11;j++){
      const a=j*2.39996,r=.10+.08*Math.sin(j*2.2)**2,dx=r*Math.cos(a),dz=r*Math.sin(a);
      const h=.20+.15*(.5+.5*Math.sin(j*2.7));
      add(leaf,'leaves',j%3?'#637955':'#829067',x+dx,.45+h*.45,-.06+dz,.056,h,.065,.32*Math.sin(a),-.32*Math.cos(a));
      add(leaf,'leaves',index%3===0?'#ecdbac':j%2?'#b89bc0':'#947fa4',x+dx*1.2,.45+h*.93,-.06+dz*1.2,.048,.10,.048);
    }
  }
  place(BRISALIA_CARPENTRY.x,BRISALIA_CARPENTRY.z,0,'carpinteria');
  for(const x of [-1.48,1.48])for(const z of [-.88,.88]){
    const h=z<0?2.15:2.42;
    wood(x,h/2,z,.10,h,.10);
    add(cube,'stone','#bbada0',x,.12,z,.24,.24,.24);
  }
  for(const z of [-.88,.88])wood(0,z<0?2.13:2.40,z,3.12,.1,.12);
  // A continuous canvas with a shallow sag, alternating woven panels and a scalloped valance.
  const canvas=new VertexData(),verts:number[]=[],uvs:number[]=[],indices:number[]=[];
  const row=[[-1.10,2.18],[-.55,2.19],[0,2.24],[.55,2.34],[1.04,2.50]];
  for(const [z,y] of row)for(const x of [-.5,.5]){verts.push(x,y,z);uvs.push(x+.5,(z+1.10)/2.14);}
  for(let i=0;i<row.length-1;i++){const t=i*2;indices.push(t,t+1,t+2,t+1,t+3,t+2);}
  const lip=verts.length/3;
  for(const [x,y] of [[-.5,2.18],[-.5,2.07],[-.30,2.025],[0,2.005],[.30,2.025],[.5,2.07],[.5,2.18]]){
    verts.push(x,y,-1.10);uvs.push(x+.5,y-2);
  }
  for(let j=1;j<6;j++)indices.push(lip,lip+j,lip+j+1);
  canvas.positions=verts;canvas.uvs=uvs;canvas.indices=indices;canvas.normals=[];
  VertexData.ComputeNormals(verts,indices,canvas.normals);
  for(let i=0;i<9;i++)add(canvas,'color',i%2?'#ead7ab':'#9d4635',(i-4)*.38,0,0,.38,1,1);
  for(const x of [-.80,.80])for(const z of [-.32,.32])wood(x,.42,z,.13,.84,.13);
  for(const z of [-.32,.32])wood(0,.30,z,1.75,.11,.08);
  for(let i=0;i<5;i++)wood(0,.85,(i-2)*.19,2.08,.12,.18);
  wood(-.49,.96,.14,.76,.075,.21,0,.015);
  wood(.22,.95,-.2,.40,.055,.055);
  add(cube,'color',iron,.41,.98,-.20,.10,.10,.18);
  add(cube,'color','#685442',.56,.96,.10,.24,.075,.10);
  add(cube,'color',iron,.56,1.025,.10,.036,.13,.08,0,-.45);
  for(const x of [-1.05,-.49])wood(x,.20,.95,.13,.40,.65);
  for(let i=0;i<4;i++)wood(-.77,.42+i*.075,.95,.94,.068,.45);

  let deckHeightAt:((x:number,z:number)=>number|null)|undefined;
  if(hasRiverCrossing){
    const {start,end,z}=BRISALIA_LANDING,span=end-start;
    place(start,z,0,'pasarela');
    const bed=(x:number,side:number)=>(ground(anchor.x+x*S,anchor.z+side*S)-anchor.y)/S;
    const rise=bed(span,0), deck=(x:number)=>.055+rise*x/span+.32*Math.sin(Math.PI*x/span);
    const west=anchor.x,base=anchor.y,centre=anchor.z;
    deckHeightAt=(x,z)=>{
      if(x<west||x>west+span*S||Math.abs(z-centre)>1.75*S)return null;
      return base+deck((x-west)/S)*S;
    };
    const beam=(x1:number,y1:number,x2:number,y2:number,side:number,thickness:number,width:number,color:string,layer:Layer='wood')=>
      add(cube,layer,color,(x1+x2)/2,(y1+y2)/2,side,Math.hypot(x2-x1,y2-y1),thickness,width,0,Math.atan2(y2-y1,x2-x1));
    const boards=72,pitch=span/boards,colors=['#d4b18c','#e9cfaa','#dabb99','#e1c7a5'];
    for(let i=0;i<boards;i++){
      const a=i*pitch+.004,b=(i+1)*pitch-.004;
      beam(a,deck(a)-.075,b,deck(b)-.075,0,.15,3.55+.035*Math.sin(i*3.3),colors[i%4]);
    }
    for(let bay=0;bay<=6;bay++){
      const x=span*bay/6,next=span*(bay+1)/6;
      for(const side of [-1.68,1.68]){
        const foot=bed(x,side)-.28,cap=deck(x)+1.09;
        add(round,'wood','#ba9671',x,(foot+cap)/2,side,.22,cap-foot,.22);
        for(const dy of [.48,.53,.94,.99])add(round,'color','#ad906b',x,deck(x)+dy,side,.234,.043,.234);
        if(bay===6)continue;
        beam(x,deck(x)-.24,next,deck(next)-.24,side*.84,.27,.22,'#ae8966');
        if(bay>0&&bay<5){
          const low=Math.max(deck(x)-1.55,bed(x,side)+.08),lowNext=Math.max(deck(next)-1.55,bed(next,side)+.08);
          beam(x,low,next,deck(next)-.3,side,.13,.105,'#b59979');
          beam(x,deck(x)-.3,next,lowNext,side-.075,.13,.105,'#bea17e');
        }
        for(const h of [.51,.97])for(let k=0;k<4;k++){
          const ropeY=(t:number)=>deck(x+(next-x)*t)+h-.16*Math.sin(Math.PI*t);
          beam(x+(next-x)*k/4,ropeY(k/4),x+(next-x)*(k+1)/4,ropeY((k+1)/4),side,.047,.047,'#a89168','color');
        }
      }
    }
    // Rounded gravel and river weeds give the transparent shallows a depth cue.
    for(let i=0;i<49;i++){
      const x=3.9+9*(.5+.5*Math.sin(i*47.21)),side=3+12*(.5+.5*Math.sin(i*21.3));
      const y=bed(x,side),size=.12+.42*Math.sin(i*3.3)**2;
      add(leaf,'stone',i%3?'#aea490':'#a5a69a',x,y+.06*size,side,size*1.4,size*.62,size,0,.15,2.8*i);
      if(i%5)continue;
      for(let j=0;j<5;j++)add(leaf,'leaves','#788453',x+j*.035,y+.22,side+.06*Math.sin(j),.039,.54,.074,
        .22*Math.sin(i+j),-.27*Math.cos(j));
    }
    place(BRISALIA_FISHING_BANK.x+1.6,BRISALIA_FISHING_BANK.z,-90,'pesquero');
    for(const x of [-.7,.7])wood(x,.21,0,.18,.42,.45);
    for(const z of [-.15,.075])wood(0,.47,z,1.9,.1,.21);
    add(pot,'wood','#a88457',1.26,.26,.08,.55,.52,.52);
    for(const y of [.14,.33,.49])add(round,'color','#6d6551',1.26,y,.08,.53,.026,.5);
    for(const x of [.94,1.12])add(round,'wood','#c9a275',x,.84,.12,.038,1.85,.038,-.22,.17);
  }
  for(const [name,{data,layer}] of batches){
    const mesh=new Mesh('brisalia:mobiliario/'+name,scene),vd=new VertexData();
    Object.assign(vd,data);vd.applyToMesh(mesh);mesh.material=materials.get(layer)!;
    mesh.parent=parent;mesh.isPickable=false;
    mesh.metadata={buildingId:'mobiliario/'+name,buildingCollision:layer!=='leaves'&&!(name.startsWith('pasarela/')&&layer==='stone')};
    mesh.computeWorldMatrix(true);mesh.freezeWorldMatrix();meshes.push(mesh);
  }
  return {meshes,deckHeightAt,dispose(){
    for(const mesh of meshes)mesh.dispose(false,false);
    for(const m of materials.values())m.dispose(false,true);
  }};
}
