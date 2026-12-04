import {Color3,Light,Matrix,Mesh,MeshBuilder,PBRMaterial,PointLight,Quaternion,Scene,StandardMaterial,TransformNode,Vector3,type Observer} from '@babylonjs/core';
import {CARRIED_LIGHT_RANGE,registerGroundLantern} from '../world/materials/OutdoorGroundLight';
import {PALACE_LIGHT_LAYER,PALACE_ACTOR_LAYER} from '../world/palace/PalaceLightLayers';

type JointPose={
  node:TransformNode;base:Quaternion;rotation:Quaternion;
  axes?:{length:Vector3;palm:Vector3};
};
// Santi's hand space is in rig units. +Y runs toward the knuckles, +Z into the palm.
const BAIL_CONTACT=new Vector3(0,5.05,1.0);
const ACROSS_KNUCKLES=new Vector3(1,.17,0);
const BAIL_RADIUS=.10;
const fingerCurls={
  Index:[56,82,48],Middle:[65,87,48],Ring:[71,83,45],Pinky:[38,77,58]
} as const;

/** The bail hangs from the animated fingers. The body stays upright through
 * the walk cycle. Dimensions are in world units. */
export class CarriedLantern{
  readonly light:PointLight;
  readonly palaceLight:PointLight;
  private readonly root:TransformNode;
  private readonly joints:JointPose[]=[];
  private readonly inverse=Matrix.Identity();
  private readonly local=Matrix.Identity();
  private readonly x=new Vector3();
  private readonly y=new Vector3();
  private readonly z=new Vector3();
  private posed=false;
  private readonly before:Observer<Scene>;
  private readonly after:Observer<Scene>;
  constructor(private readonly scene:Scene,private readonly hand:TransformNode,private readonly actor:TransformNode,
    canReachForward:()=>boolean){
    const aim=(node:TransformNode,length:Vector3,palm:Vector3)=>{
      this.joints.push({node,base:Quaternion.Identity(),rotation:Quaternion.Identity(),axes:{length,palm}});
    };
    // Local +Y sets the reach and +Z sets the roll. Leave about 55 degrees
    // of the palm-down turn to the wrist.
    const forearm=hand.parent,upper=forearm?.parent;
    if(upper instanceof TransformNode&&forearm instanceof TransformNode&&
      upper.rotationQuaternion&&forearm.rotationQuaternion&&hand.rotationQuaternion){
      aim(upper,new Vector3(.20,-.79,.58),new Vector3(-1,0,0));
      aim(forearm,new Vector3(-.04,.10,1),new Vector3(-1,-.70,0));
      aim(hand,new Vector3(0,-.05,1),new Vector3(0,-1,0));
    }
    const fingers=new Map(hand.getChildTransformNodes().map(node=>[node.name,node]));
    const curl=(finger:string,index:number,pitch:number,yaw=0,roll=0)=>{
      const node=fingers.get(`mixamorig:RightHand${finger}${index}`);
      const rad=Math.PI/180;
      if(node?.rotationQuaternion)this.joints.push({node,base:Quaternion.Identity(),
        rotation:Quaternion.FromEulerAngles(pitch*rad,yaw*rad,roll*rad)});
    };
    for(const [finger,angles] of Object.entries(fingerCurls))
      angles.forEach((angle,i)=>curl(finger,i+1,angle));
    curl('Thumb',1,29,-5,-38);
    curl('Thumb',2,28,-17,35);
    curl('Thumb',3,22,-15,50);
    this.root=new TransformNode('santi:linterna',scene);
    const brass=new PBRMaterial('santi:linterna-laton',scene);
    brass.albedoColor=Color3.FromHexString('#ac804c');brass.metallic=.6;brass.roughness=.48;
    const frame:Mesh[]=[];
    const tier=(y:number,bottom:number,top:number,height:number)=>{
      const mesh=MeshBuilder.CreateCylinder('tier',{diameterBottom:bottom,diameterTop:top,height,tessellation:6},scene);
      mesh.position.y=y;frame.push(mesh);
    };
    tier(-.56,.23,.34,.085);tier(-.25,.37,.21,.12);tier(-.176,.16,.08,.055);
    const bail=MeshBuilder.CreateTorus('bail',{diameter:2*BAIL_RADIUS,thickness:.026,tessellation:24},scene);
    bail.rotation.x=Math.PI/2;bail.scaling.x=1.14;bail.position.y=-BAIL_RADIUS;frame.push(bail);
    for(let i=0;i<6;i++){
      const bar=MeshBuilder.CreateCylinder('bar',{diameter:.022,height:.27,tessellation:5},scene);
      bar.position.set(.141*Math.sin(i*Math.PI/3),-.405,.141*Math.cos(i*Math.PI/3));frame.push(bar);
    }
    const cage=Mesh.MergeMeshes(frame,true)!;cage.name='santi:linterna-jaula';cage.material=brass;
    cage.parent=this.root;cage.isPickable=false;
    const wick=MeshBuilder.CreateSphere('santi:linterna-chispa',{diameter:.18,segments:8},scene);
    wick.scaling.set(.7,1.32,.7);wick.position.y=-.405;wick.parent=this.root;wick.isPickable=false;
    const amber=new StandardMaterial('santi:linterna-ambar',scene);amber.disableLighting=true;
    amber.emissiveColor=new Color3(1,.76,.38);wick.material=amber;
    const emitter=(name:string)=>{
      const light=new PointLight(name,new Vector3(0,-.405,0),scene);
      light.parent=this.root;light.diffuse.set(1,.73,.42);light.specular.set(.65,.43,.22);
      light.falloffType=Light.FALLOFF_STANDARD;light.range=CARRIED_LIGHT_RANGE;light.radius=.23;
      light.intensity=1.18;light.renderPriority=21;light.excludedMeshes.push(cage,wick);
      return light;
    };
    this.light=emitter('santi:luz-de-linterna');
    this.palaceLight=emitter('santi:linterna-palacio');
    // Both follow the same wick. Only palace surfaces and actors sample the
    // interior shadow cube, so crossing a room never recompiles the landscape.
    const interiorReceivers=PALACE_LIGHT_LAYER|PALACE_ACTOR_LAYER;
    this.light.excludeWithLayerMask=interiorReceivers;
    this.palaceLight.includeOnlyWithLayerMask=interiorReceivers;
    registerGroundLantern(this.light,true);
    this.root.setEnabled(false);
    this.before=scene.onBeforeAnimationsObservable.add(()=>this.restore());
    // Foot placement can still shift the pelvis after animation sampling.
    this.after=scene.onBeforeRenderObservable.add(()=>{
      if(!this.root.isEnabled())return;
      this.applyPose(canReachForward());
      this.place();
    });
  }
  private applyPose(reachForward:boolean){
    if(this.posed)this.restore();
    const actorWorld=this.actor.computeWorldMatrix(true);
    for(const {node,base,rotation,axes} of this.joints){
      base.copyFrom(node.rotationQuaternion!);
      if(axes){
        if(!reachForward){rotation.copyFrom(base);continue;}
        // Cross in parent space to account for the reflected GLB root.
        node.parent!.computeWorldMatrix(true).invertToRef(this.inverse);
        actorWorld.multiplyToRef(this.inverse,this.local);
        Vector3.TransformNormalToRef(axes.length,this.local,this.y);this.y.normalize();
        Vector3.TransformNormalToRef(axes.palm,this.local,this.z);
        Vector3.CrossToRef(this.y,this.z,this.x);this.x.normalize();
        Vector3.CrossToRef(this.x,this.y,this.z);
        Quaternion.RotationQuaternionFromAxisToRef(this.x,this.y,this.z,rotation);
      }
      node.rotationQuaternion!.copyFrom(rotation);
    }
    this.posed=true;
  }
  private restore(){
    if(!this.posed)return;
    for(const {node,base,rotation} of this.joints){
      if(node.rotationQuaternion!.equalsWithEpsilon(rotation,1e-6))node.rotationQuaternion!.copyFrom(base);
    }
    this.posed=false;
  }
  equip(enabled:boolean){
    if(enabled===this.root.isEnabled(false))return;
    if(enabled)this.place();else this.restore();
    this.root.setEnabled(enabled);
  }
  place(){
    const handWorld=this.hand.computeWorldMatrix(true);
    Vector3.TransformCoordinatesToRef(BAIL_CONTACT,handWorld,this.root.position);
    Vector3.TransformNormalToRef(ACROSS_KNUCKLES,handWorld,this.x);
    this.root.rotation.y=Math.atan2(-this.x.z,this.x.x);
    this.root.computeWorldMatrix(true);
  }
  dispose(){
    this.restore();
    this.scene.onBeforeAnimationsObservable.remove(this.before);
    this.scene.onBeforeRenderObservable.remove(this.after);
    this.root.dispose(false,true);
  }
}
