import { Matrix, Quaternion, Scene, TransformNode, Vector3, type Observer } from '@babylonjs/core';
import type { TraversalWorld } from './CharacterTraversalController';

type Leg={upper:TransformNode;knee:TransformNode;foot:TransformNode;clearance:number;restZ:number;up:Vector3;normal:Vector3;side:number;plant?:Vector3};
type Pose={node:TransformNode;rotation:Quaternion};

/** Small, visual-only two-bone IK. Physics and every probe share TraversalWorld.
 * Restore the NLA pose before each mixer pass, then fit supporting feet after
 * movement. Raised swing feet retain their lift; jumps/swimming never use IK. */
export class GroundFootPlacement {
  private legs:Leg[]=[];
  private poses:Pose[]=[];
  private before?:Observer<Scene>;
  private after?:Observer<Scene>;
  private world:TraversalWorld|null=null;
  private offset={x:0,z:0};
  private enabled=false;
  private influence=0;
  private dt=0;
  private pelvis=0;
  private lastPosition:Vector3|null=null;
  private report:{name:string;lift:number;targetY:number;actualY:number;error:number}[]=[];

  constructor(private scene:Scene,private anchor:TransformNode,
    private visual:TransformNode,nodes:readonly TransformNode[],
    // Optional fourth entry: -1 for the actor's left knee, +1 for its right.
    chains:readonly (readonly [string,string,string,number?])[],private maxAdjust:number,
    private readonly options:{manual?:boolean;plantRadius?:number;
      stride?:(index:number)=>{weight:number;along:number;lift:number;contact:number}|null}={}){
    anchor.computeWorldMatrix(true);
    for(const [a,b,c,side=0] of chains){
      const upper=nodes.find(n=>n.name===a),knee=nodes.find(n=>n.name===b),foot=nodes.find(n=>n.name===c);
      if(!upper||!knee||!foot)continue;
      foot.computeWorldMatrix(true);
      const clearance=foot.absolutePosition.y-anchor.absolutePosition.y;
      const up=Vector3.TransformNormal(Vector3.Up(),Matrix.Invert(foot.getWorldMatrix())).normalize();
      const restZ=Vector3.TransformCoordinates(foot.absolutePosition,Matrix.Invert(anchor.getWorldMatrix())).z;
      this.legs.push({upper,knee,foot,clearance,restZ,up,normal:Vector3.Up(),side});
    }
    if(!options.manual){
      this.before=scene.onBeforeAnimationsObservable.add(()=>this.restore());
      this.after=scene.onBeforeRenderObservable.add(()=>this.apply());
    }
  }

  update(dt:number,enabled:boolean,world:TraversalWorld,offset:{x:number;z:number}):void{
    this.dt=Math.min(.1,Math.max(0,dt));this.enabled=enabled;this.world=world;this.offset=offset;
    this.influence=enabled?Math.min(1,this.influence+this.dt/.18):0;
  }

  restore():void{
    for(const p of this.poses)p.node.rotationQuaternion!.copyFrom(p.rotation);
    this.poses=[];this.visual.position.y=0;
  }

  private remember(node:TransformNode):void{
    if(!this.poses.some(p=>p.node===node))
      this.poses.push({node,rotation:node.rotationQuaternion!.clone()});
  }

  private point(node:TransformNode):Vector3{
    node.computeWorldMatrix(true);return node.absolutePosition.clone();
  }

  /** Rotate in joint-local space, also valid below the GLB's negative-Z scale. */
  private aim(node:TransformNode,from:Vector3,to:Vector3):void{
    const inverse=Matrix.Invert(node.computeWorldMatrix(true));
    const a=Vector3.TransformNormal(from,inverse).normalize();
    const b=Vector3.TransformNormal(to,inverse).normalize();
    const dot=Math.max(-1,Math.min(1,Vector3.Dot(a,b)));
    if(dot>.999999)return;
    const axis=Vector3.Cross(a,b);
    if(axis.lengthSquared()<1e-10)return;
    this.remember(node);
    node.rotationQuaternion!.multiplyInPlace(Quaternion.RotationAxis(axis.normalize(),Math.acos(dot)));
    node.computeWorldMatrix(true);
  }

