import { Matrix, Quaternion, TransformNode, Vector3, type Observer, type Scene } from '@babylonjs/core';

type Chain={upper:TransformNode;middle:TransformNode;end:TransformNode};
type Leg=Chain & {toe:TransformNode;soleUp:Vector3};
type Arm=Chain & {index:TransformNode;little:TransformNode;middleFinger:TransformNode};
type Key=readonly [time:number,side:number,height:number,forward:number];
const ramp=(t:number,a:number,b:number)=>{const u=Math.max(0,Math.min(1,(t-a)/(b-a)));return u*u*(3-2*u);};

// Distances from the animated saddle socket, in world units at the authored horse scale.
// Plant, push, vault with weight on the hands, then lower into the seat.
const pelvisPath:Key[]=[
  [0,1.64,-2.12,-.12],[.18,1.66,-2.12,-.15],[.29,1.69,-2.38,-.23],
  [.39,1.57,-1.64,-.25],[.54,1.02,.04,-.32],[.66,.63,1.07,-.38],
  [.74,.36,1.19,-.39],[.85,.10,.73,-.28],[1,0,.36,-.12]
];
const insideBoot:Key[]=[
  [0,1.65,-3.76,.13],[.38,1.65,-3.76,.13],[.52,1.44,-2.00,.10],
  [.67,1.04,-.72,.04],[.78,.92,-.58,.04],[1,.87,-1.04,.08]
];
const swingingBoot:Key[]=[
  [0,1.81,-3.76,-.47],[.30,1.81,-3.76,-.47],[.41,1.77,-2.96,-.75],
  [.55,1.48,-1.06,-1.39],[.66,.94,.48,-1.70],[.755,.03,.82,-1.76],
  [.84,-.78,.53,-1.48],[.91,-1.05,-.37,-.80],[1,-.87,-1.04,.08]
];

function sample(keys:Key[],t:number,side:number){
  let i=0;while(i<keys.length-2&&t>keys[i+1][0])i++;
  const a=keys[i],b=keys[i+1],prev=keys[Math.max(0,i-1)],next=keys[Math.min(keys.length-1,i+2)];
  const span=b[0]-a[0],u=Math.max(0,Math.min(1,(t-a[0])/span)),u2=u*u,u3=u2*u;
  const axis=(j:1|2|3)=>{
    const tangent=(m:number,n:number)=>m*n>0?2*m*n/(m+n):0;
    const slope=(b[j]-a[j])/span;
    const da=i===0?0:span*tangent((a[j]-prev[j])/(a[0]-prev[0]),slope);
    const db=i===keys.length-2?0:span*tangent(slope,(next[j]-b[j])/(next[0]-b[0]));
    return (2*u3-3*u2+1)*a[j]+(u3-2*u2+u)*da+(-2*u3+3*u2)*b[j]+(u3-u2)*db;
  };
  return new Vector3(side*axis(1),axis(2),axis(3));
}
const point=(n:TransformNode)=>n.computeWorldMatrix(true).getTranslation();

/** Procedural bareback mount, evaluated over Santi's current animation. */
export class SantiRiderPose {
  seat?:TransformNode;
  weight=0;
  jumpWeight=0;
  gait?:{bounce:number;lean:number};
  side=-1;
  footing?:Vector3;
  readonly pivot:TransformNode;
  private readonly hips?:TransformNode;
  private readonly spine?:TransformNode;
  private readonly legs:Leg[]=[];
  private readonly arms:Arm[]=[];
  private readonly rotations=new Map<TransformNode,Quaternion>();
  private applied=false;
  private readonly before:Observer<Scene>;

