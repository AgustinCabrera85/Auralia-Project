import {Color3,DirectionalLight,HemisphericLight,Mesh,PointLight,Scene,ShadowGenerator,TransformNode,Vector3,VertexData,type AbstractMesh,type PBRMaterial} from '@babylonjs/core';
import {PALACE_SCALE,BRISALIA_PALACE_SITE,palaceLocal} from './PalaceSite';
import {PALACE_LIGHT_LAYER,PALACE_ACTOR_LAYER} from './PalaceLightLayers';
export {PALACE_ACTOR_LAYER} from './PalaceLightLayers';
import {PalaceCollision} from './PalaceCollision';
import {palaceMaterials} from './PalaceMaterials';
import {boxGeometry,face,geometry,unionBoxes,type Box} from './PalaceGeometry';
import type {Anchor,DoorSpec,Part} from './PalaceModel';
import type {compilePalace} from './PalaceWorker';
import {loadPalaceGeometry} from './PalaceGeometryAsset';
import {PalaceFountain} from './PalaceFountain';
import {PalaceVegetation} from './PalaceVegetation';
import {expandX,expandZ} from './PalaceExpansion';
import {PALACE_INTERACTIONS} from './PalaceInteractions';
import {TRAVERSAL} from '../../game/traversalRules';
import {setLightEnabled} from '../SceneLightBudget';

type Leaf={pivot:TransformNode;target:number;hinge:Vector3;axis:Vector3;length:number;clearance:number;mesh:AbstractMesh};
type Door={id:string;center:Vector3;root:TransformNode;leaves:Leaf[];open:boolean;blocked:boolean;progress:number;width:number;exterior:boolean};
const swing=(progress:number)=>progress*progress*(3-2*progress);
function leafDistance(leaf:Leaf,p:Vector3,angle:number){
  const dx=p.x-leaf.hinge.x,dz=p.z-leaf.hinge.z,c=Math.cos(angle),s=Math.sin(angle);
  const x=leaf.axis.x*c+leaf.axis.z*s,z=leaf.axis.z*c-leaf.axis.x*s;
  const along=Math.max(0,Math.min(leaf.length,dx*x+dz*z));
  return Math.hypot(dx-along*x,dz-along*z);
}
function sweepBlocked(leaf:Leaf,p:Vector3,from:number,to:number){
  const dx=p.x-leaf.hinge.x,dz=p.z-leaf.hinge.z,r=Math.hypot(dx,dz);
  if(r>leaf.length+leaf.clearance)return false;
  const angle=Math.atan2(dx*leaf.axis.z-dz*leaf.axis.x,dx*leaf.axis.x+dz*leaf.axis.z);
  const inside=angle>=Math.min(from,to)&&angle<=Math.max(from,to);
  const start=leafDistance(leaf,p,from);
  const nearest=inside?Math.max(0,r-leaf.length):Math.min(start,leafDistance(leaf,p,to));
  // Someone already close to an open leaf can still swing it away from them.
  return nearest<Math.min(start,leaf.clearance)-1e-6;
}
const yieldFrame=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
/** The distant town doesn't load the palace. Near it, install the baked mesh
 * and its colliders in slices before enabling interaction. */