  private solve(leg:Leg,target:Vector3):void{
    const hip=this.point(leg.upper),knee=this.point(leg.knee),foot=this.point(leg.foot);
    const a=Vector3.Distance(hip,knee),b=Vector3.Distance(knee,foot);
    const direction=target.subtract(hip),distance=Math.max(.001,Math.min(a+b-.001,direction.length()));
    direction.normalize();
    // Take the bend from the sampled NLA leg before moving the ankle. Projecting
    // the knee directly against the new target collapses when a stride straightens.
    let pole=knee.subtract(hip);
    if(leg.side){
      const authored=foot.subtract(hip).normalize();
      pole.subtractInPlace(authored.scale(Vector3.Dot(pole,authored)));
    }
    pole.subtractInPlace(direction.scale(Vector3.Dot(pole,direction)));
    if(pole.lengthSquared()<1e-8){
      const reference=leg.side?
        Vector3.TransformNormal(new Vector3(0,0,1),this.anchor.getWorldMatrix()):new Vector3(1,0,0);
      pole=leg.side?reference.subtractInPlace(direction.scale(Vector3.Dot(reference,direction))):
        Vector3.Cross(direction,reference);
    }
    pole.normalize();
    const along=(a*a+distance*distance-b*b)/(2*distance);
    const bend=Math.sqrt(Math.max(0,a*a-along*along));
    if(leg.side&&bend>.001){
      // When an animated leg straightens, its instantaneous bend plane can
      // point across the body. Clamp only its sideways component and retain
      // the authored forward/backward bend direction through the gait.
      const local=Matrix.Invert(this.anchor.computeWorldMatrix(true));
      const hipX=Vector3.TransformCoordinates(hip,local).x;
      const footX=Vector3.TransformCoordinates(target,local).x;
      const limit=leg.side<0?Math.max(hipX,footX)+.035:Math.min(hipX,footX)-.035;
      const outward=Vector3.TransformNormal(new Vector3(leg.side,0,0),this.anchor.getWorldMatrix());
      outward.subtractInPlace(direction.scale(Vector3.Dot(outward,direction)));
      if(outward.lengthSquared()>1e-8){
        outward.normalize();
        const baseX=Vector3.TransformCoordinates(hip.add(direction.scale(along)),local).x;
        const outwardX=Vector3.TransformNormal(outward,local).x;
        if(Math.abs(outwardX)>1e-8){
          const required=Math.max(-1,Math.min(1,(limit-baseX)/(bend*outwardX)));
          const current=Vector3.Dot(pole,outward);
          if(current<required){
            let tangent=pole.subtract(outward.scale(current));
            if(tangent.lengthSquared()<1e-8){
              tangent=Vector3.TransformNormal(new Vector3(0,0,1),this.anchor.getWorldMatrix());
              tangent.subtractInPlace(direction.scale(Vector3.Dot(tangent,direction)));
              tangent.subtractInPlace(outward.scale(Vector3.Dot(tangent,outward)));
              if(tangent.lengthSquared()<1e-8)tangent=Vector3.Cross(direction,outward);
            }
            tangent.normalize();
            pole=outward.scale(required).addInPlace(tangent.scale(Math.sqrt(1-required*required)));
          }
        }
      }
    }
    const wantedKnee=hip.add(direction.scale(along)).addInPlace(pole.scale(bend));
    // Preserve the ankle's authored world orientation while changing the leg.
    const orientation=leg.foot.getWorldMatrix().clone();
    this.aim(leg.upper,knee.subtract(hip),wantedKnee.subtract(hip));
    const newKnee=this.point(leg.knee),newFoot=this.point(leg.foot);
    this.aim(leg.knee,newFoot.subtract(newKnee),target.subtract(newKnee));
    // Restore the whole ankle frame against its new parent in one operation.
    // Two successive axis alignments undo each other and introduce toe-in.
    const parent=leg.foot.parent as TransformNode;
    const local=orientation.multiply(Matrix.Invert(parent.computeWorldMatrix(true)));
    this.remember(leg.foot);
    local.decompose(undefined,leg.foot.rotationQuaternion!);
    leg.foot.computeWorldMatrix(true);
  }

