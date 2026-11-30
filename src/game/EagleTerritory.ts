import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, Vector3 } from '@babylonjs/core';
import { HEADWATER_LAKE } from '../world/watershedHeadwaters';
import type { RegionFrame } from '../world/geography/PlayableWorld';
import { Animal, distanceXZ, ease, type Point } from './FaunaAnimal';

type Eagle={bird:Animal;time:number;period:number;fish?:Mesh};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const envelope=(t:number,start:number,arrive:number,leave:number,end:number)=>
  ease((t-start)/(arrive-start))*(1-ease((t-leave)/(end-leave)));

/** The two residents share a mountain nest and fish the lake below it. */
export class EagleTerritory {
  private readonly eagles:Eagle[];
  private readonly ridge:Vector3;
  private readonly lake:Vector3;
  private nest?:Mesh;
  private twigs?:StandardMaterial;
  private silver?:StandardMaterial;
  constructor(private readonly scene:Scene,birds:Animal[],frame:RegionFrame,
    private readonly height:(x:number,z:number)=>number,private readonly water:(x:number,z:number)=>number|null){
    const point=(x:number,z:number)=>new Vector3(frame.x+x*frame.scale,0,frame.z+z*frame.scale);
    this.ridge=point(70,-1280);this.lake=point(HEADWATER_LAKE.x,HEADWATER_LAKE.z);
    this.eagles=birds.map((bird,i)=>({bird,time:12+i*32,period:112+i*25}));
  }
  private buildNest(){
    const site=this.ridge.clone();let best=-Infinity;
    for(let dx=-72;dx<=72;dx+=12)for(let dz=-72;dz<=72;dz+=12){
      const x=site.x+dx,z=site.z+dz,y=this.height(x,z);
      const slope=Math.hypot(this.height(x+2,z)-this.height(x-2,z),this.height(x,z+2)-this.height(x,z-2))/4;
      const score=y-130*slope;
      if(score>best){best=score;this.ridge.set(x,y,z);}
    }
    this.twigs=new StandardMaterial('ramas-del-nido',this.scene);this.twigs.diffuseColor=new Color3(.30,.17,.075);
    const branches:Mesh[]=[];
    for(let i=0;i<54;i++){
      const a=i*2.39996,r=1.08+.30*Math.sin(i*1.8),y=.13+(r-.78)*.65;
      const path=[-.65,0,.64].map((d,j)=>new Vector3(Math.cos(a+d)*(r+.1*j),y+.07*Math.sin(i+j*2),Math.sin(a+d)*r));
      branches.push(MeshBuilder.CreateTube('rama',{path,radius:.075+(i%3)*.019,tessellation:4},this.scene));
    }
    this.nest=Mesh.MergeMeshes(branches,true)!;this.nest.name='Nido de las Gemelas';
    this.nest.position.copyFrom(this.ridge);this.nest.material=this.twigs;this.nest.isPickable=false;
    this.silver=new StandardMaterial('peces-de-las-gemelas',this.scene);
    this.silver.diffuseColor=new Color3(.54,.69,.66);this.silver.specularColor=new Color3(.8,.86,.82);
    for(const eagle of this.eagles){
      const body=MeshBuilder.CreateSphere('pez',{diameter:1,segments:6},this.scene);
      body.scaling.set(.34,.39,1.25);
      const tail=MeshBuilder.CreateCylinder('aleta',{height:.44,diameterTop:.04,diameterBottom:.52,tessellation:3},this.scene);
      tail.rotation.x=-Math.PI/2;tail.scaling.x=.28;tail.position.z=-.63;
      eagle.fish=Mesh.MergeMeshes([body,tail],true)!;eagle.fish.material=this.silver;eagle.fish.isPickable=false;eagle.fish.setEnabled(false);
    }
  }
  update(dt:number,active:boolean,focus:Point){
    const nearby=active&&Math.min(distanceXZ(focus,this.ridge),distanceXZ(focus,this.lake))<1320;
    if(nearby&&!this.nest)this.buildNest();
    this.nest?.setEnabled(nearby);
    for(const eagle of this.eagles){
      const a=eagle.bird;
      if(active)eagle.time=(eagle.time+dt)%eagle.period;
      if(!nearby){a.show(false);eagle.fish?.setEnabled(false);continue;}
      const t=eagle.time,n=a.index,theta=t/eagle.period*4*Math.PI+n*2.8;
      const bx=mix(this.ridge.x,this.lake.x,.46),bz=mix(this.ridge.z,this.lake.z,.46);
      const perch=envelope(t,eagle.period-29,eagle.period-15,eagle.period-11,eagle.period-1);
      const dive=envelope(t,48,60,60.6,73);
      const fishX=this.lake.x+n*8+Math.sin(t*.72)*2,fishZ=this.lake.z+Math.cos(t*.39)*3;
      const surface=this.water(fishX,fishZ);
      const hunt=surface===null?0:dive;
      const x=mix(mix(bx+Math.sin(theta)*190,fishX,hunt),this.ridge.x+n*.8-.4,perch);
      const z=mix(mix(bz+Math.cos(theta)*150,fishZ,hunt),this.ridge.z,perch);
      const ground=this.height(x,z);
      const sky=Math.max(ground+65,this.ridge.y+82+16*Math.cos(theta));
      const y=Math.max(ground+.17,mix(mix(sky,(surface??ground)+.27,hunt),this.ridge.y+.48,perch));
      const p=a.root.position,dx=x-p.x,dz=z-p.z,dy=y-p.y,dist=Math.hypot(dx,dz);
      if(dist>.001){
        a.root.rotation.y=Math.atan2(dx,dz);
        a.root.rotation.x=Math.max(-.9,Math.min(.95,-Math.atan2(dy,dist)))*(1-perch);
      }
      a.root.rotation.z=.16*Math.sin(theta)*(1-hunt)*(1-perch);
      p.set(x,y,z);a.placed=true;
      const clip=perch>.995?'Posada':perch>.85&&t<eagle.period-15?'Aterrizar':
        perch>.8&&t>eagle.period-11?'Despegar':hunt>.1&&t>60.6||Math.cos(theta*3)>.68?'Aletear':'Planear';
      if(a.show(true)&&dt>0)a.animate(clip,dt,clip!=='Despegar'&&clip!=='Aterrizar');
      const fish=eagle.fish!,caught=t>=60;
      fish.setEnabled(!!a.asset&&surface!==null&&t>53&&t<eagle.period-13);
      if(fish.isEnabled()){
        if(caught&&a.talon){
          a.talon.computeWorldMatrix(true).getTranslationToRef(fish.position);
          fish.position.y-=.08;
        }else fish.position.set(fishX,surface!-.045,fishZ);
        fish.rotation.y=caught?a.root.rotation.y:Math.atan2(1.44*Math.cos(t*.72),-1.17*Math.sin(t*.39));
      }
    }
  }
  dispose(){this.nest?.dispose();this.twigs?.dispose();for(const e of this.eagles)e.fish?.dispose();this.silver?.dispose();}
}
