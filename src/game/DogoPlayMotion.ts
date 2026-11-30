import {AnimationGroup,Matrix,Quaternion,Scene,TransformNode,Vector3,type Observer} from '@babylonjs/core';
import type {DogoTarget,DogoFollowController} from './DogoFollowController';
import type {TraversalWorld} from './CharacterTraversalController';
import type {DogoPlayController} from './DogoPlayController';
import {climbEase,type DogClimb} from './DogoNavigation';

type Limb={upper:TransformNode;knee:TransformNode;paw:TransformNode};
type Foreleg=Limb&{toe:TransformNode};
type Pose={node:TransformNode;rotation:Quaternion};

/** A short greeting pose with planted hind paws and forepaws on Santi's legs. */
export class DogoPlayMotion {
  private readonly pelvis:TransformNode;
  private readonly neck:TransformNode;
  private readonly front:Foreleg[];
  private readonly hind:Limb[];
  private readonly poses:Pose[]=[];
  private readonly before:Observer<Scene>;
  private readonly after:Observer<Scene>;
  private target:DogoTarget|null=null;
  private world:TraversalWorld|null=null;
  private offset={x:0,z:0};
  private weight=0;
  private wag=0;
  private chase=0;
  private time=0;
  private barkMouth=0;
  private climb:DogClimb|null=null;
  private chest:TransformNode;
  private lastHeading=0;
  private bend=0;
  private readonly jaw:TransformNode;
  private readonly openJaw:Quaternion;
  private readonly tailTracks:AnimationGroup['targetedAnimations'];
  private contacts:{name:string;error:number}[]=[];

  constructor(private scene:Scene,private anchor:TransformNode,nodes:readonly TransformNode[],private tail:AnimationGroup,howl:AnimationGroup){
    const find=(name:string)=>{
      const node=nodes.find(n=>n.name===name);
      if(!node?.rotationQuaternion)throw new Error(`Dogo: falta articulación juguetona ${name}`);
      return node;
    };
    this.pelvis=find('spine.004');this.chest=find('spine.006');this.neck=find('spine.009');
    this.jaw=find('jaw');
    const keys=howl.targetedAnimations.find(t=>t.target===this.jaw&&t.animation.targetProperty==='rotationQuaternion')!.animation.getKeys();
    const rest=this.jaw.rotationQuaternion!;
    this.openJaw=keys.reduce<Quaternion>((open,k)=>Math.abs(Quaternion.Dot(rest,k.value))<Math.abs(Quaternion.Dot(rest,open))?k.value:open,rest).clone();
    this.tailTracks=tail.targetedAnimations.filter(t=>/^spine(?:\.00[123])?$/.test(t.target.name)&&t.animation.targetProperty==='rotationQuaternion');
    const limb=(a:string,b:string,c:string):Limb=>{
      const upper=find(a),knee=find(b),paw=find(c);
      return {upper,knee,paw};
    };
    this.front=['L','R'].map(s=>({...limb(`front_thigh.${s}`,`front_shin.${s}`,`front_foot.${s}`),toe:find(`front_toe.${s}`)}));
    this.hind=['L','R'].map(s=>limb(`thigh.${s}`,`shin.${s}`,`toe.${s}`));
    this.before=scene.onBeforeAnimationsObservable.add(()=>this.restore(),-1,true);
    this.after=scene.onAfterAnimationsObservable.add(()=>this.apply());
  }

  update(dt:number,play:DogoPlayController,target:DogoTarget,world:TraversalWorld,offset:{x:number;z:number},dog:DogoFollowController,barkTime:number):void{
    const turn=dog.heading-this.lastHeading;
    const angular=dt>0&&this.target?.context===target.context?Math.atan2(Math.sin(turn),Math.cos(turn))/dt:0;
    const bend=dog.climb||play.mode!=='none'?0:Math.max(-.20,Math.min(.20,angular*.065));
    this.bend+=(bend-this.bend)*(1-Math.exp(-dt*10));this.lastHeading=dog.heading;this.climb=dog.climb;
    if(this.target&&this.target.context!==target.context)this.weight=this.wag=this.chase=0;
    const blend=1-Math.exp(-Math.max(0,Math.min(.1,dt))*14);
    this.weight+=(play.greeting-this.weight)*blend;
    const activity=play.mode!=='none'?1:dog.jumping?.48:dog.sniffing?.84:
      dog.locomotion.startsWith('swim')?.40:dog.searching?.90:.30+.50*Math.min(1,dog.speed/8);
    this.wag+=(activity-this.wag)*blend;
    this.chase+=((play.mode==='chaseTail'?1:0)-this.chase)*blend;
    this.time+=Math.max(0,dt)*(.85+activity*.95);this.target=target;this.world=world;this.offset=offset;
    const barkAge=2.8-barkTime;
    this.barkMouth=barkAge<.29?Math.sin(Math.PI*barkAge/.29):0;
  }

