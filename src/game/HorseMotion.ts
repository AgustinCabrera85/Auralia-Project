import { Matrix, Quaternion, TransformNode, Vector3, type AnimationGroup } from '@babylonjs/core';
import type { TraversalWorld } from './CharacterTraversalController';

const position=(node:TransformNode)=>node.computeWorldMatrix(true).getTranslation();
const smooth=(x:number)=>{const t=Math.max(0,Math.min(1,x));return t*t*(3-2*t);};
// Position of the middle joint of two rigid links in the chosen bend plane.
function bendJoint(start:Vector3,end:Vector3,a:number,b:number,pole:Vector3){
  const axis=end.subtract(start),distance=axis.length();
  axis.normalize();
  const span=Math.max(Math.abs(a-b)+.0001,Math.min(a+b-.0001,distance));
  const along=(span*span+a*a-b*b)/(2*span);
  const bend=pole.subtract(axis.scale(Vector3.Dot(pole,axis))).normalize();
  return start.add(axis.scale(along)).add(bend.scale(Math.sqrt(Math.max(0,a*a-along*along))));
}
const neckNames=['Cuello_1','Cuello_2','Nuca','Cabeza','Hocico'];
// One full left/right cycle in the walking reference, in seconds.
export const horseWalkCycle=1.57;
export const horseWalkSpeed=3.73/horseWalkCycle; // planted hoof travel per cycle in world units
const strideAngles:Record<string,readonly [trot:number,gallop:number,lag:number]>={
  Cuerpo:[.009,.016,0],Pecho:[.007,.012,.14],Cuello_1:[.040,.055,.34],Cabeza:[-.025,-.028,.67]
};

export class HorseMotion {
  private readonly neck:TransformNode[];
  private readonly baseline=new Map<TransformNode,Quaternion>();
  private readonly translations=new Map<TransformNode,Vector3>();
  private readonly forelegs:TransformNode[][];
  private readonly shoulders:{position:Vector3;rotation:Quaternion}[];
  private readonly hindlegs:{leg:TransformNode[];hip:Vector3;rest:Quaternion[]}[];
  constructor(private readonly root:TransformNode,nodes:TransformNode[]){
    const named=(name:string)=>nodes.find(n=>n.name===name);
    this.neck=neckNames.map(named).filter((n):n is TransformNode=>!!n);
    this.forelegs=['Izq','Der'].map(side=>[0,1,2,3,4].map(i=>named('Ant_'+side+'_'+i)))
      .filter((leg):leg is TransformNode[]=>leg.every(n=>!!n));
    this.shoulders=this.forelegs.map(([node])=>({position:node.position.clone(),rotation:node.rotationQuaternion!.clone()}));
    this.hindlegs=['Izq','Der'].map(side=>[0,1,2,3,4].map(i=>named('Post_'+side+'_'+i)))
      .filter((leg):leg is TransformNode[]=>leg.every(n=>!!n?.rotationQuaternion))
      .map(leg=>({leg,hip:leg[0].position.clone(),rest:leg.map(n=>n.rotationQuaternion!.clone())}));
  }

  // Add a small pitch to the authored stride, with the poll following the chest.
  // Clone only edited tracks because Babylon instances can share their key arrays.
  shapeStride(group:AnimationGroup){
    const walk=group.name==='Paso',trot=group.name==='Trote',beats=walk||trot?2:1;
    for(const track of group.targetedAnimations){
      const node=track.target as TransformNode;
      if(!walk&&node.name==='Cuerpo'&&track.animation.targetProperty==='position'){
        const keys=track.animation.getKeys(),first=keys[0].frame,span=keys[keys.length-1].frame-first;
        const up=Vector3.TransformNormal(Vector3.Up(),Matrix.Invert(node.parent!.computeWorldMatrix(true)));
        track.animation=track.animation.clone();
        track.animation.setKeys(keys.map(key=>{
          const phase=(key.frame-first)/span;
          // Both diagonal pairs rebound in trot. At gallop the body floats
          // once, after the leading forefoot releases and the hind legs gather.
          const crest=trot?Math.cos((phase-.425)*4*Math.PI):Math.cos((phase-.86)*2*Math.PI);
          return {...key,value:key.value.add(up.scale((trot?.11:.15)*smooth((crest-.55)/.45)))};
        }));
      }
      if(track.animation.targetProperty!=='rotationQuaternion')continue;
      const quietNeck=walk&&neckNames.slice(0,4).includes(node.name);
      const angles=strideAngles[node.name];if(!angles&&!quietNeck)continue;
      const amplitude=angles?angles[trot||walk?0:1]*(walk?.4:1):0,lag=angles?.[2]??0;
      const local=this.root.computeWorldMatrix(true).multiply(Matrix.Invert(node.computeWorldMatrix(true)));
      const hinge=Vector3.Cross(Vector3.TransformNormal(Vector3.Down(),local),Vector3.TransformNormal(Vector3.Forward(),local)).normalize();
      const source=track.animation,keys=source.getKeys(),first=keys[0].frame,span=keys[keys.length-1].frame-first;
      if(!span)continue;
      const mean=keys[0].value.clone() as Quaternion;
      if(quietNeck)for(let i=1;i<keys.length-1;i++)Quaternion.SlerpToRef(mean,keys[i].value,1/(i+1),mean);
      track.animation=source.clone();
      track.animation.setKeys(keys.map(key=>{
        const phase=(key.frame-first)/span*Math.PI*2*beats;
        const pose=quietNeck?Quaternion.Slerp(mean,key.value,.58):key.value;
        return {...key,value:pose.multiply(Quaternion.RotationAxis(hinge,amplitude*Math.sin(phase-lag)))};
      }));
    }
  }

