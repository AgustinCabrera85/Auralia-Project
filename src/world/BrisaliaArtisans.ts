import {Color3, Mesh, MeshBuilder, Vector3, type Material, type TransformNode} from '@babylonjs/core';

/** Three small, static artisan portraits share one vertex-colour material. */
export function dressBrisaliaArtisan(root:TransformNode, id:string, coat:string, material:Material) {
  const scene=root.getScene(),parts:Mesh[]=[];
  const smith=id==='mira',scribe=id==='nilo';
  const skin=smith?'#b98161':scribe?'#c39476':'#ce9b78',hair=smith?'#44342e':scribe?'#796d5f':'#694938';
  const leather=smith?'#594537':'#7e5840',linen='#ddcca6',dark='#473e36';
  function part(mesh:Mesh,color:string,x:number,y:number,z:number){
    mesh.position.set(x,y,z);
    const c=Color3.FromHexString(color),colors:number[]=[];
    for(let i=0;i<mesh.getTotalVertices();i++)colors.push(c.r,c.g,c.b,1);
    mesh.setVerticesData('color',colors);parts.push(mesh);return mesh;
  }
  const oval=(c:string,x:number,y:number,z:number,w:number,h:number,d:number)=>{
    const m=part(MeshBuilder.CreateSphere('artisan-detail',{diameter:1,segments:8},scene),c,x,y,z);
    m.scaling.set(w,h,d);return m;
  };
  const form=(c:string,y:number,rings:number[][],depth:number,z=0)=>{
    const m=part(MeshBuilder.CreateLathe('artisan-sewn-form',{
      shape:rings.map(([r,h])=>new Vector3(r,h,0)),tessellation:16,sideOrientation:Mesh.DOUBLESIDE
    },scene),c,0,y,z);
    m.scaling.z=depth;return m;
  };
  for(const side of [-1,1]){
    oval(dark,side*.245,.91,0,.43,1.62,.48);
    oval(leather,side*.25,.27,-.095,.47,.47,.72);
  }
  form(coat,1.45,[[.46,0],[.56,.11],[.49,.67],[.55,1.13],[.42,1.35],[.24,1.41]],.78);
  form(leather,1.85,[[.51,0],[.52,.12]],.82);
  oval(linen,0,2.77,-.02,.62,.25,.52);
  if(!scribe){
    const apron=part(MeshBuilder.CreateBox('apron',{width:.76,height:1.18,depth:.06},scene),leather,0,1.98,-.39);
    apron.rotation.x=-.045;
    oval(leather,0,2.53,-.36,.56,.51,.13);
  }else{
    const strap=part(MeshBuilder.CreateBox('map-strap',{width:.10,height:1.39,depth:.06},scene),leather,0,2.16,-.42);
    strap.rotation.z=-.50;
    oval(leather,.42,1.64,-.27,.53,.56,.24);
  }
  for(const s of [-1,1]){
    const sleeve=oval(coat,s*.55,2.39,0,.39,.75,.45);
    sleeve.rotation.z=s*.18;
    const arm=oval(linen,s*.63,1.94,-.10,.29,.57,.32);
    arm.rotation.x=.26;
    oval(skin,s*.64,1.69,-.18,.28,.34,.25);
  }
  oval(skin,0,2.92,0,.34,.45,.36);
  oval(skin,0,3.31,-.02,.77,.87,.68);
  for(const s of [-1,1]){
    oval(skin,s*.37,3.29,0,.16,.24,.17);
    oval(dark,s*.15,3.35,-.337,.077,.061,.041);
    const brow=oval(hair,s*.15,3.425,-.324,.15,.047,.05);brow.rotation.z=-s*.08;
  }
  oval(skin,0,3.26,-.353,.145,.17,.145);
  oval('#945f4d',0,3.14,-.323,.16,.027,.029);
  oval(hair,0,3.54,.014,.79,.47,.70);
  if(smith){
    oval(hair,0,3.52,.34,.40,.43,.37);
    form('#8a5145',3.53,[[.405,0],[.399,.10]],.85);
  }else if(scribe){
    form('#626d54',3.52,[[.50,0],[.49,.055],[.36,.08],[.32,.25],[.03,.35]],.91);
    oval(hair,0,3.09,-.21,.51,.21,.30);
  }else{
    form('#7f6145',3.51,[[.49,0],[.48,.065],[.40,.09],[.37,.22],[.13,.28]],.90);
    oval(hair,0,3.17,-.343,.26,.067,.065);
  }
  const body=Mesh.MergeMeshes(parts,true,true)!;
  body.name='brisalia:artesano-'+id;body.material=material;body.parent=root;body.isPickable=false;
  body.scaling.setAll(smith?1.14:1.19);
  body.rotation.y=scribe?Math.PI:smith?1.1:-.78;
}
