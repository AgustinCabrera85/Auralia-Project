import {buildRoadBridge,createBridgeMaterials} from './RoadBridge';
import {bridgeAlignment} from './BridgeAlignment';
import type {PaintedRoad} from './TerrainRoadMask';
import { Color3, DynamicTexture, Mesh, MeshBuilder, PointLight, Scene, StandardMaterial, Texture,
  TransformNode, Vector3, Vector4, VertexData } from '@babylonjs/core';
import { bridgeSurfaceAt, CHAMBER_RADIUS, createBridgeRoutes, MOUNTAIN_PORTALS,
  TUNNEL_LINKS, TUNNEL_NODES, TUNNEL_RADIUS, tunnelFloorAt, type BridgeDefinition, type BridgeRoute } from './mountainRoutes';
import { ChainDynamics } from '../physics/ChainDynamics';
import { HangingLanterns } from './HangingLanterns';
import { waterSurfaceAt } from './geographicFeatures';
import { createMountainTrails, type MountainTrail } from './mountainTrails';

/** One regional connection system: shared materials, streamed exteriors, and
 * a real branched interior instantiated only while the player explores it. */
export class MountainPassSystem {
  readonly bridges:BridgeRoute[];
  readonly trails:MountainTrail[];
  readonly structuralRoutes:BridgeRoute[]=[];
  readonly pavedEntrances:PaintedRoad[]=[];
  readonly portals=new Map<string,TransformNode>();
  private readonly bridgeRoots:TransformNode[]=[];
  private readonly trailRoots:TransformNode[]=[];
  private interior:TransformNode|null=null;
  private lamp:PointLight|null=null;
  private readonly stone:StandardMaterial;
  private readonly deck:StandardMaterial;
  private readonly bridgeMaterials:ReturnType<typeof createBridgeMaterials>;
  private readonly railing:StandardMaterial;
  private readonly glow:StandardMaterial;
  private readonly dark:StandardMaterial;
  private readonly crystal:StandardMaterial;
  private readonly signs:StandardMaterial;
  private entryId:string|null=null;
  readonly secondaryDynamics=new ChainDynamics();
  private readonly hanging:HangingLanterns[]=[];
  private time=0;
  private readonly focus={x:0,y:0,z:0};
  private readonly playerCollider={id:1,kind:'capsule' as const,x:0,y:0,z:0,bx:0,by:0,bz:0,radius:.48,group:1,mask:1,friction:.4,restitution:0};
  constructor(private readonly scene:Scene,private readonly parent:TransformNode,
    private readonly heightAt:(x:number,z:number)=>number,
    private readonly offset:{x:number;z:number}={x:0,z:0},worldBridges:readonly BridgeDefinition[]=[]){
    this.stone=new StandardMaterial('pasos-roca',scene);
    this.stone.diffuseTexture=new Texture('/assets/terrain/biomes/textures/albedo/biome_volcanico_basalto_albedo_1k.webp',scene);
    this.stone.diffuseColor=new Color3(.72,.76,.79);this.stone.specularColor=Color3.Black();
    this.stone.backFaceCulling=false;this.stone.twoSidedLighting=true;
    this.deck=new StandardMaterial('pasos-piedra-tallada',scene);
    const cobbles='/assets/terrain/brisalia/Brisalia_Adoquines_';
    this.deck.diffuseTexture=new Texture(cobbles+'BaseColor_1K.jpg',scene);
    this.deck.bumpTexture=new Texture(cobbles+'NormalGL_1K.png',scene);this.deck.bumpTexture.level=.45;
    this.deck.diffuseColor=new Color3(.95,.91,.82);this.deck.specularColor=new Color3(.06,.06,.06);this.deck.specularPower=12;
    this.deck.backFaceCulling=false;this.deck.twoSidedLighting=true;
    this.bridgeMaterials=createBridgeMaterials(scene);
    this.railing=new StandardMaterial('puentes-hierro-envejecido',scene);
    this.railing.diffuseColor=new Color3(.23,.30,.28);this.railing.specularColor=new Color3(.18,.20,.19);this.railing.specularPower=32;
    this.glow=new StandardMaterial('pasos-faroles',scene);
    this.glow.emissiveColor=new Color3(.75,.53,.21);
    this.dark=new StandardMaterial('pasos-umbral',scene);this.dark.diffuseColor=new Color3(.015,.02,.025);
    this.crystal=new StandardMaterial('pasos-cristales',scene);
    this.crystal.diffuseColor=new Color3(.12,.4,.48);this.crystal.emissiveColor=new Color3(.04,.25,.32);
    this.signs=new StandardMaterial('pasos-indicaciones',scene);
    const labels=new DynamicTexture('rutas-destinos',{width:512,height:256},scene,false);
    const labelCtx=labels.getContext() as CanvasRenderingContext2D;labelCtx.fillStyle='#302c21';labelCtx.fillRect(0,0,512,256);
    labelCtx.fillStyle='#f6dfaa';labelCtx.font='bold 26px Georgia';labelCtx.textAlign='center';
    ['Altapiedra · Cordillera','Altaluz · Paso Oriental','Altapiedra · Viaducto','Altaluz · Viaducto']
      .forEach((label,i)=>labelCtx.fillText(label,256,i*64+42));labels.update();
    this.signs.diffuseTexture=labels;this.signs.specularColor=Color3.Black();this.signs.emissiveColor=new Color3(.14,.12,.08);
    this.secondaryDynamics.enabled=typeof location==='undefined'||new URLSearchParams(location.search).get('secondaryPhysics')!=='0';
    const localHeight=(x:number,z:number)=>heightAt(x+offset.x,z+offset.z);
    this.bridges=createBridgeRoutes(localHeight);
    this.trails=createMountainTrails(localHeight,this.bridges,(x,z)=>waterSurfaceAt(x+offset.x,z+offset.z));
    for(const route of [...this.bridges,...this.trails])for(const p of route.points){p.x+=offset.x;p.z+=offset.z;}
    this.bridges.push(...createBridgeRoutes(heightAt,worldBridges));
    for(const trail of this.trails){trail.bounds.minX+=offset.x;trail.bounds.maxX+=offset.x;trail.bounds.minZ+=offset.z;trail.bounds.maxZ+=offset.z;}
    for(const route of this.bridges)this.bridgeRoots.push(this.buildBridge(route));
    for(const trail of this.trails)this.trailRoots.push(this.buildTrail(trail));
    for(let b=0;b<2;b++)for(let end=0;end<2;end++){
      const route=this.bridges[b],p=end?route.points.at(-1)!:route.points[0],root=this.bridgeRoots[b];
      const x=p.x,z=p.z+route.width/2+.8,y=this.heightAt(x,z),label=b*2+end;
      this.box('poste-direcciones',.35,4,.35,new Vector3(x,y+2,z),this.deck,root);
      const sign=MeshBuilder.CreatePlane('destino-'+route.id+'-'+end,{width:6,height:1.1,
        sideOrientation:Mesh.DOUBLESIDE,frontUVs:new Vector4(0,1-(label+1)/4,1,1-label/4),
        backUVs:new Vector4(0,1-(label+1)/4,1,1-label/4)},scene);
      sign.position.set(x,y+3.5,z);sign.material=this.signs;sign.parent=root;sign.isPickable=false;
    }

  }
  get inside():boolean{return this.interior!==null;}
  visualFor(id:string):TransformNode|undefined{
    return this.portals.get(id)??this.bridgeRoots.find(root=>root.name===id);
  }
  get returnPortal(){return MOUNTAIN_PORTALS.find(p=>p.id===this.entryId)??MOUNTAIN_PORTALS[0];}
  exteriorHeight(x:number,z:number):number{return bridgeSurfaceAt(this.structuralRoutes,x,z)?.height??this.heightAt(x,z);}
  nearestPortal(x:number,y:number,z:number){
    if(!this.inside)return undefined; // Removed prototype entrances have no invisible interaction.
    return MOUNTAIN_PORTALS.find(p=>{
      if(!this.inside&&Math.hypot(x-p.x-this.offset.x,z-p.z-this.offset.z)>=8)return false;
      const n=this.inside?TUNNEL_NODES[p.node]:{x:p.x+this.offset.x,z:p.z+this.offset.z,y:this.exteriorHeight(p.x+this.offset.x,p.z+this.offset.z)};
      return Math.hypot(x-n.x,z-n.z)<8&&Math.abs(y-n.y)<4;
    });
  }
  enter(id:string):Vector3|null{
    const p=MOUNTAIN_PORTALS.find(p=>p.id===id);if(!p)return null;
    if(!this.interior)this.buildInterior();this.entryId=id;
    const n=TUNNEL_NODES[p.node];return new Vector3(n.x,n.y,n.z);
  }
  leave(id:string):Vector3|null{
    const p=MOUNTAIN_PORTALS.find(p=>p.id===id);if(!p)return null;
    this.disposeInterior();
    const x=p.x+this.offset.x,z=p.z+this.offset.z;
    this.entryId=null;return new Vector3(x,this.exteriorHeight(x,z),z);
  }
  update(x:number,y:number,z:number,dt=1/60):void{
    for(let i=0;i<this.bridges.length;i++){
      const points=this.bridges[i].points;
      this.bridgeRoots[i].setEnabled(!this.inside&&points.some(p=>Math.hypot(p.x-x,p.z-z)<850));
    }
    for(let i=0;i<this.trails.length;i++){
      const b=this.trails[i].bounds;
      this.trailRoots[i].setEnabled(!this.inside&&x>b.minX-500&&x<b.maxX+500&&z>b.minZ-500&&z<b.maxZ+500);
    }
    for(const [id,root] of this.portals){const p=MOUNTAIN_PORTALS.find(p=>p.id===id)!;
      root.setEnabled(!this.inside&&Math.hypot(p.x+this.offset.x-x,p.z+this.offset.z-z)<550);}
    if(this.lamp)this.lamp.position.set(x,y+4,z);
    this.time+=Math.min(dt,.1);this.focus.x=x;this.focus.y=y;this.focus.z=z;
    const player=this.playerCollider;
    if(Math.hypot(player.x-x,player.y-y-.5,player.z-z)>.01){
      player.x=player.bx=x;player.z=player.bz=z;player.y=y+.5;player.by=y+1.6;
      this.secondaryDynamics.setCollider(player);
    }
    for(const group of this.hanging)group.prepare(this.time,this.inside);
    this.secondaryDynamics.advance(dt,this.focus);
    for(const group of this.hanging){group.render(this.secondaryDynamics.alpha);this.secondaryDynamics.metrics.reconstructionMs+=group.reconstructionMs;}
  }
  private root(name:string):TransformNode{const r=new TransformNode(name,this.scene);r.parent=this.parent;return r;}
  private box(name:string,w:number,h:number,d:number,p:Vector3,mat:StandardMaterial,root:TransformNode):Mesh{
    const m=MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},this.scene);
    m.position.copyFrom(p);m.material=mat;m.parent=root;m.isPickable=false;return m;
  }
  private merge(root:TransformNode):void{
    const groups=new Map<StandardMaterial,Mesh[]>();
    for(const mesh of root.getChildMeshes(false))if(mesh instanceof Mesh){
      mesh.computeWorldMatrix(true);const mat=mesh.material as StandardMaterial;
      const group=groups.get(mat)??[];group.push(mesh);groups.set(mat,group);
    }
    for(const meshes of groups.values())if(meshes.length>1){
      const merged=Mesh.MergeMeshes(meshes,true,true);if(merged){merged.parent=root;merged.isPickable=false;}
    }
  }
  private buildTrail(trail:MountainTrail):TransformNode{
    const root=this.root(trail.id);
    // Dry routes are painted by TerrainStream. Only water crossings need a deck.
    for(const [index,c] of trail.crossings.entries()){
      const points=trail.points.slice(c.start,c.end+1);
      const bridge=this.buildBridge({id:`cruce-${trail.id}-${index}`,name:trail.name,width:trail.width,
        points,spanStart:0,spanEnd:points.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-points[i].x,p.z-points[i].z),0)});bridge.parent=root;
    }
    return root;
  }
  private buildBridge(route:BridgeRoute):TransformNode{
    const root=this.root(route.id),line=bridgeAlignment(route);
    for(const [i,p] of route.points.entries()){
      const d=line.stations[i],remaining=Math.min(d,line.length-d);
      if(p.edgeRise||remaining>=20)continue;
      const {dx,dz}=line.tangents[i],half=route.width/2,ground=this.heightAt(p.x,p.z);
      const weight=Math.max(0,1-remaining/line.apron);
      const crossfall=(side:number)=>{
        const across=(t:number)=>this.heightAt(p.x-dz*side*half*t,p.z+dx*side*half*t);
        // The uphill shoulder can intersect a level plank while the centre
        // is already clear. Check both halves of the walking surface.
        return Math.max((across(1)-ground)*weight,across(1)+.04-p.y,2*(across(.5)+.04-p.y));
      };
      p.edgeRise=[crossfall(-1),crossfall(1)];
    }
    buildRoadBridge(root,route,this.heightAt,this.bridgeMaterials,this.railing,
      route.id==='viaducto-canon'||route.id==='puente-cordillera');
    this.structuralRoutes.push(route);
    // A square sill stops the paving at the boards. The short outer landing
    // joins either a painted trail or the earth of an unpaved approach.
    for(const sign of [1,-1]){
      const toe=sign===1?0:line.length;
      const points=[line.sample(toe-sign*3),line.sample(toe)];
      this.pavedEntrances.push({width:route.width,points,squareEnd:true});
    }
    return root;
  }
  private buildInterior():void{
    const root=this.root('galerias-ferragris');this.interior=root;
    const quad=(name:string,points:Vector3[],mat:StandardMaterial)=>{
      const mesh=new Mesh(name,this.scene),data=new VertexData(),normals:number[]=[];
      const positions=points.flatMap(p=>[p.x,p.y,p.z]),indices=[0,1,2,0,2,3];
      const width=Vector3.Distance(points[0],points[1])/5,height=Vector3.Distance(points[1],points[2])/5;
      VertexData.ComputeNormals(positions,indices,normals);
      const horizontal=points.every(p=>Math.abs(p.y-points[0].y)<.001);
      const uvs=horizontal?points.flatMap(p=>[p.x/5,p.z/5]):[0,0,width,0,width,height,0,height];
      Object.assign(data,{positions,indices,normals,uvs});data.applyToMesh(mesh);
      mesh.parent=root;mesh.material=mat;mesh.isPickable=false;
    };
    for(const [a,b] of TUNNEL_LINKS){
      const start=TUNNEL_NODES[a],end=TUNNEL_NODES[b];
      const length=Math.hypot(end.x-start.x,end.z-start.z),dx=(end.x-start.x)/length,dz=(end.z-start.z)/length;
      // Exact circle/strip intersection closes junctions. The former round
      // tube left triangular sky leaks at floor level and through the vault.
      const lo=Math.sqrt(CHAMBER_RADIUS**2-TUNNEL_RADIUS**2)/length,hi=1-lo;
      const ts=[lo,CHAMBER_RADIUS/length,1-CHAMBER_RADIUS/length,hi];
      for(let d=24;d<length-CHAMBER_RADIUS;d+=24)ts.push(d/length);
      ts.sort((a,b)=>a-b);
      const point=(t:number,side:number,h:number)=>new Vector3(start.x+dx*length*t-dz*TUNNEL_RADIUS*side,
        tunnelFloorAt(start,end,t)+h,start.z+dz*length*t+dx*TUNNEL_RADIUS*side);
      for(let i=1;i<ts.length;i++){
        const t0=ts[i-1],t1=ts[i];
        quad('suelo-galeria',[point(t0,-1,-.015),point(t1,-1,-.015),point(t1,1,-.015),point(t0,1,-.015)],this.deck);
        quad('techo-galeria',[point(t0,-1,10),point(t1,-1,10),point(t1,1,10),point(t0,1,10)],this.stone);
        for(const side of [-1,1]){
          quad('pared-galeria',[point(t0,side,-.05),point(t1,side,-.05),point(t1,side,10.02),point(t0,side,10.02)],this.stone);
          if(t1>.06&&t1<.94){
            const post=this.box('refuerzo-minero',.4,9.7,.5,point(t1,side*.96,4.85),this.deck,root);
            post.rotation.y=-Math.atan2(dz,dx);
            this.box('baliza-galeria',.3,.5,.3,point(t1,side*.93,2.7),this.glow,root);
          }
        }
      }
    }
    for(const [id,n] of Object.entries(TUNNEL_NODES)){
      const neighbors=TUNNEL_LINKS.filter(([a,b])=>a===id||b===id).map(([a,b])=>TUNNEL_NODES[a===id?b:a]);
      const wrap=(angle:number)=>(angle+Math.PI*4)%(Math.PI*2),half=Math.asin(TUNNEL_RADIUS/CHAMBER_RADIUS);
      const directions=neighbors.map(p=>Math.atan2(p.z-n.z,p.x-n.x));
      const angles=Array.from({length:65},(_,i)=>i*Math.PI/32);
      for(const d of directions)angles.push(wrap(d-half),wrap(d+half));angles.sort((a,b)=>a-b);
      const edge=(angle:number,h:number)=>new Vector3(n.x+Math.cos(angle)*CHAMBER_RADIUS,n.y+h,n.z+Math.sin(angle)*CHAMBER_RADIUS);
      for(let i=1;i<angles.length;i++){
        const a=angles[i-1],b=angles[i],mid=(a+b)/2;
        // Floors/ceilings use these exact boundary vertices too, eliminating
        // gaps caused by a disc with a different tessellation at the opening.
        for(const h of [0,10])quad(h?'techo-sala':'suelo-sala',[
          new Vector3(n.x,n.y+h,n.z),edge(a,h),edge(b,h),new Vector3(n.x,n.y+h,n.z)],h?this.stone:this.deck);
        if(directions.some(d=>Math.abs(Math.atan2(Math.sin(mid-d),Math.cos(mid-d)))<half))continue;
        quad('pared-sala',[edge(a,0),edge(b,0),edge(b,10),edge(a,10)],this.stone);
      }
      if(id==='cristales')for(let i=0;i<9;i++){
        const angle=i*2.399,height=1.4+(i%4)*.7;
        const crystal=MeshBuilder.CreateCylinder('veta-cristal',{height,diameterTop:0,diameterBottom:1.2,tessellation:5},this.scene);
        crystal.position.set(n.x+Math.cos(angle)*8,n.y+height/2,n.z+Math.sin(angle)*8);
        crystal.rotation.z=Math.sin(angle)*.18;crystal.parent=root;crystal.material=this.crystal;crystal.isPickable=false;
      }
    }
    this.merge(root);
    this.hanging.push(new HangingLanterns(this.scene,root,this.secondaryDynamics,
      Object.values(TUNNEL_NODES).map(n=>({x:n.x,y:n.y+9.9,z:n.z,length:2})),this.dark,this.glow));
    const meshes=root.getChildMeshes();
    for(const light of this.scene.lights)light.excludedMeshes.push(...meshes);
    this.lamp=new PointLight('luz-explorador',Vector3.Zero(),this.scene);
    this.lamp.diffuse=new Color3(1,.84,.67);this.lamp.intensity=2.2;this.lamp.range=65;
    this.lamp.includedOnlyMeshes=meshes;
  }
  private disposeInterior():void{
    if(!this.interior)return;
    const meshes=new Set(this.interior.getChildMeshes());
    for(const light of this.scene.lights)light.excludedMeshes=light.excludedMeshes.filter(m=>!meshes.has(m));
    this.lamp?.dispose();this.lamp=null;
    for(let i=this.hanging.length-1;i>=0;i--)if(this.hanging[i].root===this.interior){this.hanging[i].dispose();this.hanging.splice(i,1);}
    this.interior.dispose(false,false);this.interior=null;
  }
  dispose():void{
    this.disposeInterior();
    for(const group of this.hanging)group.dispose();this.hanging.length=0;this.secondaryDynamics.dispose();
    for(const root of [...this.bridgeRoots,...this.trailRoots,...this.portals.values()])root.dispose(false,false);
    for(const mat of Object.values(this.bridgeMaterials))mat.dispose(false,true);
    for(const mat of [this.stone,this.deck,this.railing,this.glow,this.dark,this.crystal,this.signs])mat.dispose(false,true);
  }
}
