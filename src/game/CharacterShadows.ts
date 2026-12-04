import { DirectionalLight, ShadowGenerator, TransformNode, Vector3, type AbstractMesh, type Scene } from '@babylonjs/core';
import { DOGO_FOOT_CHAINS, DOGO } from './DogoCatalog';
import { TRAVERSAL } from './traversalRules';

type ActorKind='player'|'dog';
type Actor={root:TransformNode; feet:(TransformNode|undefined)[]; sheltered:boolean; kind:ActorKind; sunExclusions:AbstractMesh[]};
type HeightProbe=(x:number,z:number)=>number|null;
const soleNames={player:['mixamorig:LeftToeBase','mixamorig:RightToeBase'],dog:DOGO_FOOT_CHAINS.map(chain=>chain[2])};
const owners=new WeakMap<Scene,CharacterShadows>();
const sunlightDistances=[2,4,7,11,17,25,36,50,70,96];

// A ridge above even the top of the actor blocks the whole silhouette.
// Read only resident terrain, at intervals along the ray towards the sun.
function shelteredByTerrain(position:Vector3,height:number,ray:Vector3,ground:HeightProbe):boolean{
  for(const distance of sunlightDistances){
    const terrain=ground(position.x-ray.x*distance,position.z-ray.z*distance);
    if(terrain!==null && terrain>position.y+height-ray.y*distance+.15)return true;
  }
  return false;
}

/** A single small sunlight map for the two companions, never the whole forest. */
export class CharacterShadows {
  readonly generator:ShadowGenerator;
  private readonly actors:Actor[]=[];
  private readonly casters=new Map<AbstractMesh,Actor>();
  private readonly contacts:number[]=Array(24).fill(0);
  private contactFrame=-1;
  private nextTerrainCheck=0;
  private readonly lastFocus=new Vector3(Infinity,Infinity,Infinity);
  private readonly direction=new Vector3();

  static forScene(scene:Scene){return owners.get(scene);}

  constructor(private readonly sun:DirectionalLight){
    sun.shadowFrustumSize=40;
    sun.shadowMinZ=1;sun.shadowMaxZ=160;
    this.generator=new ShadowGenerator(1024,sun);
    // Color depth map is shared by the custom terrain shader and PBR meshes.
    this.generator.usePoissonSampling=true;
    this.generator.bias=.0004;this.generator.normalBias=.025;
    this.generator.darkness=.18;
    this.generator.customAllowRendering=sub=>!this.casters.get(sub.getRenderingMesh())?.sheltered;
    owners.set(sun.getScene(),this);
  }
  add(root:TransformNode,kind?:ActorKind):void{
    let actor:Actor|undefined;
    if(kind){
      const nodes=root.getChildTransformNodes();
      actor={root,kind,sheltered:false,sunExclusions:[],feet:soleNames[kind].map(name=>nodes.find(n=>n.name===name))};
      this.actors.push(actor);
    }
    for(const mesh of root.getChildMeshes())if(mesh.getTotalVertices()>0){
      this.generator.addShadowCaster(mesh,false);
      mesh.receiveShadows=true;
      if(actor)this.casters.set(mesh,actor);
    }
  }

  /** Actual toe positions; lifted feet naturally lose ambient contact. */
  footContacts():number[]{
    const frame=this.sun.getScene().getFrameId();
    if(frame===this.contactFrame)return this.contacts;
    this.contactFrame=frame;
    for(const actor of this.actors){
      const player=actor.kind==='player',offset=player?0:8;
      for(let i=0;i<actor.feet.length;i++){
        const foot=actor.feet[i],j=offset+4*i;
        this.contacts[j+3]=0;
        if(!foot||!foot.isEnabled())continue;
        const p=foot.getAbsolutePosition();
        this.contacts[j]=p.x;this.contacts[j+1]=p.y;this.contacts[j+2]=p.z;
        this.contacts[j+3]=player ? .48 : .28;
      }
    }
    return this.contacts;
  }

  private setSheltered(actor:Actor,sheltered:boolean):void{
    if(actor.sheltered===sheltered)return;
    actor.sheltered=sheltered;
    const excluded=this.sun.excludedMeshes;
    if(sheltered){
      for(const [mesh,owner] of this.casters){
        if(owner===actor&&!excluded.includes(mesh))actor.sunExclusions.push(mesh);
      }
      excluded.push(...actor.sunExclusions);
    }else{
      for(const mesh of actor.sunExclusions){
        const i=excluded.indexOf(mesh);
        if(i>=0)excluded.splice(i,1);
      }
      actor.sunExclusions.length=0;
    }
  }

  update(player:Vector3,dog:Vector3|undefined,sunlit=true,ground?:HeightProbe,village=false):void{
    const width=village?104:40;
    if(this.sun.shadowFrustumSize!==width)this.sun.shadowFrustumSize=width;
    this.sun.shadowEnabled=sunlit&&this.sun.direction.y<-.08&&this.sun.intensity>.08;
    if(!this.sun.shadowEnabled){
      for(const actor of this.actors)this.setSheltered(actor,false);
      this.nextTerrainCheck=0;
      return;
    }
    if(dog&&Vector3.DistanceSquared(player,dog)<400)Vector3.CenterToRef(player,dog,this.sun.position);
    else this.sun.position.copyFrom(player);
    const direction=this.sun.direction.normalizeToRef(this.direction);
    direction.scaleAndAddToRef(-60,this.sun.position);
    this.sun.position.y+=1.5;
    const now=performance.now();
    if(!ground){
      for(const actor of this.actors)this.setSheltered(actor,false);
      this.nextTerrainCheck=0;
    }else if(now>=this.nextTerrainCheck||Vector3.DistanceSquared(player,this.lastFocus)>16){
      this.nextTerrainCheck=now+180;
      this.lastFocus.copyFrom(player);
      for(const actor of this.actors){
        this.setSheltered(actor,actor.root.isEnabled()&&shelteredByTerrain(actor.root.position,
          actor.kind==='player'?TRAVERSAL.playerHeight:DOGO.height,direction,ground));
      }
    }
  }
  dispose():void{
    for(const actor of this.actors)this.setSheltered(actor,false);
    owners.delete(this.sun.getScene());this.generator.dispose();
  }
}
