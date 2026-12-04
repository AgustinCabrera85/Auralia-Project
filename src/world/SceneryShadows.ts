import {Matrix,Mesh,MultiMaterial,ShadowGenerator,TransformNode,Vector3,VertexData} from '@babylonjs/core';

export type ShadowTree={id:string;distance:number;parts:readonly Mesh[];matrix:Float32Array};

/** A single depth-only draw. Imported trim, UV seams and extra UV sets have
 * no bearing on the silhouette. Never mutate buffers shared by the visible prefab. */
export function buildingShadowShell(root:TransformNode,parts:readonly Mesh[]):Mesh|null{
  const chunks:VertexData[]=[];
  let triangles=0;
  for(const part of parts){
    const primary=/wall_unified|lower_masonry|upper_plaster|cubierta|roof_deck|anexo_.*wall|continuous_gable/i.test(part.name);
    const broad=/U03_(roof|plaster|limestone)/i.test(part.material?.name??'')&&part.getBoundingInfo().boundingSphere.radiusWorld>3;
    if(!(primary||broad)||/wear|joint|ridge|flash|hinge|trim|gutter/i.test(part.name))continue;
    const faces=part.getTotalIndices()/3;
    if(faces>2400||triangles+faces>4800)continue;
    const data=new VertexData();
    data.positions=part.getVerticesData('position',true,true);
    data.indices=part.getIndices(true,true);
    if(!data.positions||!data.indices)continue;
    chunks.push(data.transform(part.getWorldMatrix()));triangles+=faces;
  }
  const first=chunks.shift();
  if(!first)return null;
  first.merge(chunks,true);
  const normals:number[]=[];
  VertexData.ComputeNormals(first.positions!,first.indices!,normals);first.normals=normals;
  const mesh=new Mesh(root.name+':shadow-shell',root.getScene());
  first.applyToMesh(mesh);mesh.parent=root;mesh.layerMask=0;mesh.isPickable=false;mesh.doNotSerialize=true;
  mesh.freezeWorldMatrix();return mesh;
}

/** The character sun already renders a local depth map. Only the selected
 * building shells and individual tree LODs join it, never a forest batch. */
export class SceneryShadows{
  private buildings=new Set<Mesh>();
  private trees=new Map<string,{matrix:Float32Array;proxy:Mesh}>();
  private nextCheck=0;
  private readonly focus=new Vector3(Infinity,0,Infinity);
  constructor(private readonly generator:ShadowGenerator){}

  update(player:Vector3,enabled:boolean,getBuildings:()=>Mesh[],getTrees:()=>ShadowTree[]):void{
    if(!enabled){
      if(this.buildings.size||this.trees.size)this.clear();
      this.nextCheck=0;return;
    }
    const now=performance.now();
    if(now<this.nextCheck&&Vector3.DistanceSquared(this.focus,player)<36)return;
    this.nextCheck=now+650;this.focus.copyFrom(player);
    const buildings=new Set(getBuildings());
    for(const mesh of this.buildings)if(!buildings.has(mesh))this.generator.removeShadowCaster(mesh,false);
    for(const mesh of buildings)if(!this.buildings.has(mesh))this.generator.addShadowCaster(mesh,false);
    this.buildings=buildings;
    const wanted=new Set<string>();
    let draws=0,triangles=0;
    for(const tree of getTrees().sort((a,b)=>a.distance-b.distance).slice(0,4)){
      for(const source of tree.parts){
        const geometry=source.geometry;
        if(!geometry||source.isDisposed())continue;
        const multi=source.material instanceof MultiMaterial;
        const count=multi?source.subMeshes.length:1,faces=source.getTotalIndices()/3;
        if(draws+count>8||triangles+faces>12000)continue;
        const key=tree.id+'/'+source.uniqueId;
        let entry=this.trees.get(key);
        if(!entry){
          const proxy=new Mesh('near-tree-shadow',source.getScene());
          geometry.applyToMesh(proxy);proxy.material=source.material;
          if(multi){proxy.releaseSubMeshes();for(const sub of source.subMeshes)sub.clone(proxy);}
          proxy.layerMask=0;proxy.isPickable=false;proxy.doNotSerialize=true;
          this.generator.addShadowCaster(proxy,false);
          proxy.freezeWorldMatrix(Matrix.FromArray(tree.matrix));
          entry={matrix:tree.matrix,proxy};this.trees.set(key,entry);
        }else if(entry.matrix!==tree.matrix){
          entry.proxy.freezeWorldMatrix(Matrix.FromArray(tree.matrix));entry.matrix=tree.matrix;
        }
        wanted.add(key);draws+=count;triangles+=faces;
      }
    }
    for(const [key,{proxy}] of this.trees)if(!wanted.has(key)){
      this.generator.removeShadowCaster(proxy,false);proxy.dispose(false,false);this.trees.delete(key);
    }
  }
  clear():void{
    for(const mesh of this.buildings)this.generator.removeShadowCaster(mesh,false);
    for(const {proxy} of this.trees.values()){this.generator.removeShadowCaster(proxy,false);proxy.dispose(false,false);}
    this.buildings.clear();this.trees.clear();
  }
}