  constructor(scene:Scene,private readonly player:TransformNode,nodes:readonly TransformNode[]){
    this.pivot=new TransformNode('santi-montura',scene);this.pivot.parent=player;
    this.pivot.rotationQuaternion=Quaternion.Identity();
    const find=(name:string)=>nodes.find(n=>n.name==='mixamorig:'+name);
    this.hips=find('Hips');this.spine=find('Spine1');
    for(const side of ['Left','Right']){
      const chain=(a:string,b:string,c:string):Chain|undefined=>{
        const upper=find(side+a),middle=find(side+b),end=find(side+c);
        if(upper?.rotationQuaternion&&middle?.rotationQuaternion&&end?.rotationQuaternion)return {upper,middle,end};
      };
      const leg=chain('UpLeg','Leg','Foot'),toe=find(side+'ToeBase');
      if(leg&&toe)this.legs.push({...leg,toe,soleUp:Vector3.TransformNormal(Vector3.Up(),Matrix.Invert(leg.end.computeWorldMatrix(true))).normalize()});
      const arm=chain('Arm','ForeArm','Hand');
      const index=find(side+'HandIndex1'),little=find(side+'HandPinky1'),middleFinger=find(side+'HandMiddle2');
      if(arm&&index&&little&&middleFinger)this.arms.push({...arm,index,little,middleFinger});
    }
    for(const c of [...this.legs,...this.arms]){
      this.rotations.set(c.upper,Quaternion.Identity());this.rotations.set(c.middle,Quaternion.Identity());
    }
    for(const leg of this.legs)this.rotations.set(leg.end,Quaternion.Identity());
    for(const arm of this.arms)this.rotations.set(arm.end,Quaternion.Identity());
    if(this.spine?.rotationQuaternion)this.rotations.set(this.spine,Quaternion.Identity());
    this.before=scene.onBeforeAnimationsObservable.add(()=>this.restore());
  }
  private restore(){
    if(!this.applied)return;
    for(const [node,q] of this.rotations)node.rotationQuaternion!.copyFrom(q);
    this.pivot.position.setAll(0);this.pivot.rotationQuaternion!.copyFromFloats(0,0,0,1);this.applied=false;
  }

