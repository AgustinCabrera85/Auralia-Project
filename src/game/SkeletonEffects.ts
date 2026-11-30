import {Color3, MaterialPluginBase, Mesh, StandardMaterial, VertexBuffer, VertexData,
  type AbstractEngine, type AbstractMesh, type Material, type Scene, type SubMesh, type UniformBuffer} from '@babylonjs/core';
import type { Point } from '../domain/abilities/types';

export type BoneSurface = {flash:number};
export const boneSurfaces = new WeakMap<AbstractMesh,BoneSurface>();

/** Shared PBR material, independent uniforms for each skinned actor. */
export class BoneSurfacePlugin extends MaterialPluginBase {
  constructor(material:Material) {
    super(material,'AuraliaBoneSurface',230,{});
    this.registerForExtraEvents = true;
    this._enable(true);
  }
  getUniforms() {
    return {ubo:[{name:'boneFlash',size:1,type:'float'}],fragment:'uniform float boneFlash;'};
  }
  hardBindForSubMesh(buffer:UniformBuffer,_scene:Scene,_engine:AbstractEngine,sub:SubMesh) {
    const state = boneSurfaces.get(sub.getRenderingMesh());
    buffer.updateFloat('boneFlash',state?.flash ?? 0);
  }
  getCustomCode(stage:string) {
    if (stage !== 'fragment') return null;
    return {CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR:'finalColor.rgb += vec3(.62,.31,.09) * boneFlash;'};
  }
}

type Effect = 'strike'|'guard'|'swipe';
const COLORS = {strike:[1,.52,.18],guard:[.65,.86,1],swipe:[.95,.79,.55]};

/** A single dynamic buffer for contact sparks and motes tracing the actual attacking hand. */
export class SkeletonEffects {
  private readonly particles = Array.from({length:160},()=>({x:0,y:0,z:0,vx:0,vy:0,vz:0,
    life:0,ttl:0,size:0,angle:0,kind:'strike' as Effect,tint:1}));
  private cursor = 0;
  private readonly vertices = new Float32Array(this.particles.length * 9);
  private readonly colors = new Float32Array(this.particles.length * 12);
  private readonly mesh:Mesh;
  constructor(scene:Scene) {
    this.mesh = new Mesh('Polvo de los guardianes',scene);
    const data = new VertexData();
    data.positions = this.vertices; data.colors = this.colors;
    data.indices = Array.from({length:this.vertices.length / 3},(_,i)=>i);
    data.applyToMesh(this.mesh,true);
    const material = new StandardMaterial('Ceniza y destellos',scene);
    material.disableLighting=true; material.emissiveColor=Color3.White(); material.backFaceCulling=false;
    this.mesh.material=material; this.mesh.isPickable=false; this.mesh.alwaysSelectAsActiveMesh=true;
    this.mesh.setEnabled(false);
  }
  emit(kind:Effect,point:Point,count:number) {
    const swipe=kind==='swipe';
    for(let i=0;i<count;i++){
      const mote=this.particles[this.cursor];
      this.cursor=(this.cursor+1)%this.particles.length;
      mote.kind=kind; mote.x=point.x; mote.y=point.y; mote.z=point.z;
      const speed=swipe?.5:4.5;
      mote.vx=(Math.random()-.42)*speed; mote.vz=(Math.random()-.5)*speed;
      mote.vy=Math.random()*speed;
      mote.ttl=mote.life=(swipe?.11:.19)*(1+Math.random());
      mote.angle=Math.random()*6.28; mote.size=(swipe?.09:.12)*(.45+Math.random());
      mote.tint=.55+.45*Math.random();
    }
    this.mesh.setEnabled(true);
  }
  update(dt:number){
    if(!this.mesh.isEnabled()||dt<=0)return;
    let active=0;
    for(const p of this.particles){
      if(p.life<=0)continue;
      p.life-=dt;
      if(p.life<=0)continue;
      p.vy-=dt*5; p.x+=p.vx*dt; p.y+=p.vy*dt; p.z+=p.vz*dt;
      p.angle+=dt*5;
      const size=p.size*Math.min(1,3*p.life/p.ttl),x=Math.cos(p.angle)*size,z=Math.sin(p.angle)*size;
      const i=active*9;
      this.vertices[i]=p.x-x;this.vertices[i+1]=p.y;this.vertices[i+2]=p.z-z;
      this.vertices[i+3]=p.x+x;this.vertices[i+4]=p.y;this.vertices[i+5]=p.z+z;
      this.vertices[i+6]=p.x-z*.6;this.vertices[i+7]=p.y+size*1.6;this.vertices[i+8]=p.z+x*.6;
      const c=COLORS[p.kind];
      for(let v=0;v<3;v++){
        const j=active*12+v*4;
        this.colors[j]=c[0]*p.tint;this.colors[j+1]=c[1]*p.tint;this.colors[j+2]=c[2]*p.tint;this.colors[j+3]=1;
      }
      active++;
    }
    if(!active){this.mesh.setEnabled(false);return;}
    this.mesh.subMeshes[0].indexCount=active*3;
    this.mesh.updateVerticesData(VertexBuffer.PositionKind,this.vertices);
    this.mesh.updateVerticesData(VertexBuffer.ColorKind,this.colors);
  }
  clear(){for(const mote of this.particles)mote.life=0;this.mesh.setEnabled(false);}
  dispose(){this.mesh.dispose(false,true);}
}