  apply():void{
    this.report=[];
    if(!this.enabled||!this.world||!this.anchor.isEnabled()){
      this.pelvis=0;
      if(this.options.plantRadius)this.clearSupport();
      return;
    }
    const origin=this.point(this.anchor);
    if(this.lastPosition&&Vector3.DistanceSquared(origin,this.lastPosition)>100)this.clearSupport();
    this.lastPosition=origin.clone();
    const inverse=Matrix.Invert(this.anchor.getWorldMatrix());
    const forward=Vector3.TransformNormal(Vector3.Forward(),this.anchor.getWorldMatrix()).normalize();
    const samples=this.legs.map(leg=>{
      const p=this.point(leg.foot),local=Vector3.TransformCoordinates(p,inverse);
      return {leg,p,local,height:local.y-leg.clearance};
    });
    const base=Math.min(...samples.map(s=>s.height));
    const targets=samples.flatMap((s,index)=>{
      let lift=Math.max(0,s.height-base);
      const target=s.p.clone(),radiusLimit=this.options.plantRadius;
      const stride=this.options.stride?.(index);
      if(stride){
        const dz=(s.leg.restZ+stride.along-s.local.z)*stride.weight;
        target.addInPlace(forward.scale(dz));
        // Flex a little more on the uphill swing. World-space probes below
        // place the supporting paws independently on cambers and slope changes.
        const swingLift=stride.lift*(1+Math.abs(forward.y)*.5);
        lift+=(swingLift-lift)*stride.weight;
      }
      if(radiusLimit){
        // Keep the support ankle at its contact point while the body advances.
        // Release progressively on toe-off and limit extension on long strides.
        const contact=stride?stride.contact:Math.max(0,1-lift/(this.maxAdjust*.35));
        if(contact===0)s.leg.plant=undefined;
        else if(!s.leg.plant && (stride?contact>.6:lift<this.maxAdjust*.08))s.leg.plant=target.clone();
        const plant=s.leg.plant;
        if(plant){
          const dx=plant.x-target.x,dz=plant.z-target.z;
          const ratio=Math.min(1,radiusLimit/(Math.hypot(dx,dz)||1));
          plant.x=target.x+dx*ratio;plant.z=target.z+dz*ratio;
          target.x+=dx*ratio*contact*this.influence;target.z+=dz*ratio*contact*this.influence;
        }
      }
      const hit=this.world!.ground(target.x-this.offset.x,target.z-this.offset.z,
        origin.y+this.maxAdjust+1,2+this.maxAdjust*2,.045);
      const supportY=this.options.stride?target.y-s.leg.clearance-s.height:origin.y;
      if(!hit||hit.normalY<.45||Math.abs(hit.height-supportY)>this.maxAdjust*2){s.leg.plant=undefined;return [];}
      const radius=this.maxAdjust*.45;
      const hx=this.world!.ground(target.x-this.offset.x+radius,target.z-this.offset.z,origin.y+this.maxAdjust+1,2+this.maxAdjust*2,.02);
      const hz=this.world!.ground(target.x-this.offset.x,target.z-this.offset.z+radius,origin.y+this.maxAdjust+1,2+this.maxAdjust*2,.02);
      const normal=hx&&hz?new Vector3(-(hx.height-hit.height)/radius,1,-(hz.height-hit.height)/radius).normalize():Vector3.Up();
      // A step edge is not a surface normal: preserve the foot's last sane tilt.
      if(normal.y>.65)Vector3.LerpToRef(s.leg.normal,normal,1-Math.exp(-this.dt*15),s.leg.normal);
      const y=hit.height+s.leg.clearance+.018+lift;
      return [{...s,target,lift,y,delta:y-s.p.y}];
    });
    if(!targets.length){this.pelvis=0;return;}
    // Lower the pelvis toward the lower support; IK bends the other leg(s).
    const desired=this.influence*Math.max(-this.maxAdjust,
      Math.min(this.maxAdjust*.5,Math.min(...targets.map(t=>t.delta))));
    this.pelvis+=(desired-this.pelvis)*(1-Math.exp(-this.dt*18));
    this.visual.position.y=this.pelvis;this.visual.computeWorldMatrix(true);
    for(const t of targets){
      const p=this.point(t.leg.foot);
      const y=p.y+this.influence*Math.max(-this.maxAdjust,Math.min(this.maxAdjust,t.y-p.y));
      const horizontal=this.options.plantRadius?t.target:p;
      this.solve(t.leg,new Vector3(horizontal.x,y,horizontal.z));
      const planted=this.influence*Math.max(0,1-t.lift/(this.maxAdjust*.65));
      const up=Vector3.TransformNormal(t.leg.up,t.leg.foot.computeWorldMatrix(true)).normalize();
      this.aim(t.leg.foot,up,Vector3.Lerp(up,t.leg.normal,planted).normalize());
      const actual=this.point(t.leg.foot).y;
      this.report.push({name:t.leg.foot.name,lift:t.lift,targetY:t.y,actualY:actual,error:actual-t.y});
    }
  }

  get status(){return {enabled:this.enabled,pelvis:this.pelvis,feet:this.report};}
  clearSupport():void{
    this.pelvis=0;this.lastPosition=null;
    for(const leg of this.legs){leg.plant=undefined;leg.normal.copyFromFloats(0,1,0);}
  }
  dispose():void{
    this.restore();
    if(this.before)this.scene.onBeforeAnimationsObservable.remove(this.before);
    if(this.after)this.scene.onBeforeRenderObservable.remove(this.after);
  }
}