  restore(){
    for(const [node,q] of this.baseline)node.rotationQuaternion!.copyFrom(q);
    this.baseline.clear();
    for(const [node,p] of this.translations)node.position.copyFrom(p);
    this.translations.clear();
  }

  private aim(node:TransformNode,from:Vector3,to:Vector3,weight:number){
    const q=node.rotationQuaternion;if(!q)return;
    if(!this.baseline.has(node))this.baseline.set(node,q.clone());
    const inverse=Matrix.Invert(node.computeWorldMatrix(true));
    const local=(v:Vector3)=>Vector3.TransformNormal(v,inverse).normalize();
    const delta=Quaternion.FromUnitVectorsToRef(local(from),local(to),Quaternion.Identity());
    q.multiplyInPlace(Quaternion.Slerp(Quaternion.Identity(),delta,weight));
  }

  stand(world:TraversalWorld,lowered=0){
    const root=this.root.position,yaw=this.root.rotation.y,forward=new Vector3(Math.sin(yaw),0,Math.cos(yaw));
    for(const [side,leg] of this.forelegs.entries()){
      const [shoulder,elbow,knee,fetlock,hoof]=leg;
      const [top,arm,carpus,ankle,foot]=leg.map(position);
      const target=foot.add(forward.scale((side===0?.53:-.74)*lowered));
      const floor=world.navigationReady?.(target.x,target.z)===false?root.y:
        world.ground(target.x,target.z,root.y+2.5,5,.1)?.height??world.fallbackHeight(target.x,target.z);
      target.y=floor+.26+.10*Math.sin(Math.PI*lowered);
      // Retain the natural slope of the pastern and the angle of the hoof to the ground.
      const pastern=foot.subtract(ankle);
      const ankleTarget=target.subtract(pastern);
      const upper=Vector3.Distance(top,arm),column=Vector3.Distance(arm,carpus)+Vector3.Distance(carpus,ankle);
      const reach=ankleTarget.subtract(top),shortfall=reach.length()-upper-column;
      if(shortfall>0){
        // Let the lower-side scapula settle when a cambered bank is just
        // beyond full extension. Bone lengths and the hoof angle stay intact.
        const shift=reach.normalize().scale(Math.min(.55,shortfall+.001));
        this.translations.set(shoulder,shoulder.position.clone());
        shoulder.position.addInPlace(Vector3.TransformNormal(shift,Matrix.Invert(shoulder.parent!.getWorldMatrix())));
        top.addInPlace(shift);
      }
      // The upper arm swings back under the chest. The loaded carpus stays in
      // line with the forearm and cannon as the foot steps ahead or behind.
      const elbowTarget=bendJoint(top,ankleTarget,upper,column,forward.negate());
      this.aim(shoulder,position(elbow).subtract(top),elbowTarget.subtract(top),1);
      const shin=ankleTarget.subtract(position(elbow)).normalize();
      this.aim(elbow,position(knee).subtract(position(elbow)),shin,1);
      this.aim(knee,position(fetlock).subtract(position(knee)),shin,1);
      this.aim(fetlock,position(hoof).subtract(position(fetlock)),pastern,1);
    }
  }