  private restore():void{
    for(const p of this.poses)p.node.rotationQuaternion!.copyFrom(p.rotation);
    this.poses.length=0;
  }
  private remember(node:TransformNode):void{
    if(!this.poses.some(p=>p.node===node))this.poses.push({node,rotation:node.rotationQuaternion!.clone()});
  }
  private point(node:TransformNode):Vector3{node.computeWorldMatrix(true);return node.absolutePosition.clone();}
  private rotate(node:TransformNode,axis:Vector3,angle:number):void{
    this.remember(node);node.rotationQuaternion!.multiplyInPlace(Quaternion.RotationAxis(axis,angle));node.computeWorldMatrix(true);
  }
  private aim(node:TransformNode,from:Vector3,to:Vector3):void{
    const inverse=Matrix.Invert(node.computeWorldMatrix(true));
    const a=Vector3.TransformNormal(from,inverse).normalize(),b=Vector3.TransformNormal(to,inverse).normalize();
    const axis=Vector3.Cross(a,b),dot=Math.max(-1,Math.min(1,Vector3.Dot(a,b)));
    if(axis.lengthSquared()>1e-9)this.rotate(node,axis.normalize(),Math.acos(dot));
  }
  private solve(leg:Limb,target:Vector3,orientation:Matrix,elbowPole?:Vector3):void{
    const hip=this.point(leg.upper),knee=this.point(leg.knee),paw=this.point(leg.paw);
    const a=Vector3.Distance(hip,knee),b=Vector3.Distance(knee,paw),direction=target.subtract(hip);
    const length=Math.max(.001,Math.min(a+b-.001,direction.length()));direction.normalize();
    let pole=elbowPole??knee.subtract(hip);pole.subtractInPlace(direction.scale(Vector3.Dot(pole,direction)));
    if(pole.lengthSquared()<1e-8)pole=Vector3.Cross(direction,new Vector3(1,0,0));
    pole.normalize();
    const along=(a*a+length*length-b*b)/(2*length),bend=Math.sqrt(Math.max(0,a*a-along*along));
    const wanted=hip.add(direction.scale(along)).addInPlace(pole.scale(bend));
    this.aim(leg.upper,knee.subtract(hip),wanted.subtract(hip));
    const current=this.point(leg.knee);
    this.aim(leg.knee,this.point(leg.paw).subtract(current),target.subtract(current));
    this.remember(leg.paw);
    orientation.multiply(Matrix.Invert(leg.paw.parent!.computeWorldMatrix(true))).decompose(undefined,leg.paw.rotationQuaternion!);
    leg.paw.computeWorldMatrix(true);
  }