  private aim(node:TransformNode,from:Vector3,to:Vector3,weight:number){
    const inverse=Matrix.Invert(node.computeWorldMatrix(true));
    const a=Vector3.TransformNormal(from,inverse).normalize(),b=Vector3.TransformNormal(to,inverse).normalize();
    if(Vector3.Dot(a,b)>.99999)return;
    const delta=Quaternion.FromUnitVectorsToRef(a,b,Quaternion.Identity());
    node.rotationQuaternion!.multiplyInPlace(weight===1?delta:Quaternion.Slerp(Quaternion.Identity(),delta,weight));
  }
  private reach(c:Chain,target:Vector3,pole:Vector3,weight:number){
    const start=point(c.upper),mid=point(c.middle),end=point(c.end);
    const a=Vector3.Distance(mid,start),b=Vector3.Distance(end,mid),line=target.subtract(start);
    const d=Math.max(Math.abs(a-b)+.002,Math.min(a+b-.002,line.length()));
    line.normalize();pole.subtractInPlace(line.scale(Vector3.Dot(line,pole))).normalize();
    const along=(a*a+d*d-b*b)/(2*d);
    const radius=Math.sqrt(Math.max(0,a*a-along*along));
    const knee=line.scale(along).addInPlace(pole.scale(radius));
    this.aim(c.upper,mid.subtract(start),knee,weight);
    const moved=point(c.middle);
    this.aim(c.middle,point(c.end).subtract(moved),start.add(line.scale(d)).subtract(moved),weight);
  }
  apply(){
    if(!this.seat||!this.hips||this.legs.length!==2||this.weight<=0)return;
    this.restore();
    for(const [node,q] of this.rotations)q.copyFrom(node.rotationQuaternion!);
    this.applied=true;
    const t=this.weight,side=this.side,blend=ramp(t,0,.19);
    const swing=ramp(t,.31,.59)*(1-ramp(t,.81,1));
    const parent=this.player.computeWorldMatrix(true),inverse=Matrix.Invert(parent);
    const seat=this.seat.computeWorldMatrix(true);
    const forward=Vector3.TransformNormal(Vector3.Forward(),seat).normalize();
    const up=Vector3.TransformNormal(Vector3.Up(),seat).normalize();
    const right=Vector3.Cross(up,forward).normalize();
    const inFrame=(v:Vector3)=>right.scale(v.x).addInPlace(up.scale(v.y)).addInPlace(forward.scale(v.z));
    const socket=seat.getTranslation(),at=(v:Vector3)=>socket.add(inFrame(v));
    // Keep both soles at the actual entry point while the horse shifts under the hands.
    const entryOffset=t<.60&&this.footing?this.footing.subtract(at(new Vector3(side*1.64,-4.04,-.12))):null;
    const fromGround=(v:Vector3,release:number)=>{
      const target=at(v);
      return entryOffset?target.addInPlace(entryOffset.scale(1-ramp(t,release,.60))):target;
    };
    const worldAxes=Matrix.Identity();Matrix.FromXYZAxesToRef(right,up,forward,worldAxes);
    const horseRotation=Quaternion.FromRotationMatrix(worldAxes.multiply(inverse).getRotationMatrix());
    // The idle animation stands with one hip forward. Square the pelvis to the horse first.
    const across=Vector3.TransformNormal(point(this.legs[1].upper).subtract(point(this.legs[0].upper)),inverse);
    const untwist=Math.atan2(across.z,across.x);
    const facing=-side*1.18*(1-ramp(t,.38,.82));
    const brace=ramp(t,.04,.26)*(1-ramp(t,.74,.98));
    const vault=ramp(t,.34,.62)*(1-ramp(t,.72,.96));
    const lean=t===1?(this.gait?.lean??0):0,bounce=t===1?(this.gait?.bounce??0):0;
    const body=horseRotation.multiply(Quaternion.RotationYawPitchRoll(
      untwist+facing,.075+.055*brace+1.02*vault+.63*this.jumpWeight+lean,side*(.035*brace+.20*vault)));
    Quaternion.SlerpToRef(Quaternion.Identity(),body,blend,this.pivot.rotationQuaternion!);
    const pelvis=sample(pelvisPath,t,side);
    pelvis.y+=.22*this.jumpWeight+bounce;pelvis.z+=.14*this.jumpWeight+lean*.15;
    const targetHip=fromGround(pelvis,.28);
    const shift=Vector3.TransformNormal(targetHip.subtract(point(this.hips)),inverse);
    this.pivot.position.copyFrom(shift).scaleInPlace(blend);
    if(this.spine?.rotationQuaternion&&this.arms.length===2){
      const across=point(this.arms[1].upper).subtract(point(this.arms[0].upper));
      across.subtractInPlace(up.scale(Vector3.Dot(across,up)));
      const shoulderLine=right.scale(Math.cos(facing)).subtractInPlace(forward.scale(Math.sin(facing)));
      this.aim(this.spine,across,shoulderLine,blend);
    }
    for(const [index,leg] of this.legs.entries()){
      const sign=index===0?-1:1,outside=sign!==side;
      const ankle=fromGround(sample(outside?swingingBoot:insideBoot,t,side),outside?.30:.38);
      const kneeSide=sign*.78*Math.cos(facing)+Math.sin(facing);
      const pole=inFrame(new Vector3(kneeSide+(outside?side*.88*swing:0),
        .1-(outside?.27:0)*swing,1));
      this.reach(leg,ankle,pole,blend);
      const shoe=inFrame(new Vector3(Math.sin(facing)+sign*.065,-.50+(outside?.48:0)*swing,Math.cos(facing))).normalize();
      this.aim(leg.end,point(leg.toe).subtract(point(leg.end)),shoe,blend);
      const toe=point(leg.toe).subtract(point(leg.end)).normalize();
      const normal=Vector3.TransformNormal(leg.soleUp,leg.end.computeWorldMatrix(true));
      const plane=(v:Vector3)=>v.subtract(toe.scale(Vector3.Dot(v,toe))).normalize();
      this.aim(leg.end,plane(normal),plane(up),blend*(outside?1-.75*swing:1));
    }
    for(const [index,arm] of this.arms.entries()){
      const sign=index===0?-1:1,nearHand=sign===side;
      const gather=nearHand?ramp(t,.71,.98):ramp(t,.48,.91);
      const lift=ramp(t,.31,.49);
      const grip=nearHand?new Vector3(side*(.80-.32*lift),-.53+.64*lift,.69):
        new Vector3(side*(.85-.17*lift),-.60+.46*lift,-.48);
      const rein=new Vector3(sign*.29,.53-.06*this.jumpWeight-lean*.11,.72+.49*this.jumpWeight+lean*.43);
      const hand=at(Vector3.Lerp(grip,rein,gather));
      const elbow=inFrame(new Vector3(sign*Math.cos(facing)-.45*Math.sin(facing),-.62+.27*brace,
        -sign*Math.sin(facing)-.70*Math.cos(facing)));
      const reach=ramp(t,nearHand?0:.05,nearHand?.22:.27);
      this.reach(arm,hand,elbow,reach);
      const palm=reach*(1-ramp(t,.72,.98));
      if(palm>0){
        const fingers=inFrame(new Vector3(-side*.70,-.19,nearHand?.78:.52)).normalize();
        this.aim(arm.end,point(arm.middleFinger).subtract(point(arm.end)),fingers,palm);
        const axis=point(arm.middleFinger).subtract(point(arm.end)).normalize();
        const knuckles=point(arm.index).subtract(point(arm.little));
        knuckles.subtractInPlace(axis.scale(Vector3.Dot(axis,knuckles)));
        this.aim(arm.end,knuckles,Vector3.Cross(up,axis).scale(-sign),palm);
      }
    }
  }
  dispose(){this.restore();this.pivot.getScene().onBeforeAnimationsObservable.remove(this.before);this.pivot.dispose(true);}
}