  stride(trot:boolean,phase:number){
    const forward=this.root.forward.normalize();
    for(const [i,leg] of this.forelegs.entries()){
      const [shoulder,elbow,knee,fetlock,hoof]=leg;
      const [top,arm,carpus,ankle,foot]=leg.map(position);
      const upper=Vector3.Distance(top,arm),forearm=Vector3.Distance(arm,carpus),cannon=Vector3.Distance(carpus,ankle);
      if(!trot){
        // From toe-off to touchdown the hoof folds, passes the opposite leg,
        // then extends. The stance part keeps its original ground contact.
        const swing=((phase+.25+i*.5)%1)/.54;
        if(swing<1){
          const lift=Math.sin(Math.PI*swing)**2;
          const arc=this.root.up.scale(.24*lift).add(forward.scale(.32*lift*Math.sin(2*Math.PI*swing)));
          ankle.addInPlace(arc);foot.addInPlace(arc);
        }
      }
      const neutral=this.shoulders[i],q=shoulder.rotationQuaternion!;
      this.translations.set(shoulder,shoulder.position.clone());
      this.baseline.set(shoulder,q.clone());
      Vector3.LerpToRef(neutral.position,shoulder.position,trot?.38:.30,shoulder.position);
      Quaternion.SlerpToRef(neutral.rotation,q,trot?.42:.32,q);
      // Preserve the four-beat walk and the diagonal trot from the authored
      // hoof paths. Give the elbow and carpus the swing that the shoulder lost.
      const pivot=position(shoulder),armNow=position(elbow);
      if(Vector3.Distance(armNow,ankle)>forearm+cannon){
        const supported=bendJoint(pivot,ankle,upper,forearm+cannon,forward.negate());
        this.aim(shoulder,armNow.subtract(pivot),supported.subtract(pivot),1);
      }
      const armJoint=position(elbow);
      const kneeTarget=bendJoint(armJoint,ankle,forearm,cannon,forward);
      this.aim(elbow,position(knee).subtract(armJoint),kneeTarget.subtract(armJoint),1);
      const kneeJoint=position(knee);
      this.aim(knee,position(fetlock).subtract(kneeJoint),ankle.subtract(kneeJoint),1);
      this.aim(fetlock,position(hoof).subtract(position(fetlock)),foot.subtract(ankle),1);
    }
  }

  gallop(){
    const forward=this.root.forward.normalize(),down=this.root.up.negate().normalize();
    // At toe-off the hock trails the stifle. Even in the gathered phase the
    // shin and cannon still run down the leg rather than folding upside down.
    const downward=(axis:Vector3,minDrop:number)=>{
      const drop=Vector3.Dot(axis,down);
      if(drop>=minDrop)return axis;
      return axis.subtract(down.scale(drop)).normalize().scale(Math.sqrt(1-minDrop*minDrop)).add(down.scale(minDrop));
    };
    for(const {leg,hip,rest} of this.hindlegs){
      const [thigh,stifle,hock,fetlock,hoof]=leg;
      const [pelvis,knee,heel,ankle,foot]=leg.map(position);
      const femur=Vector3.Distance(pelvis,knee),tibia=Vector3.Distance(knee,heel),cannon=Vector3.Distance(heel,ankle);
      const pastern=foot.subtract(ankle);
      // Preserve the hoof path and timing. Solve from neutral joint frames so
      // the upside-down hock in the imported recovery keys contributes no twist.
      for(let i=0;i<4;i++){
        const q=leg[i].rotationQuaternion!;
        this.baseline.set(leg[i],q.clone());q.copyFrom(rest[i]);
      }
      this.translations.set(thigh,thigh.position.clone());
      Vector3.LerpToRef(hip,thigh.position,.30,thigh.position);
      const start=position(thigh),reach=ankle.subtract(start),distance=reach.length();
      // The femur and cannon track one another under load. As the hoof
      // gathers, the cannon swings further forward beneath the belly.
      const gather=smooth((2.9-distance)/1.15),offset=.95*gather;
      const pair=Math.hypot(femur+cannon*Math.cos(offset),cannon*Math.sin(offset));
      const bias=Math.atan2(cannon*Math.sin(offset),femur+cannon*Math.cos(offset));
      const maxBend=Math.min(1.78+bias,2.27-offset+bias);
      const shortest=Math.sqrt(pair*pair+tibia*tibia+2*pair*tibia*Math.cos(maxBend));
      const target=start.add(reach.scale(Math.max(shortest,Math.min(pair+tibia-.001,distance))/Math.max(.001,distance)));
      const axis=bendJoint(start,target,pair,tibia,forward).subtract(start).normalize();
      const normal=Vector3.Cross(reach,forward).normalize(),tangent=Vector3.Cross(normal,axis).normalize();
      const thighAxis=axis.scale(Math.cos(bias)).subtract(tangent.scale(Math.sin(bias)));
      const foldedCannon=axis.scale(Math.cos(offset-bias)).add(tangent.scale(Math.sin(offset-bias)));
      this.aim(thigh,position(stifle).subtract(start),thighAxis,1);
      const hockTarget=target.subtract(foldedCannon.scale(cannon)),kneeNow=position(stifle);
      const shinAxis=downward(hockTarget.subtract(kneeNow).normalize(),.22);
      const cannonAxis=downward(foldedCannon,.47);
      this.aim(stifle,position(hock).subtract(kneeNow),shinAxis,1);
      this.aim(hock,position(fetlock).subtract(position(hock)),cannonAxis,1);
      // Let the foot follow the cannon as it swings through. Importing its
      // inverted recovery rotation here would leave a kink above the hoof.
      let footAxis=pastern.normalize();
      const cosine=Vector3.Dot(cannonAxis,footAxis),maxFlex=.53;
      if(cosine<Math.cos(maxFlex)){
        const bend=footAxis.subtract(cannonAxis.scale(cosine)).normalize();
        footAxis=cannonAxis.scale(Math.cos(maxFlex)).add(bend.scale(Math.sin(maxFlex)));
      }
      this.aim(fetlock,position(hoof).subtract(position(fetlock)),footAxis,1);
    }
  }

