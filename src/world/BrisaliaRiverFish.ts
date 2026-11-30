import { Color3, Mesh, PBRMaterial, Scene, TransformNode, VertexData } from '@babylonjs/core';
import { BRISALIA_LANDING, BRISALIA_SCALE as S } from './brisaliaLayout';

/** A small school follows a submerged reach just downstream of the timber crossing. */
export function createBrisaliaRiverFish(scene:Scene,parent:TransformNode,origin:{x:number;z:number},
    waterAt:(x:number,z:number)=>number|null,ground:(x:number,z:number)=>number){
  const bankX=origin.x+(BRISALIA_LANDING.start+BRISALIA_LANDING.end)*.5*S;
  const bankZ=origin.z+(BRISALIA_LANDING.z+7)*S;
  const level=waterAt(bankX,bankZ);
  if(level===null||level-ground(bankX,bankZ)<S)return null;
  const material=new PBRMaterial('brisalia:escamas',scene);
  material.roughness=.5;material.metallic=.16;material.backFaceCulling=false;
  let positions:number[]=[],indices:number[]=[],colors:number[]=[],normals:number[]=[];
  const vertex=(x:number,y:number,z:number,color:Color3)=>{
    positions.push(x,y,z);colors.push(color.r,color.g,color.b,1);return positions.length/3-1;
  };
  const back=Color3.FromHexString('#556a50').toLinearSpace(),belly=Color3.FromHexString('#e6d7a8').toLinearSpace();
  const sides=10, rings=[[-.47,.027,.032],[-.31,.076,.111],[-.04,.123,.17],[.21,.11,.14],[.37,.084,.107],[.47,.023,.036]];
  for(const [z,w,h] of rings)for(let j=0;j<sides;j++){
    const angle=2*Math.PI*j/sides,y=Math.sin(angle);
    vertex(w*Math.cos(angle),h*y,z,Color3.Lerp(belly,back,.5+.48*y));
  }
  for(let r=1;r<rings.length;r++)for(let j=0;j<sides;j++){
    const a=(r-1)*sides+j,b=(r-1)*sides+(j+1)%sides;
    indices.push(a,b,a+sides,b,b+sides,a+sides);
  }
  for(let j=1;j<sides-1;j++){
    const nose=(rings.length-1)*sides;
    indices.push(0,j+1,j,nose,nose+j,nose+j+1);
  }
  const fin=Color3.FromHexString('#a88b5c').toLinearSpace(),eye=Color3.FromHexString('#20251d').toLinearSpace();
  const triangle=(a:number[],b:number[],c:number[],colour:Color3)=>{
    const points=[a,b,c].map(p=>vertex(p[0],p[1],p[2],colour));indices.push(...points);
  };
  triangle([0,.11,.07],[0,.241,-.113],[0,.13,-.2],fin);
  for(const side of [-1,1]){
    triangle([side*.10,-.04,.19],[side*.17,-.102,-.01],[side*.10,-.07,.08],fin);
    triangle([side*.091,.052,.306],[side*.093,.033,.317],[side*.096,.04,.281],eye);
  }
  const body=new Mesh('brisalia:pez-de-rio',scene),vd=new VertexData();
  VertexData.ComputeNormals(positions,indices,normals);
  Object.assign(vd,{positions,indices,normals,colors});vd.applyToMesh(body);
  const tail=new Mesh('brisalia:aleta-caudal',scene);
  positions=[];indices=[];colors=[];normals=[];
  triangle([0,.027,0],[0,.143,-.175],[0,0,-.119],fin);
  triangle([0,-.027,0],[0,0,-.119],[0,-.137,-.174],fin);
  triangle([0,.027,0],[0,0,-.119],[0,-.027,0],fin);
  VertexData.ComputeNormals(positions,indices,normals);
  const tailData=new VertexData();Object.assign(tailData,{positions,indices,normals,colors});tailData.applyToMesh(tail);
  const root=new TransformNode('brisalia:cardumen',scene);root.parent=parent;
  root.position.set(bankX,level,bankZ);
  for(const mesh of [body,tail]){mesh.material=material;mesh.isPickable=false;mesh.isVisible=false;mesh.parent=root;}
  const fish=Array.from({length:9},(_,i)=>{
    const fishBody=body.createInstance('brisalia:pez-'+i),fishTail=tail.createInstance('brisalia:cola-'+i);
    fishBody.parent=root;fishTail.parent=fishBody;fishTail.position.z=-.46;
    fishBody.scaling.setAll(S*(.38+.12*Math.sin(i*4.1)));
    return {fishBody,fishTail};
  });
  root.setEnabled(false);
  let time=0;
  return {update(dt:number,focus:{x:number;z:number}){
    const nearby=(focus.x-bankX)**2+(focus.z-bankZ)**2<105**2;
    if(root.isEnabled()!==nearby)root.setEnabled(nearby);
    if(!nearby)return;
    time+=dt;
    for(const [i,{fishBody,fishTail}] of fish.entries()){
      const phase=time*.21+i*.24,offset=Math.sin(i*2.4);
      fishBody.position.set(S*(1.1*Math.sin(phase)+.48*offset),
        -S*(.64+.34*(.5+.5*offset)+.08*Math.cos(phase*2+i)),S*(3.0*Math.cos(phase)+.83*Math.sin(i*3.8)));
      fishBody.rotation.y=Math.atan2(1.1*Math.cos(phase),-3*Math.sin(phase))+.045*Math.sin(time*8+i);
      fishTail.rotation.y=.37*Math.sin(time*8+i);
    }
  },dispose(){root.dispose();material.dispose();}};
}