  private apply():void{
    this.contacts=[];
    if(!this.anchor.isEnabled()||!this.target||!this.world)return;
    if(this.wag>.001){
      const phase=(this.time/this.tail.getLength())%1;
      for(const {target,animation} of this.tailTracks){
        this.remember(target);
        Quaternion.SlerpToRef(target.rotationQuaternion,animation.evaluate(this.tail.from+(this.tail.to-this.tail.from)*phase),this.wag,target.rotationQuaternion);
      }
    }
    if(this.barkMouth>.001){
      this.remember(this.jaw);
      Quaternion.SlerpToRef(this.jaw.rotationQuaternion!,this.openJaw,this.barkMouth,this.jaw.rotationQuaternion!);
    }
    if(this.climb){this.applyClimb(this.climb);return;}
    if(Math.abs(this.bend)>.001){
      for(const [node,weight] of [[this.chest,.65],[this.neck,.35]] as const){
        const axis=Vector3.TransformNormal(Vector3.Up(),Matrix.Invert(node.computeWorldMatrix(true))).normalize();
        this.rotate(node,axis,this.bend*weight);
      }
    }
    if(this.chase>.001){
      const inverse=Matrix.Invert(this.neck.computeWorldMatrix(true));
      // The chase turns from world +Z toward +X. Cross those directions in
      // joint space so the glTF root's reflection also flips the rotation axis.
      const forward=Vector3.TransformNormal(Vector3.Forward(),inverse);
      const right=Vector3.TransformNormal(Vector3.Right(),inverse);
      this.rotate(this.neck,Vector3.Cross(forward,right).normalize(),.65*this.chase);
    }
    if(this.weight<.001)return;
    const front=this.front.map(leg=>({leg,wrist:this.point(leg.paw),toe:this.point(leg.toe),orientation:leg.paw.getWorldMatrix().clone()}));
    const hind=this.hind.map(leg=>({leg,point:this.point(leg.paw),orientation:leg.paw.getWorldMatrix().clone()}));
    const forward=new Vector3(Math.sin(this.anchor.rotation.y),0,Math.cos(this.anchor.rotation.y));
    const inverse=Matrix.Invert(this.pelvis.computeWorldMatrix(true));
    const axis=Vector3.Cross(Vector3.TransformNormal(forward,inverse),Vector3.TransformNormal(Vector3.Up(),inverse)).normalize();
    this.rotate(this.pelvis,axis,1.05*this.weight);
    // Back paws stay where they were planted while the body rises.
    for(const {leg,point,orientation} of hind){
      const support=this.world.ground(point.x-this.offset.x,point.z-this.offset.z,this.anchor.position.y+1,2,.04);
      if(support)point.y=support.height+.045;
      this.solve(leg,point,orientation);
      this.contacts.push({name:leg.paw.name,error:Vector3.Distance(this.point(leg.paw),point)});
    }
    const player=new Vector3(this.target.x+this.offset.x,this.target.y,this.target.z+this.offset.z);
    const outward=this.anchor.position.subtract(player);outward.y=0;outward.normalize();
    const side=new Vector3(outward.z,0,-outward.x);
    for(const {leg,wrist,toe,orientation} of front){
      // Read handedness from the skinned shoulders, including the glTF root's reflection.
      const hip=this.point(leg.upper),hand=Math.sign(Vector3.Dot(hip.subtract(this.anchor.position),side));
      const contact=player.add(outward.scale(.36)).addInPlace(side.scale(hand*.17));
      contact.y=player.y+1.45;
      // Solve to the carpus and rotate the paw as a unit. This preserves the
      // authored angles of the metacarpus, toes and claws under load.
      const restAxis=toe.subtract(wrist),pawLength=restAxis.length();
      const supportedAxis=outward.scale(-.88).addInPlaceFromFloats(0,-.48,0).normalize();
      const axis=Vector3.Lerp(restAxis.normalize(),supportedAxis,this.weight).normalize();
      const tip=Vector3.Lerp(toe,contact,this.weight),wristGoal=tip.subtract(axis.scale(pawLength));
      const restPole=this.point(leg.knee).subtract(hip).normalize();
      const elbow=Vector3.Lerp(restPole,outward.add(Vector3.Down()).addInPlace(side.scale(hand*.12)),this.weight);
      this.solve(leg,wristGoal,orientation,elbow);
      this.aim(leg.paw,this.point(leg.toe).subtract(this.point(leg.paw)),axis);
      this.contacts.push({name:leg.toe.name,error:Vector3.Distance(this.point(leg.toe),tip)});
    }
  }

  private applyClimb(c:DogClimb){
    const t=c.phase,forward=new Vector3(c.dx,0,c.dz),side=new Vector3(c.dz,0,-c.dx);
    const edge=new Vector3(c.edge.x+this.offset.x,c.edge.y+.05,c.edge.z+this.offset.z);
    for(const [i,leg] of [...this.front,...this.hind].entries()){
      const front=i<2,toe=front?this.front[i].toe:leg.paw;
      const hip=this.point(leg.upper),paw=this.point(leg.paw),tip=this.point(toe);
      const hand=Math.sign(Vector3.Dot(hip.subtract(this.anchor.position),side));
      const from=[.14,.28,.48,.62][i],until=[.36,.50,.70,.84][i];
      const reach=climbEase(t,from,until);
      if(!reach)continue;
      const release=climbEase(t,front?.65:.88,front?.98:1);
      const grip=edge.add(side.scale(hand*.18)).addInPlace(forward.scale(front?.31:.17));
      const target=Vector3.Lerp(tip,grip,reach*(1-release));
      target.y+=Math.sin(reach*Math.PI)*(front?.15:.24)*(1-release);
      const footAxis=tip.subtract(paw);
      const orientation=leg.paw.computeWorldMatrix(true).clone();
      this.solve(leg,target.subtract(footAxis),orientation);
      this.contacts.push({name:toe.name,error:Vector3.Distance(this.point(toe),target)});
    }
  }

  get rearing():boolean{return this.weight>.001;}
  get status(){return {weight:this.weight,wag:this.wag,contacts:this.contacts};}
  dispose():void{this.restore();this.scene.onBeforeAnimationsObservable.remove(this.before);this.scene.onAfterAnimationsObservable.remove(this.after);}
}