  feed(seconds:number,world:TraversalWorld){
    const weight=smooth(seconds/1.65)*smooth((8-seconds)/1.65);
    this.stand(world,weight);
    if(weight<=0||this.neck.length!==5)return;
    const yaw=this.root.rotation.y,forward=new Vector3(Math.sin(yaw),0,Math.cos(yaw)),p=this.root.position;
    const floor=(x:number,z:number)=>world.navigationReady?.(x,z)===false?p.y:
      world.ground(x,z,p.y+2.5,5,.10)?.height??world.fallbackHeight(x,z);
    const neck=this.neck,base=position(neck[0]),joints=neck.map(position);
    const lengths=joints.slice(1).map((joint,i)=>Vector3.Distance(joint,joints[i]));
    // The lip extends approximately one head-to-muzzle segment beyond the muzzle joint.
    lengths[3]*=1.80;
    const sample=(reach:number)=>{
      const x=base.x+forward.x*reach,z=base.z+forward.z*reach;
      if(world.navigationReady?.(x,z)===false)return {height:p.y,drinking:false};
      const soil=floor(x,z);
      const water=world.waterLevel?.(x,z);
      const drinking=water!=null&&water>=soil+.025;
      return {height:drinking?water:soil,drinking};
    };
    // Keep the neck extended. Distribute the descent over the whole chain and
    // solve for the lip height at its actual reach on sloping banks.
    const offsets=[-.15,-.07,.015,.13];
    let reach=1.55,pitch=0,surface=sample(reach);
    for(let i=0;i<3;i++){
      surface=sample(reach);
      const bite=surface.drinking?.014*(1+Math.sin(seconds*4)):.075+.045*Math.sin(seconds*5.3);
      let low=.18,high=1.43;
      for(let j=0;j<11;j++){
        pitch=(low+high)/2;
        const drop=lengths.reduce((sum,length,k)=>sum+length*Math.sin(pitch+offsets[k]),0);
        if(base.y-drop>surface.height+bite)low=pitch;else high=pitch;
      }
      reach=lengths.reduce((sum,length,k)=>sum+length*Math.cos(pitch+offsets[k]),0);
    }
    const sway=surface.drinking?.012*Math.sin(seconds*2):.11*Math.sin(seconds*2.1);
    const direction=new Vector3(Math.sin(yaw+sway),0,Math.cos(yaw+sway));
    for(let i=0;i<4;i++){
      const angle=pitch+offsets[i],to=direction.scale(Math.cos(angle));to.y=-Math.sin(angle);
      this.aim(neck[i],position(neck[i+1]).subtract(position(neck[i])),to,weight);
    }
    if(!surface.drinking){
      const chew=.035*Math.sin(seconds*6.2);
      this.aim(neck[4],forward,forward.add(Vector3.Down().scale(chew)),weight);
    }
  }
}