export class BrisaliaPalace{
  readonly root:TransformNode;
  readonly collision=new PalaceCollision();
  readonly doors:Door[]=[];
  anchors:Anchor[]=[];
  loaded=false;error:string|null=null;
  private pending:Promise<void>|null=null;
  private readonly loadController=new AbortController();
  private disposed=false;
  private parts:{mesh:Mesh;detail:boolean;hidden:boolean}[]=[];
  private materials=new Map<string,PBRMaterial>();
  private lamps:Vector3[]=[];
  private chandeliers=new Set<Vector3>();
  private lights:PointLight[]=[];
  private moonSource:DirectionalLight|null=null;
  private sourceMoonMask=0;
  private readonly localMaps=new Map<PointLight,ShadowGenerator>();
  private shadowAnchor:Vector3|null=null;
  private doorShadowDirty=false;
  private fountain:PalaceFountain|null=null;
  private vegetation:PalaceVegetation|null=null;
  private doorShapes=new Map<string,{panel:Mesh;handle:Mesh}>();
  private shadowCandidates:AbstractMesh[]=[];
  private shadowCasters=new Set<AbstractMesh>();
  private palaceSun:DirectionalLight|null=null;
  private palaceShadows:ShadowGenerator|null=null;
  private palaceAmbient:HemisphericLight|null=null;
  private ambientSource:HemisphericLight|null=null;
  private sourceSunMask=0;
  private sourceAmbientMask=0;
  private loadFocus=Vector3.Zero();
  private revealing=false;
  private tick=.2;
  private nextLightingUpdate=0;
  private candleTime=0;
  readonly stats={buildMs:0,batches:0,triangles:0,visibleBatches:0,doors:0};
  constructor(private scene:Scene,parent:TransformNode,readonly floorHeight:number,private shadows?:ShadowGenerator,
    private readonly renderingPaused=()=>false,private readonly arrivalLighting?:()=>{night:number;carried?:PointLight|null}){
    this.root=new TransformNode('brisalia:palace-astra-v1',scene);this.root.parent=parent;
    this.root.position.set(BRISALIA_PALACE_SITE.x,floorHeight,BRISALIA_PALACE_SITE.z);
    this.root.rotation.y=BRISALIA_PALACE_SITE.yaw;this.root.scaling.setAll(PALACE_SCALE);
    this.root.metadata={source:'Brisalia_Palacio_Exacto_v1.json',sourceMetersToWorldUnits:PALACE_SCALE,region:'brisalia',revision:1};
  }
  ensureNear(x:number,z:number):Promise<void>{
    if(Math.hypot(x-BRISALIA_PALACE_SITE.x,z-BRISALIA_PALACE_SITE.z)>520||this.loaded||this.disposed)return Promise.resolve();
    if(!this.pending){
      this.loadFocus.set(x,this.floorHeight,z);
      this.pending=this.load().catch(error=>{this.error=String(error);console.error('[Palacio de Brisalia]',error);throw error;});
    }
    return this.pending;
  }
  private async load(){
    const start=performance.now();
    const [model,palette]=await Promise.allSettled([
      loadPalaceGeometry(this.loadController.signal),palaceMaterials(this.scene,this.floorHeight,this.loadController.signal)
    ]);
    if(palette.status==='fulfilled')this.materials=palette.value;
    if(this.disposed||model.status==='rejected'||palette.status==='rejected'){
      this.materials.forEach(m=>m.dispose(false,true));this.materials.clear();
      if(this.disposed)return;
      if(model.status==='rejected')throw model.reason;
      if(palette.status==='rejected')throw palette.reason;
    }
    const result=model.value;
    this.root.setEnabled(false);
    const sun=this.shadows?.getLight();
    if(sun instanceof DirectionalLight){
      this.palaceSun=new DirectionalLight('palace:sun',sun.direction.clone(),this.scene);
      this.palaceSun.includeOnlyWithLayerMask=PALACE_LIGHT_LAYER;
      this.sourceSunMask=sun.excludeWithLayerMask;sun.excludeWithLayerMask|=PALACE_LIGHT_LAYER;
      this.palaceSun.renderPriority=20;this.palaceSun.intensity=sun.intensity;this.palaceSun.diffuse.copyFrom(sun.diffuse);
      this.palaceSun.shadowFrustumSize=240;this.palaceSun.shadowMinZ=1;this.palaceSun.shadowMaxZ=600;
      this.palaceShadows=new ShadowGenerator(2048,this.palaceSun);
      // This map covers the full palace footprint. A smaller bias creates
      // self-shadow bands across the large, nearly horizontal garden slabs.
      this.palaceShadows.usePoissonSampling=true;this.palaceShadows.bias=.001;this.palaceShadows.normalBias=.08;this.palaceShadows.darkness=.12;
      this.palaceShadows.getShadowMap()!.refreshRate=0;
      const moon=this.scene.getLightByName('luz-lunar');
      if(moon instanceof DirectionalLight){
        this.moonSource=moon;this.sourceMoonMask=moon.excludeWithLayerMask;
        moon.excludeWithLayerMask|=PALACE_LIGHT_LAYER;
      }
    }
    const ambient=this.scene.getLightByName('ambiente');
    if(ambient instanceof HemisphericLight){
      this.ambientSource=ambient;this.sourceAmbientMask=ambient.excludeWithLayerMask;ambient.excludeWithLayerMask|=PALACE_LIGHT_LAYER;
      this.palaceAmbient=new HemisphericLight('palace:ambient',new Vector3(0,1,0),this.scene);
      this.palaceAmbient.includeOnlyWithLayerMask=PALACE_LIGHT_LAYER;this.palaceAmbient.renderPriority=18;
    }
    for(let i=0;i<2;i++){
      const light=new PointLight('palace:local-lantern'+i,Vector3.Zero(),this.scene);
      light.diffuse=new Color3(1,.60,.27);light.renderPriority=19;light.intensity=0;light.range=19;
      light.includeOnlyWithLayerMask=PALACE_LIGHT_LAYER|PALACE_ACTOR_LAYER;
      this.lights.push(light);
    }
    let deadline=performance.now()+5;
    for(const p of result.batches){
      const mesh=this.mesh(p.id,p.data,p.material);mesh.isVisible=p.material!=='hidden';
      this.parts.push({mesh,detail:p.detail,hidden:p.material==='hidden'});
      if(p.solid)this.collision.add(mesh);mesh.freezeWorldMatrix();
      this.stats.triangles+=p.data.indices.length/3;
      if(performance.now()>deadline){await yieldFrame();if(this.disposed)return;deadline=performance.now()+5;}
    }
    for(const d of result.doors){this.makeDoor(d);if(performance.now()>deadline){await yieldFrame();if(this.disposed)return;deadline=performance.now()+5;}}
    this.anchors=result.anchors;
    const rootWorld=this.root.computeWorldMatrix(true);
    const worldPoint=(p:readonly number[])=>Vector3.TransformCoordinates(Vector3.FromArray(p),rootWorld);
    this.chandeliers=new Set(result.chandeliers.map(worldPoint));
    this.lamps=[...result.lamps.map(worldPoint),...this.chandeliers];

    this.fountain=new PalaceFountain(this.scene,this.root,new Vector3(0,-1.2,-16),this.materials,result.fountain,this.palaceSun??undefined);
    for(const m of this.fountain.meshes){this.parts.push({mesh:m,detail:false,hidden:false});this.stats.triangles+=m.getTotalIndices()/3;}
    for(const m of this.fountain.colliders)this.collision.add(m);
    this.vegetation=new PalaceVegetation(this.scene,this.root);await this.vegetation.load(result.plants);if(this.disposed)return;
    for(const m of this.vegetation.meshes){this.parts.push({mesh:m,detail:false,hidden:false});this.stats.triangles+=m.getTotalIndices()/3*m.thinInstanceCount;}
    // First draw also prepares shader variants and vertex arrays. Stage the
    // exterior across renders after all its solids exist. Leave interiors and
    // doors to the regular proximity selection on the first playable update.
    for(const {mesh} of this.parts)mesh.isVisible=false;
    for(const door of this.doors)door.root.setEnabled(false);
    this.fountain.update(0,this.loadFocus,1,false);
    this.revealing=true;
    const nearby=Math.hypot(this.loadFocus.x-BRISALIA_PALACE_SITE.x,this.loadFocus.z-BRISALIA_PALACE_SITE.z)<750;
    this.syncShadows(this.loadFocus,nearby);
    this.root.setEnabled(nearby);
    let shown=0;
    for(const part of this.parts){
      if(part.hidden||part.detail)continue;
      part.mesh.isVisible=true;
      if(!this.renderingPaused()&&++shown%8===0){await yieldFrame();if(this.disposed)return;}
    }
    if(this.renderingPaused()&&nearby){
      const lighting=this.arrivalLighting?.();
      if(lighting&&lighting.night>.15)this.updateLocalShadows(true,null,lighting.carried??null,false);
      this.fountain.update(0,this.loadFocus,1,true);
      await this.prepareArrivalShaders();
      if(this.disposed)return;
    }
    this.palaceShadows?.getShadowMap()?.resetRefreshCounter();
    this.revealing=false;
    this.loaded=true;this.stats.batches=this.parts.length;this.stats.doors=this.doors.length;this.stats.buildMs=performance.now()-start;
  }
  private async prepareArrivalShaders(){
    // An explicit trip holds the previous image. Start the real material and
    // shadow passes here, including the door and foliage instancing variants.
    const variants=new Map<string,Mesh>();
    for(const mesh of this.root.getChildMeshes()){
      if(!(mesh instanceof Mesh)||!mesh.material||mesh.metadata?.collisionOnly)continue;
      const instanced=mesh.instances.length>0||mesh.hasThinInstances;
      const key=[mesh.material.uniqueId,instanced,mesh.lightSources.map(light=>light.uniqueId).join(',')].join('/');
      if(!variants.has(key))variants.set(key,mesh);
    }
    // Texture IO or a context loss must never stall entry for an optional
    // prewarm. The renderer continues preparing any outstanding variants.
    const until=performance.now()+900;
    // Outdoors the local cubes have no casters yet. Include a representative
    // of each caster layout for the readiness check while rendering is paused.
    const casters=[...variants.values()].filter(mesh=>this.shadowCandidates.includes(mesh));
    const idleMaps=[...this.localMaps.values()].filter(g=>g.darkness===1).map(g=>{
      const map=g.getShadowMap()!,previous=map.renderList;
      map.renderList=casters;
      return {map,previous};
    });
    try{
      do{
        const slice=performance.now()+5;
        for(const [key,mesh] of variants){
          if(mesh.isReady(true))variants.delete(key);
          if(performance.now()>=slice)break;
        }
        if(!variants.size)return;
        await yieldFrame();
      }while(!this.disposed&&performance.now()<until);
    }finally{if(!this.disposed)for(const {map,previous} of idleMaps)map.renderList=previous;}
  }
  private mesh(name:string,g:Part['data']|ReturnType<typeof compilePalace>['batches'][number]['data'],material:string,parent=this.root){
    const m=new Mesh('palace:'+name,this.scene),v=new VertexData();Object.assign(v,g);v.applyToMesh(m);m.parent=parent;m.material=this.materials.get(material)!;
    m.layerMask|=PALACE_LIGHT_LAYER;
    m.isPickable=material!=='hidden';m.visibility=material==='hidden'?0:1;m.checkCollisions=false;m.metadata={palace:true,collisionOnly:material==='hidden'};m.receiveShadows=material!=='hidden';m.computeWorldMatrix(true);
    if(!['hidden','glass','light','banner','roofTile'].includes(material))this.shadowCandidates.push(m);return m;
  }
  private makeDoor({opening:o,thickness}:DoorSpec){
    const root=new TransformNode('palace:door:'+o.id,this.scene);root.parent=this.root;
    root.position.set(o.center_xyz[0],o.bottom_y,o.center_xyz[2]);root.rotation.y=o.span_axis==='X'?0:-Math.PI/2;
    const normal=o.open_normal_xz??[0,1],dir=o.span_axis==='X'?-normal[1]:normal[0],width=o.width/(o.leaf_count??1),leaves:Door['leaves']=[];
    for(let i=0;i<(o.leaf_count??1);i++){
      const side=i===0?1:-1,pivot=new TransformNode(o.id+':hinge'+i,this.scene);pivot.parent=root;pivot.position.x=i===0?-o.width/2:o.width/2;
      const a=i===0?0:-width,b=i===0?width:0,t=o.leaf_thickness??.06;
      // Place the hinge on the finished face of the jamb so the open oak panel
      // and its raised mouldings both clear the masonry.
      pivot.position.z=-dir*(thickness/2+.08+t/2+.04);
      const leaf=this.makeDoorPanel(o,i,a,b,t,pivot);
      this.collision.doors.push(leaf);
      const target=dir*side*(o.angle_deg??100)*Math.PI/180;
      const axis=Vector3.TransformNormal(new Vector3(side,0,0),root.computeWorldMatrix(true)).normalize();
      pivot.rotation.y=target;pivot.computeWorldMatrix(true);
      for(const mesh of pivot.getChildMeshes())mesh.computeWorldMatrix(true);
      leaves.push({pivot,target,axis,hinge:pivot.getAbsolutePosition().clone(),length:width*PALACE_SCALE,
        clearance:TRAVERSAL.playerRadius+(t/2+.035)*PALACE_SCALE,mesh:leaf});
    }
    this.doors.push({id:o.id,center:Vector3.TransformCoordinates(new Vector3(o.center_xyz[0],o.bottom_y+1,o.center_xyz[2]),this.root.computeWorldMatrix(true)),root,leaves,open:true,blocked:false,progress:1,width:o.width*PALACE_SCALE,exterior:Math.abs(o.center_xyz[0])>=39.9||o.center_xyz[2]<.25||o.center_xyz[2]>69.75});
  }
  private makeDoorPanel(o:DoorSpec['opening'],i:number,a:number,b:number,t:number,pivot:TransformNode):AbstractMesh{
    const arch=o.id==='PB-D001';
    const key=[a.toFixed(7),b.toFixed(7),o.height,t,arch].join(':');
    const shape=this.doorShapes.get(key);
    if(shape){
      const panel=shape.panel.createInstance('palace:'+o.id+':leaf'+i);
      const handle=shape.handle.createInstance('palace:'+o.id+':handle'+i);
      for(const instance of [panel,handle]){
        instance.parent=pivot;instance.layerMask|=PALACE_LIGHT_LAYER;
        instance.metadata=instance.sourceMesh.metadata;this.shadowCandidates.push(instance);
      }
      return panel;
    }
    const g=arch?this.archLeaf(a,b,i===0?-o.width/2:o.width/2,t,o.width/4):boxGeometry([a+.015,b-.015,0,o.height-.025,-t/2,t/2],geometry(),true);
    const mouldings:Box[]=[],hardware:Box[]=[],top=arch?2.9:o.height-.13;
    for(const s of [-1,1]){
      const za=s<0?-t/2-.035:t/2,zb=za+.035;
      for(const x of [a+.07,b-.14])mouldings.push([x,x+.07,.12,top,za,zb]);
      for(const y of [.12,.8,1.7,top-.07])mouldings.push([a+.14,b-.14,y,y+.07,za,zb]);
      const handle=i===0?b-.22:a+.22,base=s*(t/2+.035);
      hardware.push([handle-.025,handle+.025,1.02,1.28,Math.min(base,base+s*.09),Math.max(base,base+s*.09)]);
    }
    const panels=unionBoxes(mouldings,geometry(),true),offset=g.positions.length/3;
    g.positions.push(...panels.positions);g.normals.push(...panels.normals);g.uvs.push(...panels.uvs);g.indices.push(...panels.indices.map(n=>n+offset));
    const panel=this.mesh(o.id+':leaf'+i,g,'oak',pivot);
    const handle=this.mesh(o.id+':handle'+i,unionBoxes(hardware),'brass',pivot);
    if(arch){const straps:Box[]=[];for(const sign of [-1,1])for(const y of [.46,1.48,2.5])straps.push([a+.05,b-.05,y,y+.075,sign<0?-t/2-.055:t/2+.035,sign<0?-t/2-.035:t/2+.055]);this.mesh(o.id+':ironwork'+i,unionBoxes(straps),'iron',pivot);}
    this.doorShapes.set(key,{panel,handle});
    return panel;
  }
  private archLeaf(a:number,b:number,offset:number,t:number,horizontalScale=1){
    const g=geometry(),radius=3.6333333333;
    for(let i=0;i<16;i++){
      const x=a+(b-a)*i/16,xx=a+(b-a)*(i+1)/16,y=-.0333333333+Math.sqrt(radius*radius-((x+offset)/horizontalScale)**2)-.025,yy=-.0333333333+Math.sqrt(radius*radius-((xx+offset)/horizontalScale)**2)-.025;
      for(const s of [-1,1])face(g,[[x,0,s*t/2],[xx,0,s*t/2],[xx,yy,s*t/2],[x,y,s*t/2]],[0,0,s]);
      face(g,[[x,y,-t/2],[xx,yy,-t/2],[xx,yy,t/2],[x,y,t/2]],[0,1,0]);
    }face(g,[[a,0,-t/2],[b,0,-t/2],[b,0,t/2],[a,0,t/2]],[0,-1,0]);
    for(const [x,n] of [[a,-1],[b,1]]){const y=-.0333333333+Math.sqrt(radius*radius-((x+offset)/horizontalScale)**2)-.025;face(g,[[x,0,-t/2],[x,y,-t/2],[x,y,t/2],[x,0,t/2]],[n,0,0]);}
    for(let i=0;i<g.positions.length/3;i++){g.uvs[i*2]=g.positions[i*3]/.35;g.uvs[i*2+1]=g.positions[i*3+1]/2;}return g;
  }
  roomAt(p:Vector3){
    if(!this.loaded)return null;
    const x=(BRISALIA_PALACE_SITE.x-p.x)/PALACE_SCALE,z=(BRISALIA_PALACE_SITE.z-p.z)/PALACE_SCALE,y=(p.y-this.floorHeight)/PALACE_SCALE;
    if(y>=4.4&&y<16.7){
      const tower=this.anchors.find(a=>['S02','S07'].includes(a.id)&&x>a.bounds[0]&&x<a.bounds[1]&&z>a.bounds[2]&&z<a.bounds[3]);
      if(tower)return y>=14.6?{...tower,name:tower.id==='S02'?'Adarve de la torre oeste':'Adarve de la torre este'}:tower;
    }
    if(y<-.2||y>8.9)return null;
    return this.anchors.find(a=>a.level===(y<4.4?'PB':'PA')&&x>a.bounds[0]&&x<a.bounds[1]&&z>a.bounds[2]&&z<a.bounds[3])??null;
  }
  nearestInteraction(p:Vector3){
    const room=this.roomAt(p);if(!room)return null;
    for(const action of PALACE_INTERACTIONS){
      if(action.room!==room.id)continue;
      const [x,y,z]=action.position,at=Vector3.TransformCoordinates(new Vector3(expandX(x),y,expandZ(z)),this.root.getWorldMatrix());
      if(Math.abs(p.y-at.y)<1.5&&Vector3.DistanceSquared(p,at)<4*4)return action;
    }return null;
  }
  nearestDoor(p:Vector3){
    if(!this.loaded)return null;
    let best:Door|null=null,dist=3.9;
    for(const d of this.doors){
      if(Math.abs(p.y-d.leaves[0].hinge.y)>2.5)continue;
      let n=Math.hypot(p.x-d.center.x,p.z-d.center.z);
      if(n>d.width*1.5+4.8)continue;
      for(const leaf of d.leaves)n=Math.min(n,leafDistance(leaf,p,leaf.pivot.rotation.y)+.7);
      if(n<dist){dist=n;best=d;}
    }
    return best;
  }
  toggleDoor(p:Vector3){
    const d=this.nearestDoor(p);if(!d)return false;
    d.open=!d.open;d.blocked=false;return true;
  }
  private moveDoor(d:Door,dt:number,p:Vector3){
    const target=d.open?1:0;
    if(d.progress===target)return;
    const next=d.progress+Math.sign(target-d.progress)*Math.min(Math.abs(target-d.progress),dt*1.5);
    const fraction=swing(next);
    d.blocked=Math.abs(p.y-d.leaves[0].hinge.y)<TRAVERSAL.playerHeight&&
      d.leaves.some(l=>sweepBlocked(l,p,l.pivot.rotation.y,l.target*fraction));
    if(d.blocked)return;
    d.progress=next;
    this.doorShadowDirty=true;
    for(const l of d.leaves){
      l.pivot.rotation.y=l.target*fraction;l.pivot.computeWorldMatrix(true);l.mesh.computeWorldMatrix(true);
    }
  }
  update(dt:number,p:Vector3,night:number,carried?:PointLight|null){
    const distance=Math.hypot(p.x-BRISALIA_PALACE_SITE.x,p.z-BRISALIA_PALACE_SITE.z);
    if(!this.loaded){
      this.loadFocus.copyFrom(p);
      if(this.revealing)this.root.setEnabled(distance<750);
      if(!this.pending&&distance<520)void this.ensureNear(p.x,p.z).catch(()=>{});
      return;
    }
    if(distance>=750){
      this.root.setEnabled(false);for(const light of this.lights)setLightEnabled(light,false);
      this.updateLocalShadows(false,null,null,false);this.syncShadows(p,false);return;
    }
    for(const d of this.doors)this.moveDoor(d,dt,p);
    if(this.palaceSun)this.syncShadows(p,true);
    const now=performance.now();
    this.tick+=dt;if(this.tick<.2&&now<this.nextLightingUpdate)return;
    this.nextLightingUpdate=now+200;this.candleTime+=this.tick;this.tick=0;
    this.root.setEnabled(distance<750);let visible=0;const lp=palaceLocal(p.x,p.z),localY=(p.y-this.floorHeight)/PALACE_SCALE;
    for(const part of this.parts){const center=part.mesh.getBoundingInfo().boundingBox.center;
      part.mesh.isVisible=!part.hidden&&(!part.detail||distance<250&&Math.hypot(expandX(lp.x)-center.x,expandZ(lp.z)-center.z)<32&&Math.abs(localY-center.y)<5);
      if(part.mesh.isVisible&&distance<750)visible++;}
    this.stats.visibleBatches=visible;
    for(const door of this.doors)door.root.setEnabled(Vector3.DistanceSquared(p,door.center)<(door.exterior?220:120)**2);
    if(!this.palaceSun)this.syncShadows(p,true);
    const eye=p.add(new Vector3(0,TRAVERSAL.playerHeight*.77,0));
    const lamps=this.lamps.filter(at=>Vector3.DistanceSquared(at,eye)<30**2)
      .sort((a,b)=>Vector3.DistanceSquared(a,eye)-Vector3.DistanceSquared(b,eye));
    const nearby:Vector3[]=[];
    for(const at of lamps){
      // Walls, closed doors and the slab above the player stop adjacent
      // fixtures from taking either of the two active light slots.
      const obstruction=this.collision.cameraObstruction(eye,at);
      if(obstruction!==null&&obstruction<Vector3.Distance(eye,at)-.6)continue;
      nearby.push(at);if(nearby.length===2)break;
    }
    this.lights.forEach((light,i)=>{
      // Keep the two fixture slots stable across doorways. Changing the light
      // count rebuilds PBR shader variants on every palace and actor mesh.
      const at=nearby[i];setLightEnabled(light,true);
      if(!at){light.intensity=0;return;}
      const candle=this.chandeliers.has(at);
      const fade=Math.min(1,Math.max(0,(30-Vector3.Distance(at,eye))/9));
      light.position.copyFrom(at);light.range=candle?12:19;
      const flicker=1+.025*Math.sin(this.candleTime*3.1+at.x)+.018*Math.sin(this.candleTime*5.3+at.z);
      light.intensity=fade*(candle?(.65+night*6.2)*flicker:.06+night*1.7);
    });
    const sheltered=localY>=-.2&&localY<15&&Math.abs(lp.x)<36&&lp.z>0&&lp.z<56&&
      !(Math.abs(lp.x)<16&&lp.z>=18&&lp.z<=40);
    this.updateLocalShadows(night>.15,sheltered&&this.chandeliers.has(nearby[0])?nearby[0]:null,carried??null,sheltered);
    this.materials.get('light')?.emissiveColor.set(.4+night*.6,.24+night*.39,.07+night*.13);
    this.fountain?.update(.2,p,1-night,distance<170);
  }
  private updateLocalShadows(night:boolean,anchor:Vector3|null,carried:PointLight|null,sheltered:boolean){
    const fixed=this.lights[0];
    for(const light of this.localMaps.keys())if(!night||light!==fixed&&light!==carried)light.shadowEnabled=false;
    if(night){
      this.syncLocalMap(fixed,anchor,!!anchor);
      if(carried)this.syncLocalMap(carried,null,sheltered);
    }
    this.shadowAnchor=anchor;this.doorShadowDirty=false;
  }
  private syncLocalMap(light:PointLight,anchor:Vector3|null,casting:boolean){
    let generator=this.localMaps.get(light);
    if(!generator){
      light.shadowMinZ=.18;light.shadowMaxZ=light.range;
      generator=new ShadowGenerator(256,light);
      generator.usePoissonSampling=true;generator.bias=.0018;generator.normalBias=.024;
      this.localMaps.set(light,generator);
      light.onDisposeObservable.addOnce(()=>this.localMaps.delete(light));
    }
    const map=generator.getShadowMap()!;
    if(casting&&anchor&&anchor===this.shadowAnchor&&light.shadowEnabled&&generator.darkness===0&&!this.doorShadowDirty)return;
    light.shadowEnabled=true;
    // Babylon removes SHADOWCUBE from receiver shaders when renderList is
    // empty. An invisible collision mesh keeps the variant warm outdoors.
    if(!casting){
      if(generator.darkness!==1){
        generator.darkness=1;
        map.renderList=[this.parts.find(part=>part.hidden)!.mesh];
        map.refreshRate=0;
      }
      return;
    }
    generator.darkness=0;
    if(light.shadowMaxZ!==light.range)light.shadowMaxZ=light.range;
    light.computeTransformedInformation();
    const origin=light.getAbsolutePosition(),reach=light.range;
    const distance=(m:AbstractMesh)=>{
      const b=m.getBoundingInfo().boundingBox,lo=b.minimumWorld,hi=b.maximumWorld;
      return Math.max(lo.x-origin.x,0,origin.x-hi.x)**2+Math.max(lo.y-origin.y,0,origin.y-hi.y)**2+
        Math.max(lo.z-origin.z,0,origin.z-hi.z)**2;
    };
    // One flame position represents four wicks. Exclude the small metal
    // assembly and its wax from this map to avoid a giant false cage shadow.
    map.renderList=this.shadowCandidates.filter(m=>m.isVisible&&m.isEnabled()&&
      !['palace:brass','palace:iron','palace:wax'].includes(m.material?.name??'')&&distance(m)<reach*reach)
      .sort((a,b)=>distance(a)-distance(b)).slice(0,40);
    map.refreshRate=0;map.resetRefreshCounter();
  }
  private syncShadows(p:Vector3,enabled:boolean){
    if(this.palaceAmbient&&this.ambientSource){const a=this.palaceAmbient,b=this.ambientSource;a.intensity=enabled?b.intensity*.58:0;a.diffuse.copyFrom(b.diffuse);a.groundColor.copyFrom(b.groundColor);}
    if(this.palaceSun&&this.palaceShadows){
      const day=this.shadows!.getLight() as DirectionalLight,sun=this.palaceSun;
      const source=this.moonSource?.isEnabled()&&this.moonSource.intensity>day.intensity?this.moonSource:day;
      const map=this.palaceShadows.getShadowMap()!;
      const castersChanged=enabled!==(this.shadowCasters.size>0);
      const directionChanged=Vector3.DistanceSquared(sun.direction,source.direction)>.002**2;
      if(directionChanged||castersChanged){
        sun.direction.copyFrom(source.direction);
        sun.position.set(BRISALIA_PALACE_SITE.x,this.floorHeight+12,BRISALIA_PALACE_SITE.z-30*PALACE_SCALE).subtractInPlace(sun.direction.normalizeToNew().scale(260));
        map.resetRefreshCounter();
      }
      sun.diffuse.copyFrom(source.diffuse);sun.intensity=enabled?source.intensity:0;
      sun.shadowEnabled=enabled&&sun.direction.y<-.08&&sun.intensity>.08;
      if(!castersChanged)return;
      // The sealed roof deck casts the building shadow. Millimetric tile skins
      // already have physical curvature; casting them again creates aliasing.
      const wanted=new Set(enabled?this.parts.filter(q=>!q.hidden&&!q.detail&&!['glass','light','banner','sage','rose','linen','roofTile'].includes(q.mesh.material!.name.slice(7))).map(q=>q.mesh):[]);
      map.renderList=[...wanted];
      this.shadowCasters=wanted;return;
    }
    if(!this.shadows)return;
    const wanted=new Set(enabled?this.shadowCandidates.filter(m=>m.isVisible&&m.isEnabled()).map(m=>{
      const b=m.getBoundingInfo().boundingBox,x=Math.max(b.minimumWorld.x,Math.min(b.maximumWorld.x,p.x)),z=Math.max(b.minimumWorld.z,Math.min(b.maximumWorld.z,p.z));
      return {m,d:(x-p.x)**2+(z-p.z)**2};
    }).filter(v=>v.d<55*55).sort((a,b)=>a.d-b.d).slice(0,48).map(v=>v.m):[]);
    for(const m of this.shadowCasters)if(!wanted.has(m))this.shadows.removeShadowCaster(m,false);
    for(const m of wanted)if(!this.shadowCasters.has(m))this.shadows.addShadowCaster(m,false);
    this.shadowCasters=wanted;
  }
  dispose(){this.disposed=true;this.syncShadows(Vector3.Zero(),false);this.loadController.abort();this.collision.clear();this.fountain?.dispose();this.vegetation?.dispose();
    for(const [light,map] of this.localMaps){light.shadowEnabled=false;map.dispose();}this.localMaps.clear();
    this.lights.forEach(l=>l.dispose());
    if(this.moonSource)this.moonSource.excludeWithLayerMask=(this.moonSource.excludeWithLayerMask&~PALACE_LIGHT_LAYER)|(this.sourceMoonMask&PALACE_LIGHT_LAYER);
    if(this.palaceSun){const source=this.shadows!.getLight();source.excludeWithLayerMask=(source.excludeWithLayerMask&~PALACE_LIGHT_LAYER)|(this.sourceSunMask&PALACE_LIGHT_LAYER);}
    if(this.ambientSource)this.ambientSource.excludeWithLayerMask=(this.ambientSource.excludeWithLayerMask&~PALACE_LIGHT_LAYER)|(this.sourceAmbientMask&PALACE_LIGHT_LAYER);
    this.palaceShadows?.dispose();this.palaceSun?.dispose();this.palaceAmbient?.dispose();this.root.dispose(false,false);this.materials.forEach(m=>m.dispose(false,true));}
}


