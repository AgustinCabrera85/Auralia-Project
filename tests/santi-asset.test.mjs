import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { FreeCamera, NullEngine, Scene, ImportMeshAsync, LoadAssetContainerAsync,
  MorphTarget, Quaternion, TransformNode, Vector3 } from '@babylonjs/core';
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
import { SANTI_COMBAT, SANTI_EXPRESSIONS, SANTI_LOCOMOTION, SANTI_NLA_ACTIONS,
  availableCombatAttacks, combatInputForKey } from '../src/game/SantiCatalog.ts';
// Like the controller below, transpile the actual modules without changing
// the application's bundler resolution or substituting mocks for water optics.
const blurFiles=['WaterOptics','SpeedMotionBlur'].map(name=>resolve('.test-build',`santi-${name}.mjs`));
mkdirSync(resolve('.test-build'),{recursive:true});
let SpeedBlurEnvelope,SpeedMotionBlur;
try{
  for(const [i,path] of ['world/water/WaterOptics','game/SpeedMotionBlur'].entries()){
    const source=readFileSync(new URL(`../src/${path}.ts`,import.meta.url),'utf8');
    const js=ts.transpileModule(source,{compilerOptions:{
      target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext
    }}).outputText.replace("from '../world/water/WaterOptics'","from './santi-WaterOptics.mjs'")
      .replace("from './InlandWaterSurface'","from '../src/world/water/InlandWaterSurface.ts'");
    writeFileSync(blurFiles[i],js);
  }
  ({SpeedBlurEnvelope,SpeedMotionBlur}=await import(pathToFileURL(blurFiles[1]).href));
}finally{
  for(const path of blurFiles)try{unlinkSync(path);}catch{}
}

const bytes=readFileSync(new URL('../public/assets/characters/santi/Santi_NLA_SK_Opt.glb',import.meta.url));
assert.equal(bytes.toString('ascii',0,4),'glTF');
const jsonLength=bytes.readUInt32LE(12);
const gltf=JSON.parse(bytes.toString('utf8',20,20+jsonLength));
assert.deepEqual(gltf.animations.map(action=>action.name).sort(),[...SANTI_NLA_ACTIONS].sort(),
  'every exported NLA action is registered');
assert.ok(!SANTI_COMBAT.attacks.includes(SANTI_COMBAT.sweep),
  'the sweep is exclusive to its dedicated button');
assert.deepEqual(availableCombatAttacks('unarmed'),SANTI_COMBAT.kicks,
  'bare hands use kick attacks');
assert.deepEqual(availableCombatAttacks('sword'),SANTI_COMBAT.swordAttacks,
  'sword attacks require the sword to be selected');
assert.deepEqual(availableCombatAttacks('pickaxe'),[],
  'tools do not expose sword attacks');
assert.equal(combatInputForKey('q','grounded',0),'attack');
assert.equal(combatInputForKey('q','airborne',1),'airKick',
  'Q after takeoff reaches the aerial kick instead of the grounded-only attack gate');
assert.equal(combatInputForKey('q','airborne',2),null,
  'Q cannot spend a third jump or restart the kick');
assert.equal(combatInputForKey('q','climbing',0),null);
assert.equal(combatInputForKey('f','airborne',1),null);
assert.equal(combatInputForKey('r','airborne',1),null);
const face=gltf.meshes.find(mesh=>mesh.name==='Santi_MeshData');
assert.ok(face);
for(const name of SANTI_EXPRESSIONS)
  assert.ok(face.extras.targetNames.includes(name),`facial expression ${name} exists`);

const engine=new NullEngine();
const scene=new Scene(engine);
scene.activeCamera=new FreeCamera('test-camera',new Vector3(0,2,-6),scene);
const blurEnvelope=new SpeedBlurEnvelope();
assert.equal(blurEnvelope.update(.016,false),0);
const sprintBlur=blurEnvelope.update(.12,true);
assert.ok(sprintBlur>0&&sprintBlur<.01,'double-Shift run gets only subtle blur');
blurEnvelope.triggerDoubleJump();
const jumpBlur=blurEnvelope.update(.016,false);
assert.ok(jumpBlur>.04,'double jump starts with a stronger blur impulse');
for(let i=0;i<25;i++)blurEnvelope.update(.016,false);
assert.ok(blurEnvelope.update(.016,false)<.001,
  'the jump blur and sprint blur both fade away');
const blurEffect=new SpeedMotionBlur(scene.activeCamera,engine);
blurEffect.triggerDoubleJump();blurEffect.update(.016,false);
assert.equal(blurEffect.active,true,'jump impulse attaches the postprocess');
for(let i=0;i<40;i++)blurEffect.update(.016,false);
assert.equal(blurEffect.active,false,'idle rendering detaches the postprocess');
blurEffect.update(.04,'gallop');
assert.equal(blurEffect.active,true,'galloping attaches the wind effect on dry land');
blurEffect.update(.04,false);
assert.equal(blurEffect.active,true,'the wind trails fade on release');
for(let i=0;i<35;i++)blurEffect.update(.04,false);
assert.equal(blurEffect.active,false,'the camera releases the gallop pass at rest');
blurEffect.dispose();
const url='data:application/octet-stream;base64,'+bytes.toString('base64');
const asset=await LoadAssetContainerAsync(url,scene);
assert.equal(asset.animationGroups.length,35);
assert.equal(asset.skeletons.length,1);
const body=asset.meshes.find(mesh=>mesh.name==='Santi_Mesh_primitive0');
assert.ok(body);
body.computeWorldMatrix(true);
const box=body.getBoundingInfo().boundingBox;
const height=box.maximumWorld.y-box.minimumWorld.y;
assert.ok(height>.9&&height<1.1,'body scale is measured before fitting the player collider');
const targets=new Set(asset.meshes.flatMap(mesh=>{
  const manager=mesh.morphTargetManager;
  return manager?Array.from({length:manager.numTargets},(_,i)=>manager.getTarget(i).name):[];
}));
assert.ok(targets.size>=52,'expression, action unit and viseme shape keys load');
for(const group of asset.animationGroups){
  assert.ok(group.targetedAnimations.length>0,`${group.name} has keyframes`);
  assert.ok(group.targetedAnimations.some(track=>{
    if(track.target instanceof MorphTarget)return false;
    const keys=track.animation.getKeys();
    return keys.length>1&&keys.some(key=>JSON.stringify(key.value)!==JSON.stringify(keys[0].value));
  }),`${group.name} changes a skeletal joint instead of exporting the rest pose`);
  for(const track of group.targetedAnimations){
    if(!(track.target instanceof MorphTarget))continue;
    assert.ok(track.animation.getKeys().every(key=>key.value===0),
      `${group.name} has only neutral morph tracks`);
  }
}
const idle=asset.animationGroups.find(group=>group.name==='Idle (1)');
const smile=Array.from({length:body.morphTargetManager.numTargets},
  (_,i)=>body.morphTargetManager.getTarget(i))
  .find(target=>target.name==='SF_01_FELIZ_SonrisaNatural');
assert.ok(idle&&smile);
for(const track of [...idle.targetedAnimations])
  if(track.target instanceof MorphTarget)idle.removeTargetedAnimation(track.animation);
smile.influence=.4;
idle.start(true);scene.render();
assert.equal(smile.influence,.4,'a skeletal NLA action leaves the chosen expression intact');
idle.stop();
for(const name of ['Idle (1)','Walking (6)','Run','Jumping','Climbing']){
  const group=asset.animationGroups.find(group=>group.name===name);
  assert.ok(group);
  group.start(false);
  scene.render();
  group.stop();
}
asset.dispose();

// Load the actual controller with the same Babylon scene and bundled GLB.
// The temporary ESM copies are TypeScript transpilation only; no browser is needed.
const runtimeDir=resolve('.test-build');
mkdirSync(runtimeDir,{recursive:true});
const modules=['SantiCatalog','traversalRules','SantiCharacter','CharacterTraversalController','GroundFootPlacement','BrisaliaSwordVisual'];
modules.push('SantiFlamePose','CarriedLantern','../world/materials/OutdoorGroundLight','../world/GpuAssets','../world/gpuAssetManifest');
const runtimeFiles=modules.map(name=>resolve(runtimeDir,`santi-${name.split('/').at(-1)}.mjs`));
for(const [index,name] of modules.entries()){
  const source=readFileSync(new URL(`../src/game/${name}.ts`,import.meta.url),'utf8');
  const javascript=ts.transpileModule(source,{compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext
  }}).outputText
    .replace("from './GroundFootPlacement'","from './santi-GroundFootPlacement.mjs'")
    .replace("from './traversalRules'","from './santi-traversalRules.mjs'")
    .replace("from './SantiCatalog'","from './santi-SantiCatalog.mjs'")
    .replace("from './SantiFlamePose'","from './santi-SantiFlamePose.mjs'")
    .replace("from './CarriedLantern'","from './santi-CarriedLantern.mjs'")
    .replace("from '../world/palace/PalaceLightLayers'","from '../src/world/palace/PalaceLightLayers.ts'")
    .replace("from '../world/materials/OutdoorGroundLight'","from './santi-OutdoorGroundLight.mjs'")
    .replace("from './SantiRiderPose'","from '../src/game/SantiRiderPose.ts'")
    .replace("from '../world/GpuAssets'","from './santi-GpuAssets.mjs'")
    .replace("from './gpuAssetManifest'","from './santi-gpuAssetManifest.mjs'")
    .replace("from './BrisaliaSwordVisual'","from './santi-BrisaliaSwordVisual.mjs'");
  writeFileSync(runtimeFiles[index],javascript);
}
try{
  globalThis.window={location:{search:''}};
  const {SantiCharacter}=await import(pathToFileURL(runtimeFiles[2]).href);
  const {CharacterTraversalController}=await import(pathToFileURL(runtimeFiles[3]).href);
  const parent=new TransformNode('test-player',scene);
  const managersBeforeSanti=new Set(scene.morphTargetManagers);
  let placementTarget,placementReleased=false;
  const placementDebug={register(target){placementTarget=target;
    return ()=>{placementReleased=true;};}};
  const santi=new SantiCharacter(scene,parent,url,placementDebug);
  assert.equal(await santi.load(),true);
  assert.equal(placementTarget.id,'santi.brisaliaSword');
  assert.deepEqual(placementTarget.defaults.positionCm,[-15.5,-1,-10]);
  assert.deepEqual(placementTarget.defaults.rotationDeg,[38,-1,10]);
  santi.blinkTime=-1000; // Isolate existing exact expression-count assertions.
  assert.equal(santi.actions.size,35);
  assert.ok(santi.shapeKeys.size>=52);
  // The leading idle shoe must follow the torso rather than pointing inward.
  // Only the ankle rotates: its pivot, knee and shin retain their source pose.
  const idlePose=santi.actions.get(SANTI_LOCOMOTION.idle);
  const at=node=>{node.computeWorldMatrix(true);return node.absolutePosition.clone();};
  for(const yaw of [0,.9,2.2])for(const fraction of [0,.25,.5,.75]){
    parent.rotation.y=yaw;idlePose.goToFrame(idlePose.from+(idlePose.to-idlePose.from)*fraction,true);
    const kneePose=santi.idleFeet.map(({foot})=>({node:foot.parent,rotation:foot.parent.rotationQuaternion.clone(),pivot:at(foot)}));
    santi.alignIdleAnkle();
    const right=at(santi.idleShoulders[1]).subtract(at(santi.idleShoulders[0]));
    const forward=new Vector3(-right.z,0,right.x).normalize();
    santi.idleFeet.forEach(({foot,toe,side},i)=>{
      assert.ok(kneePose[i].node.rotationQuaternion.equalsWithEpsilon(kneePose[i].rotation,1e-7),'idle ankle fix leaves tibia rotation intact');
      assert.ok(Vector3.Distance(at(foot),kneePose[i].pivot)<1e-5,'ankle pivot does not move');
      if(Vector3.Dot(at(foot).subtract(at(santi.idleFeet[1-i].foot)),forward)<=0)return;
      const heading=at(toe).subtract(at(foot));heading.y=0;heading.normalize();
      const angle=Math.atan2(forward.z*heading.x-forward.x*heading.z,Vector3.Dot(forward,heading));
      assert.ok(-side*angle<.001,'leading shoe no longer turns inward relative to the torso');
    });
  }
  parent.rotation.y=0;idlePose.goToFrame(idlePose.from,true);
  // Exercise the same after-animation hand grip and sword loading used in game.
  const sword=santi.swordVisual;
  assert.ok(sword);
  sword.importer=async(path,target)=>ImportMeshAsync(
    new Uint8Array(readFileSync(resolve('public'+path))),target,{pluginExtension:'.glb'});
  const hand=scene.getTransformNodeByName('mixamorig:RightHand');
  const middle=[1,2,3,4].map(index=>scene.getTransformNodeByName(
    `mixamorig:RightHandMiddle${index}`));
  santi.setLanternEquipped(true);
  const lamp=santi.carriedLight;
  const palaceLamp=santi.carriedPalaceLight;
  assert.ok(palaceLamp&&palaceLamp!==lamp&&palaceLamp.parent===lamp.parent);
  assert.equal(lamp.excludeWithLayerMask,palaceLamp.includeOnlyWithLayerMask);
  assert.ok(palaceLamp.includeOnlyWithLayerMask!==0,'interior shadows must be isolated from the landscape');
  assert.ok(lamp?.isEnabled()&&lamp.range>0,'equipped lantern emits from the hand');
  const cage=scene.getMeshByName('santi:linterna-jaula');
  const elbow=hand.parent,shoulder=elbow.parent;
  const carryNodes=[shoulder,elbow,hand,...middle.slice(0,3)];
  let sampled;
  const sample=scene.onAfterAnimationsObservable.add(()=>{sampled=carryNodes.map(n=>n.rotationQuaternion.clone());});
  for(const [moving,run,heading] of [[false,false,0],[true,false,.85],[true,true,-1.4]]){
    parent.rotation.y=heading;
    santi.update(.3,{mode:'grounded',moving,run,backward:false,sprint:false,feetY:0,jumpStarted:false});
    for(const fraction of [.15,.7]){
      const clip=santi.active;
      clip.goToFrame(clip.from+(clip.to-clip.from)*fraction,true);
      scene.render();
      const wrist=at(hand),upper=at(elbow).subtract(at(shoulder)),lower=wrist.subtract(at(elbow));
      const forward=new Vector3(Math.sin(heading),0,Math.cos(heading));
      const reach=upper.add(lower);
      assert.ok(Vector3.Dot(reach,forward)>.7*(upper.length()+lower.length()),'lantern reaches ahead of the shoulder');
      assert.ok(Vector3.Dot(upper.normalize(),lower.normalize())<.8,'carrying elbow retains a bend');
      const palm=Vector3.TransformNormal(new Vector3(0,0,1),hand.getWorldMatrix()).normalize();
      assert.ok(palm.y<-.95,'palm faces the ground');
      const forearmNormal=Vector3.TransformNormal(new Vector3(0,0,1),elbow.getWorldMatrix()).normalize();
      const wristTurn=Vector3.GetAngleBetweenVectorsOnPlane(forearmNormal,palm,lower);
      assert.ok(Math.abs(wristTurn)>Math.PI/4&&Math.abs(wristTurn)<Math.PI/3,
        'the wrist supplies 45 to 60 degrees of the palm-down turn');
      cage.computeWorldMatrix(true);lamp.computeTransformedInformation();
      const crown=lamp.getAbsolutePosition().clone();
      crown.y=cage.getBoundingInfo().boundingBox.maximumWorld.y;
      assert.ok(Vector3.Distance(crown,at(middle[0]))<.065&&crown.y<at(middle[0]).y&&crown.y>at(middle[2]).y,
        'the real top of the upright bail sits between the knuckles and curled fingers');
      assert.ok(Vector3.Dot(at(middle[3]).subtract(crown),forward)<0,'fingertip hooks back under the bail');
    }
  }
  santi.setLanternEquipped(false);assert.equal(santi.carriedLight,null);assert.equal(santi.carriedPalaceLight,null);
  assert.ok(carryNodes.every((node,i)=>node.rotationQuaternion.equalsWithEpsilon(sampled[i],1e-6)),
    'putting away the lantern restores the current animation sample');
  scene.onAfterAnimationsObservable.remove(sample);
  parent.rotation.y=0;
  santi.update(.3,{mode:'grounded',moving:false,run:false,backward:false,sprint:false,feetY:0,jumpStarted:false});
  santi.setLanternEquipped(true);assert.equal(santi.carriedLight,lamp,'equipment switching reuses the light');
  santi.setLanternEquipped(false);
  const fingerDistance=()=>{
    hand.computeWorldMatrix(true);
    for(const bone of middle)bone.computeWorldMatrix(true);
    const palm=Vector3.TransformCoordinates(middle[0].position.scale(.75),hand.getWorldMatrix());
    return Vector3.Distance(middle[3].getWorldMatrix().getTranslation(),palm);
  };
  scene.render();
  const openHand=fingerDistance();
  hand.computeWorldMatrix(true);
  const restingHand=hand.getWorldMatrix().getTranslation().clone();
  santi.setSwordLevel(3);await sword.whenReady();scene.render();
  assert.equal(sword.level,3);
  const heldRoot=sword.currentRoot;heldRoot.computeWorldMatrix(true);
  const calibratedOffset=sword.offsetMeters;
  const calibratedRotation=sword.rotationDegrees;
  assert.deepEqual([calibratedOffset.x,calibratedOffset.y,calibratedOffset.z],
    [-.155,-.01,-.1]);
  assert.deepEqual([calibratedRotation.x,calibratedRotation.y,calibratedRotation.z],
    [38,-1,10]);
  const originalPosition=heldRoot.position.clone();
  placementTarget.apply({positionCm:[5,-2,3],rotationDeg:[38,-1,10]});
  assert.ok(Vector3.Distance(heldRoot.position,originalPosition)>1,
    'the sword placement controls move the equipped model immediately');
  placementTarget.apply(placementTarget.defaults);
  assert.ok(heldRoot.position.equalsWithEpsilon(originalPosition,1e-5),
    'resetting the placement restores its original attachment');
  heldRoot.computeWorldMatrix(true);
  const handleAnchor=Vector3.TransformCoordinates(new Vector3(0,-.07,0),
    heldRoot.getWorldMatrix());
  sword.setRotationDegrees(20,35,-15);heldRoot.computeWorldMatrix(true);
  const turnedAnchor=Vector3.TransformCoordinates(new Vector3(0,-.07,0),
    heldRoot.getWorldMatrix());
  assert.ok(Vector3.Distance(handleAnchor,turnedAnchor)<1e-4,
    'rotation controls turn the sword around its grip without moving the handle');
  sword.setRotationDegrees(calibratedRotation.x,calibratedRotation.y,
    calibratedRotation.z);heldRoot.computeWorldMatrix(true);
  hand.computeWorldMatrix(true);
  const bladeAxis=Vector3.TransformNormal(Vector3.Up(),heldRoot.getWorldMatrix()).normalize();
  const handForward=Vector3.TransformNormal(Vector3.Right(),hand.getWorldMatrix()).normalize();
  assert.ok(Vector3.Dot(bladeAxis,handForward)>.98,
    'the sword blade is turned ninety degrees through the relaxed fist');
  const closedHand=fingerDistance();
  assert.ok(closedHand<openHand*.5,'equipping the sword closes Santi’s hand around its handle');
  const attack=santi.actions.get(SANTI_COMBAT.swordAttacks[0]);
  for(const {node} of sword.gripJoints){
    const key=attack.targetedAnimations.find(track=>track.target===node&&
      track.animation.targetProperty==='rotationQuaternion')?.animation.getKeys()[0]?.value;
    assert.ok(key instanceof Quaternion&&
      Math.abs(Quaternion.Dot(node.rotationQuaternion,key))>.99999,
    `${node.name} uses the authored sword-attack finger pose`);
  }
  hand.computeWorldMatrix(true);
  assert.ok(Math.abs(hand.getWorldMatrix().getTranslation().y-restingHand.y)<.1,
    'the sword grip leaves the arm relaxed at his side');
  santi.setSwordLevel(0);scene.render();
  assert.equal(sword.level,0);
  assert.ok(fingerDistance()>closedHand*1.5,'unequipping releases the grip');
  hand.computeWorldMatrix(true);
  assert.ok(Math.abs(hand.getWorldMatrix().getTranslation().y-restingHand.y)<.1,
    'unequipping restores the relaxed arm');
  const santiManagers=scene.morphTargetManagers.filter(manager=>!managersBeforeSanti.has(manager));
  assert.ok(santiManagers.length>0);
  assert.ok(santiManagers.every(manager=>manager.optimizeInfluencers&&manager.numMaxInfluencers===0),
    'character shaders process active facial weights instead of all exported targets');
  assert.ok(santiManagers.every(manager=>manager.numInfluencers<=3),
    'the default smile and both prepared eyelids fit the shader budget');
  assert.ok(santiManagers.some(manager=>manager.numInfluencers===3),
    'blink targets are active before the first blink');
  assert.ok(santiManagers.every(manager=>!manager.useTextureToStoreTargets),
    'ordinary expressions do not allocate an atlas containing every facial target');
  const jumpSpin=scene.getAnimationGroupByName('Santi Air Kick');
  assert.ok(jumpSpin,'the Q air attack has its own aerial copy of the kick');
  const rootTrack=group=>group.targetedAnimations.find(track=>
    track.target.name==='mixamorig:Hips'&&track.animation.targetProperty==='position');
  const aerialRoot=rootTrack(jumpSpin).animation;
  const attackRoot=rootTrack(santi.actions.get('Inside Crescent Kick')).animation;
  assert.notEqual(aerialRoot,attackRoot);
  assert.ok(aerialRoot.getKeys().every(key=>
    key.value.equals(aerialRoot.getKeys()[0].value)),
    'the airborne kick cannot add horizontal or vertical root displacement');
  assert.ok(attackRoot.getKeys().some(key=>key.value.z!==attackRoot.getKeys()[0].value.z),
    'pinning the aerial clip preserves the ground attack crouch');
  const loadedBody=scene.getMeshByName('Santi_Mesh_primitive0');
  assert.ok(loadedBody);
  loadedBody.computeWorldMatrix(true);
  const fitted=loadedBody.getBoundingInfo().boundingBox;
  assert.ok(Math.abs(fitted.maximumWorld.y-fitted.minimumWorld.y-3.8)<.02,
    'Santi is fitted to the gameplay collider');
  santi.update(.016,{mode:'grounded',moving:true,run:false,backward:false,
    sprint:false,feetY:0,jumpStarted:false});
  assert.ok(santi.actions.get('Walking (6)').isPlaying);
  santi.setSwordLevel(3);scene.render();
  assert.ok(fingerDistance()<openHand*.5,
    'the walking clip still holds the sword after sampling its open-hand keys');
  for(const {node} of sword.gripJoints){
    const key=attack.targetedAnimations.find(track=>track.target===node&&
      track.animation.targetProperty==='rotationQuaternion').animation.getKeys()[0].value;
    assert.ok(Math.abs(Quaternion.Dot(node.rotationQuaternion,key))>.99999,
      `${node.name} keeps the same sword grip while walking`);
  }
  santi.setSwordLevel(0);scene.render();
  santi.update(.2,{mode:'grounded',moving:true,run:true,backward:false,
    sprint:false,feetY:0,jumpStarted:false});
  assert.ok(santi.actions.get('Run').isPlaying);
  assert.equal(santi.actions.get('Run').speedRatio,1);
  santi.update(.016,{mode:'grounded',moving:true,run:true,sprint:true,backward:false,
    feetY:0,jumpStarted:false});
  assert.ok(santi.actions.get('Run').isPlaying);
  assert.equal(santi.actions.get('Run').speedRatio,2,
    'double Shift plays the same running animation twice as fast');
  santi.update(.016,{mode:'grounded',moving:true,run:true,sprint:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.equal(santi.actions.get('Run').speedRatio,1,
    'releasing Shift restores normal animation speed');
  santi.setSwordLevel(3);
  const swordRun={mode:'grounded',moving:true,run:true,sprint:false,
    backward:false,feetY:0,jumpStarted:false};
  for(let frame=0;frame<12;frame++){santi.update(.04,swordRun);scene.render();}
  const runGroup=santi.actions.get('Run');
  for(const heading of [0,Math.PI/2,-Math.PI/2]){
    parent.rotation.y=heading;
    for(let frame=0;frame<=10;frame++){
      runGroup.goToFrame(runGroup.from+(runGroup.to-runGroup.from)*frame/10,true);
      scene.render();parent.computeWorldMatrix(true);heldRoot.computeWorldMatrix(true);
      const outside=Vector3.TransformNormal(Vector3.Right(),
        parent.getWorldMatrix()).normalize();
      const blade=Vector3.TransformNormal(Vector3.Up(),
        heldRoot.getWorldMatrix()).normalize();
      assert.ok(Vector3.Dot(blade,outside)>.2&&blade.y<-.8,
        `the running blade points down and outside Santi at heading ${heading}, frame ${frame}`);
      const animatedWrist=santi.lastSwordWristBase;
      assert.ok(animatedWrist,'the running twist keeps the animation wrist pose');
      const twistedWrist=hand.rotationQuaternion.clone();
      const armAxis=Vector3.TransformNormal(hand.position,
        hand.parent.getWorldMatrix()).normalize();
      const fingerAxis=()=>Vector3.TransformNormal(middle[0].position,
        hand.getWorldMatrix()).normalize();
      const twistedAlignment=Vector3.Dot(fingerAxis(),armAxis);
      hand.rotationQuaternion.copyFrom(animatedWrist);
      hand.markAsDirty('rotationQuaternion');hand.computeWorldMatrix(true);
      const animatedAlignment=Vector3.Dot(fingerAxis(),armAxis);
      hand.rotationQuaternion.copyFrom(twistedWrist);
      hand.markAsDirty('rotationQuaternion');hand.computeWorldMatrix(true);
      assert.ok(Math.abs(twistedAlignment-animatedAlignment)<.005,
        `the running wrist stays in line with the forearm at frame ${frame}`);
    }
  }
  parent.rotation.y=0;santi.setSwordLevel(0);scene.render();
  assert.equal(santi.swordRunWristWeight,0,
    'unequipping releases the running wrist turn');
  const uphill={mode:'grounded',moving:true,run:false,sprint:false,backward:false,
    groundGrade:.6,feetY:2,jumpStarted:false};
  for(let i=0;i<15;i++)santi.update(.02,uphill);
  assert.ok(santi.actions.get('Walking (6)').isPlaying,'a walkable hillside keeps the walking gait');
  santi.update(.2,{...uphill,run:true});
  assert.ok(santi.actions.get('Run').isPlaying,'running on a hillside keeps the running gait');
  const runningTilt=scene.getTransformNodeByName('santi-slope-orientation');
  const runningForward=Vector3.TransformNormal(new Vector3(0,0,1),
    runningTilt.computeWorldMatrix(true)).normalize();
  assert.ok(Vector3.Dot(runningForward,new Vector3(0,.6,1).normalize())>.995,
    'the running model follows the uphill tangent instead of facing into the terrain');
  santi.update(.2,{...uphill,onStairs:true});
  assert.ok(santi.actions.get('Ascending Stairs').isPlaying,'a marked stair can use its authored gait');
  santi.update(.2,{...uphill,onStairs:true,run:true});
  assert.ok(santi.actions.get('Running Up Stairs').isPlaying);
  santi.update(.2,{...uphill,onStairs:true,run:true,sprint:true});
  assert.equal(santi.actions.get('Running Up Stairs').speedRatio,2);
  const lean=scene.getTransformNodeByName('santi-slope-orientation');
  assert.ok(Math.abs(lean.rotation.x+Math.atan(.6))<.02,
    'running uphill tilts the character along the ground instead of into the wall');
  for(const name of ['Ascending Stairs','Running Up Stairs','Climbing Ladder','Left Shimmy','Right Shimmy']){
    const keys=rootTrack(santi.actions.get(name)).animation.getKeys();
    assert.ok(keys[0].value.subtract(keys.at(-1).value).length()<.0001,
      `${name} has no accumulating root travel when looping`);
  }
  const hanging={...uphill,mode:'climbing',moving:false,climbVertical:0,climbSide:0};
  santi.update(.2,hanging);
  assert.ok(santi.actions.get('Hanging Idle').isPlaying);
  santi.update(.2,{...hanging,moving:true,climbSide:-1});
  assert.ok(santi.actions.get('Left Shimmy').isPlaying);
  santi.update(.2,{...hanging,moving:true,climbSide:1});
  assert.ok(santi.actions.get('Right Shimmy').isPlaying);
  santi.update(.2,{...hanging,moving:true,climbVertical:1});
  assert.ok(santi.actions.get('Climbing Ladder').isPlaying);
  santi.update(.2,{...hanging,moving:true,climbVertical:-1});
  assert.equal(santi.actions.get('Climbing Ladder').speedRatio,-1,'descending reverses the climbing cycle');
  const handNodes=['mixamorig:LeftHand','mixamorig:RightHand'].map(name=>scene.getTransformNodeByName(name));
  for(const normalY of [0,.1,.5])for(const [action,vertical,side] of [
    ['Hanging Idle',0,0],['Climbing Ladder',1,0],['Left Shimmy',0,-1],['Right Shimmy',0,1]
  ]){
    const wall={pointX:0,pointY:1.15,pointZ:.8,normalX:0,normalY,
      normalZ:-Math.sqrt(1-normalY*normalY)};
    const motion={...hanging,moving:vertical!==0||side!==0,climbVertical:vertical,
      climbSide:side,climbContact:wall};
    for(let i=0;i<30;i++)santi.update(1/60,motion);
    const group=santi.actions.get(action);
    const keys=rootTrack(group).animation.getKeys();
    assert.ok(keys.every(key=>key.value.subtract(keys[0].value).length()<.0001),
      `${action} cannot push the body into the wall within its cycle`);
    for(let sample=0;sample<=12;sample++){
      group.goToFrame(group.from+(group.to-group.from)*sample/12,true);group.pause();
      scene.render();
      const distances=handNodes.map(node=>{
        node.computeWorldMatrix(true);const p=node.getAbsolutePosition();
        return (p.y-wall.pointY)*wall.normalY+(p.z-wall.pointZ)*wall.normalZ;
      });
      assert.ok(Math.abs(Math.min(...distances)-.12)<.015,
        `${action} maintains hand contact at slope normal ${normalY}, frame ${sample}: ${distances}`);
    }
  }
  santi.update(.2,{...hanging,mode:'mantling',mantleProgress:.5});
  const mantle=santi.actions.get('Braced Hang To Crouch');
  assert.ok(Math.abs(mantle.getCurrentFrame()-(mantle.from+mantle.to)*.5)<.001,
    'ledge animation follows physical mantle progress');
  for(let i=0;i<20;i++)santi.update(.02,{...uphill,groundGrade:0,run:true});
  assert.ok(santi.actions.get('Run').isPlaying,'level travel resumes normal locomotion');
  assert.ok(lean.rotation.x<.01,'the visual tilt returns to upright');
  const runningJump=santi.actions.get('Running Jump');
  const fall=santi.actions.get('Falling Idle');
  const hipsTrack=runningJump.targetedAnimations.find(track=>
    track.target.name==='mixamorig:Hips'&&track.animation.targetProperty==='position');
  assert.ok(hipsTrack);
  assert.ok(hipsTrack.animation.getKeys().every(key=>
    JSON.stringify(key.value)===JSON.stringify(hipsTrack.animation.getKeys()[0].value)),
  'jump root motion stays with the physics controller');
  santi.update(.016,{mode:'airborne',moving:true,run:true,backward:false,
    feetY:.1,takeoffY:0,jumpStarted:true});
  assert.ok(runningJump.isPlaying,'running jump starts at takeoff');
  santi.update(.6,{mode:'airborne',moving:true,run:false,backward:false,
    feetY:2,jumpStarted:false});
  assert.ok(!fall.isPlaying,'normal running jump does not switch to falling');
  santi.update(.3,{mode:'airborne',moving:true,run:false,backward:false,
    feetY:.1,jumpStarted:false});
  assert.ok(!fall.isPlaying,'descent to the takeoff level stays in the jump');
  santi.update(.016,{mode:'grounded',moving:true,run:true,backward:false,
    feetY:0,jumpStarted:false});
  assert.ok(!fall.isPlaying,'level landing blends back to locomotion');
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.1,takeoffY:0,jumpStarted:true});
  const standingJump=santi.actions.get('Jumping');
  assert.ok(standingJump.isStarted&&!standingJump.isPlaying,
    'standing jump is sampled from physical time without looping');
  assert.ok(standingJump.animatables.every(animatable=>
    animatable.toFrame<standingJump.to*.6),
  'takeoff stops at the suspended pose before the landing frames');
  const takeoffFrame=standingJump.getCurrentFrame();
  santi.update(.2,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:1.7,jumpStarted:false});
  assert.ok(standingJump.getCurrentFrame()>takeoffFrame,
    'takeoff advances only once as Santi rises');
  santi.update(.25,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:2.2,jumpStarted:false});
  assert.ok(standingJump.isStarted&&!standingJump.isPlaying,
    'the suspended pose remains held by a paused animation');
  assert.ok(Math.abs(standingJump.getCurrentFrame()-standingJump.to*25/54)<1,
    'the paused animation remains on its airborne frame');
  santi.update(.35,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.4,jumpStarted:false});
  assert.ok(standingJump.isStarted&&!standingJump.isPlaying,
    'the suspended pose stays paused through physical descent');
  assert.ok(!fall.isPlaying,'standing jump keeps its suspended pose while descending');
  const hardLanding=santi.actions.get('Hard Landing');
  const landingRoot=rootTrack(hardLanding).animation.getKeys();
  const idleRoot=rootTrack(santi.actions.get('Idle (1)')).animation.getKeys()[0].value;
  assert.ok(landingRoot.every(key=>Math.abs(key.value.x-idleRoot.x)<1e-6&&
    Math.abs(key.value.y-idleRoot.y)<1e-6),
  'the impact keeps the body over the physics position instead of lunging forward and back');
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.35,jumpStarted:false,descending:true,groundDistance:.35});
  assert.ok(hardLanding.isStarted&&!hardLanding.isPlaying,
    'Santi bends into impact before physical contact');
  assert.ok(hardLanding.getCurrentFrame()<hardLanding.to*45/152,
    'the approach stays ahead of the landing contact frame');
  santi.update(.016,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.ok(hardLanding.isPlaying,'the grounded frame continues the impact pose');
  assert.ok(hardLanding.speedRatio>1,'landing recovery has its own timing');
  assert.ok(hardLanding.animatables.every(animatable=>
    Math.abs(animatable.fromFrame-hardLanding.to*45/152)<1),
  'landing starts at the authored foot-contact frame');
  assert.ok(Math.abs(hardLanding.getCurrentFrame()-hardLanding.to*45/152)<1,
    'the grounded frame does not begin upright');
  const contactFeet=['mixamorig:LeftFoot','mixamorig:RightFoot'].map(name=>{
    const foot=scene.getTransformNodeByName(name);foot.computeWorldMatrix(true);
    return foot.absolutePosition.y;
  });
  assert.ok(contactFeet.every(y=>y<.5),`the impact pose plants both feet: ${contactFeet}`);
  santi.update(.8,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.ok(santi.actions.get('Idle (1)').isPlaying,'idle resumes after landing recovery');
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.1,takeoffY:0,jumpStarted:true});
  santi.update(.45,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:2.2,jumpStarted:false});
  const firstJumpHover=standingJump.getCurrentFrame();
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:2.3,doubleJumpStarted:true,jumpStarted:false});
  assert.ok(!jumpSpin.isStarted,'stationary double Space must never select the Q air attack');
  assert.ok(standingJump.isStarted&&!standingJump.isPlaying,
    'stationary double jump samples Jumping from the second vertical impulse');
  assert.ok(standingJump.getCurrentFrame()<firstJumpHover,
    'the second jump restarts its takeoff instead of holding the first jump pose');
  assert.equal(santi.combatState,null,'the second jump does not start a grounded combo or movement lock');
  const secondTakeoffFrame=standingJump.getCurrentFrame();
  santi.update(.2,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:3.3,jumpStarted:false});
  assert.ok(standingJump.getCurrentFrame()>secondTakeoffFrame,'the second jump advances with physical time');
  santi.update(.4,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:3.8,jumpStarted:false});
  assert.ok(Math.abs(standingJump.getCurrentFrame()-firstJumpHover)<1,
    'the second jump holds the suspended pose until ground contact');
  santi.update(.016,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.ok(hardLanding.isPlaying,'double jump also recovers on landing');
  santi.update(.8,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:0,jumpStarted:false});
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.1,takeoffY:0,jumpStarted:true});
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.2,jumpStarted:false,doubleJumpStarted:true,airKickStarted:true});
  const earlySpinLanding=santi.update(.016,{mode:'grounded',moving:false,run:false,
    backward:false,feetY:0,jumpStarted:false});
  assert.equal(earlySpinLanding?.kind,'standing',
    'early ground contact ends the airborne kick immediately');
  assert.equal(jumpSpin.isStarted,false);
  assert.ok(Math.abs(hardLanding.getCurrentFrame()-hardLanding.to*45/152)<1,
    'the aerial kick enters the landing contact pose, never its ground attack recovery');
  santi.update(.8,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:0,jumpStarted:false});
  santi.update(.016,{mode:'airborne',moving:true,run:false,backward:false,
    feetY:.1,takeoffY:0,jumpStarted:true});
  santi.update(.2,{mode:'airborne',moving:true,run:false,backward:false,
    feetY:1.8,doubleJumpStarted:true,jumpStarted:false});
  assert.equal(jumpSpin.isStarted,false,'the directed double jump retains its travelling animation');
  const movingDoubleLanding=santi.update(.016,{mode:'grounded',moving:true,
    movementIntent:true,run:true,sprint:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.equal(movingDoubleLanding,null,
    'holding movement after a double jump skips the stationary landing hold');
  assert.ok(santi.actions.get('Run').isPlaying,
    'moving double jump blends directly into running');
  santi.update(.016,{mode:'airborne',moving:true,run:false,backward:false,
    feetY:.1,takeoffY:0,jumpStarted:true});
  santi.update(.2,{mode:'airborne',moving:true,run:false,backward:false,
    feetY:1.8,doubleJumpStarted:true,jumpStarted:false});
  const walkingDoubleLanding=santi.update(.016,{mode:'grounded',moving:true,
    movementIntent:true,run:false,sprint:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.equal(walkingDoubleLanding,null);
  assert.ok(santi.actions.get('Walking (6)').isPlaying,
    'moving double jump can also blend directly into walking');
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.1,takeoffY:0,jumpStarted:true});
  santi.update(.4,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:-1.6,jumpStarted:false});
  assert.ok(fall.isPlaying,'falling starts only after a significant lower drop');
  santi.update(.016,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:-1.6,jumpStarted:false});
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:10,takeoffY:10,jumpStarted:false});
  santi.update(.3,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:4,jumpStarted:false});
  santi.update(.016,{mode:'airborne',moving:false,run:false,backward:false,
    feetY:.8,jumpStarted:false,descending:true,groundDistance:.8});
  const highFallRoll=santi.actions.get(SANTI_COMBAT.highFallRoll);
  assert.ok(highFallRoll.isStarted&&!highFallRoll.isPlaying,
    'a high fall prepares the roll before the feet touch');
  santi.update(.016,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.ok(highFallRoll.isPlaying,'a high drop automatically starts Falling To Roll');
  assert.ok(highFallRoll.animatables.every(animatable=>
    animatable.fromFrame>highFallRoll.to*.1),
  'high-fall roll begins at its ground-contact frames');
  assert.equal(santi.playAction('Kicking'),false,
    'the high-fall roll cannot be interrupted by another attack');
  santi.update(2,{mode:'grounded',moving:false,run:false,backward:false,
    feetY:0,jumpStarted:false});
  assert.equal(santi.setExpression('SF_06_EMOCION_Sorpresa',.6),true);
  scene.render();
  const surprise=santi.shapeKeys.get('SF_06_EMOCION_Sorpresa');
  assert.ok(surprise.every(target=>target.influence===.6),
    'skeletal locomotion leaves the facial expression intact');
  assert.equal(santi.setShapeKey('SF_01_FELIZ_SonrisaNatural',.3),true);
  assert.ok(santiManagers.some(manager=>manager.numInfluencers===4),
    'active-target optimization still supports blending multiple facial shapes');
  assert.ok(surprise.every(target=>target.influence===.6));
  assert.ok(santiManagers.every(manager=>!manager.useTextureToStoreTargets),
    'two active expressions fit the vertex-attribute budget');
  santi.setExpression(null);
  for(const name of SANTI_EXPRESSIONS.slice(0,5))santi.setShapeKey(name,.2);
  assert.ok(santiManagers.some(manager=>manager.useTextureToStoreTargets),
    'complex blends use texture storage instead of exceeding vertex attributes');
  for(const name of SANTI_EXPRESSIONS.slice(0,5))
    assert.ok(santi.shapeKeys.get(name).every(target=>target.influence===.2),
      'changing storage never truncates the requested facial blend');
  santi.setExpression('SF_06_EMOCION_Sorpresa',.6);
  assert.ok(santiManagers.every(manager=>!manager.useTextureToStoreTargets),
    'returning to one expression releases complex-blend texture storage');
  const grounded={mode:'grounded',moving:false,run:false,sprint:false,
    backward:false,feetY:0,jumpStarted:false,doubleJumpStarted:false};
  const settleCombat=()=>santi.update(5,grounded);
  const spinOrientation=scene.getTransformNodeByName('santi-spin-orientation');
  const hipsNode=scene.getTransformNodeByName('mixamorig:Hips');
  const kickFootNode=scene.getTransformNodeByName('mixamorig:RightFoot');
  const spinMotion={...grounded,mode:'airborne',feetY:2,movementIntent:true};
  const beginAirKick=()=>{
    settleCombat();
    santi.update(0,{...spinMotion,jumpStarted:true,takeoffY:0});
    santi.update(0,{...spinMotion,doubleJumpStarted:true,airKickStarted:true});
  };
  for(const heading of [0,Math.PI/2,-Math.PI+.2]){
    parent.rotation.y=heading;
    beginAirKick();
    // Sample the source's raised-foot contact frame through the real controller.
    const impactTime=.56*(.54-.4)/(.65-.4);
    for(let elapsed=0;elapsed<impactTime;){
      const dt=Math.min(1/60,impactTime-elapsed);
      santi.update(dt,spinMotion);scene.render();elapsed+=dt;
    }
    hipsNode.computeWorldMatrix(true);kickFootNode.computeWorldMatrix(true);
    const kick=kickFootNode.getAbsolutePosition().subtract(hipsNode.getAbsolutePosition());
    const forwardDot=(kick.x*Math.sin(heading)+kick.z*Math.cos(heading))/Math.hypot(kick.x,kick.z);
    assert.ok(forwardDot>.99,
      `the spinning kick impacts ahead of the player at heading ${heading}, dot=${forwardDot}`);
    assert.ok(spinOrientation.rotation.y<-Math.PI,
      'facing the impact forward follows the original turn instead of correcting in reverse');
  }
  parent.rotation.y=0;
  beginAirKick();
  let previousYaw=0,totalTurn=0;
  for(let elapsed=0;elapsed<.7;elapsed+=.02){
    santi.update(.02,spinMotion);
    const yaw=spinOrientation.rotation.y;
    let delta=yaw-previousYaw;
    while(delta>Math.PI)delta-=Math.PI*2;
    while(delta<-Math.PI)delta+=Math.PI*2;
    assert.ok(delta<=1e-6,'the extra turn never reverses, including its return to forward');
    totalTurn+=delta;previousYaw=yaw;
  }
  assert.ok(Math.abs(totalTurn+Math.PI*2)<1e-5,'the faster turn completes exactly one extra revolution');
  assert.equal(spinOrientation.rotation.y,0);
  beginAirKick();
  santi.update(.12,spinMotion);
  const earlyYaw=spinOrientation.rotation.y;
  santi.update(.016,grounded);
  assert.ok(spinOrientation.rotation.y<earlyYaw,
    'early touchdown finishes the rotation in the same direction');
  settleCombat();
  assert.equal(spinOrientation.rotation.y,0,'landing does not leave subsequent attacks turned sideways');
  // Full Space -> Space input path, including vertical movement reported by the
  // physics controller even though no horizontal movement key is held.
  for(const hz of [30,60,144]){
    settleCombat();
    const dt=1/hz,avatar=new CharacterTraversalController();avatar.teleport(0,0,0);
    const flat={ground:(x,z,origin,max)=>origin>=0&&origin-max<=0?
      {height:0,normalY:1}:null,solidTop:()=>null,wall:()=>null,
      headroom:()=>true,canMove:()=>true,fallbackHeight:()=>0};
    const frame=(key='')=>{
      const command=combatInputForKey(key,avatar.mode,avatar.jumpCount);
      const jumpPressed=key===' ',airKickPressed=command==='airKick';
      const beforeMode=avatar.mode,beforeJumps=avatar.jumpCount,beforeY=avatar.position.y;
      const moving=avatar.step(dt,{moveX:0,moveZ:0,forwardX:0,forwardZ:1,
        horizontal:0,vertical:0,run:false,sprint:false,jumpPressed,airKickPressed},flat);
      const doubleJumpStarted=(jumpPressed||airKickPressed)&&beforeJumps===1&&avatar.jumpCount===2;
      santi.update(dt,{...grounded,mode:avatar.mode,moving,movementIntent:false,
        feetY:avatar.position.y,takeoffY:beforeY,
        jumpStarted:beforeMode==='grounded'&&jumpPressed&&avatar.mode==='airborne',
        doubleJumpStarted,airKickStarted:doubleJumpStarted&&airKickPressed});
    };
    frame(' ');
    for(let elapsed=0;elapsed<.2;elapsed+=dt)frame();
    const beforeSecondJump=avatar.position.y;
    frame(' ');
    assert.equal(avatar.jumpCount,2);
    assert.ok(avatar.position.y>beforeSecondJump,'second Space gives a vertical impulse');
    assert.equal(avatar.airKickActive,false,'second Space does not enable attack physics');
    assert.ok(standingJump.isStarted&&!standingJump.isPlaying);
    for(let elapsed=0;avatar.mode==='airborne'&&elapsed<3;elapsed+=dt){
      assert.ok(!jumpSpin.isStarted,'double Space never plays the aerial kick');
      assert.equal(spinOrientation.rotation.y,0,'double Space does not rotate the character');
      assert.equal(avatar.position.x,0);assert.equal(avatar.position.z,0);
      frame();
    }
    assert.equal(avatar.mode,'grounded');
    assert.equal(avatar.jumpCount,0);
  }
  // Exercise the same Q command through physics and the real animation controller.
  for(const stationary of [false,true])for(const hz of [30,60,144]){
    settleCombat();
    const dt=1/hz;
    const avatar=new CharacterTraversalController();avatar.teleport(0,0,0);
    const flat={ground:(x,z,origin,max)=>origin>=0&&origin-max<=0?
      {height:0,normalY:1}:null,solidTop:()=>null,wall:()=>null,
      headroom:()=>true,canMove:()=>true,fallbackHeight:()=>0};
    const frame=(key='',moveX=0,moveZ=stationary?0:1)=>{
      const command=combatInputForKey(key,avatar.mode,avatar.jumpCount);
      const jumpPressed=key===' ',airKickPressed=command==='airKick';
      const beforeMode=avatar.mode,beforeJumps=avatar.jumpCount,beforeY=avatar.position.y;
      const moving=avatar.step(dt,{moveX,moveZ,forwardX:1,forwardZ:0,
        horizontal:0,vertical:stationary?0:1,run:!stationary,sprint:false,jumpPressed,airKickPressed},flat);
      const doubleJumpStarted=(jumpPressed||airKickPressed)&&beforeJumps===1&&avatar.jumpCount===2;
      santi.update(dt,{...grounded,mode:avatar.mode,moving,movementIntent:!stationary,run:!stationary,
        feetY:avatar.position.y,takeoffY:beforeY,
        descending:avatar.mode==='airborne'&&avatar.position.y<beforeY,
        groundDistance:avatar.mode==='airborne'?avatar.position.y:null,
        jumpStarted:beforeMode==='grounded'&&jumpPressed&&avatar.mode==='airborne',
        doubleJumpStarted,airKickStarted:doubleJumpStarted&&airKickPressed});
    };
    frame(' ',stationary?0:1,0);
    for(let elapsed=0;elapsed<.12;elapsed+=dt)frame('',stationary?0:1,0);
    const beforeKick={...avatar.position};
    frame('q');
    assert.equal(avatar.jumpCount,2,'Space then Q spends the second jump');
    assert.ok(avatar.position.y>beforeKick.y,'Q applies the second vertical impulse');
    assert.equal(avatar.airKickActive,true);
    assert.ok(jumpSpin.isStarted&&!jumpSpin.isPlaying,
      'airborne Q starts the sampled spinning kick even with a direction held');
    assert.ok(jumpSpin.animatables.every(animatable=>
      animatable.fromFrame>=jumpSpin.to*.39&&animatable.toFrame<=jumpSpin.to*.66),
      'Q keeps only the airborne portion of the kick');
    assert.equal(santi.combatState,null,'airborne Q does not start a ground attack');
    const firstSpinFrame=jumpSpin.getCurrentFrame();
    for(let elapsed=dt;elapsed+dt<.55;elapsed+=dt){
      frame('q');
      assert.equal(avatar.jumpCount,2);
      assert.ok(Math.abs(avatar.position.x-beforeKick.x)<1e-6&&
        Math.abs(avatar.position.z-beforeKick.z)<1e-6,
        'the aerial kick stays in place despite previous running inertia and held steering');
    }
    assert.ok(jumpSpin.getCurrentFrame()>firstSpinFrame,
      'repeated Q presses do not rewind the aerial animation');
    for(let elapsed=0;avatar.mode==='airborne'&&elapsed<3;elapsed+=dt)frame('q');
    assert.equal(avatar.mode,'grounded','repeated Q cannot keep the character flying');
    assert.equal(avatar.airKickActive,false);
    assert.equal(avatar.jumpCount,0,'landing restores the second jump');
    assert.ok(santi.actions.get(stationary?'Hard Landing':'Run').isPlaying,
      'Q lands into recovery or held running according to movement input');
  }
  // A stationary jump on sloping ground must land crouched at the same place.
  settleCombat();
  const slopeAvatar=new CharacterTraversalController();
  const slope=.28,groundHeight=(x,z)=>slope*z;
  slopeAvatar.teleport(0,groundHeight(0,0),0);
  const slopeWorld={ground:(x,z,origin,max)=>{
    const height=groundHeight(x,z);
    return origin>=height&&origin-max<=height?
      {height,normalY:1/Math.hypot(1,slope)}:null;
  },solidTop:()=>null,wall:()=>null,headroom:()=>true,canMove:()=>true,
  fallbackHeight:groundHeight};
  const hipNode=scene.getTransformNodeByName('mixamorig:Hips');
  const headNode=scene.getTransformNodeByName('mixamorig:Head');
  const soles=['mixamorig:LeftFoot','mixamorig:RightFoot'].map(name=>scene.getTransformNodeByName(name));
  const originalDeltaTime=engine.getDeltaTime;
  engine.getDeltaTime=()=>1000/60;
  let slopeApproach=false,slopeImpact=false,impactFrame=-1;
  const settlingFeet=[];
  for(let frame=0;frame<100;frame++){
    const dt=1/60,beforeY=slopeAvatar.position.y,beforeMode=slopeAvatar.mode;
    slopeAvatar.step(dt,{moveX:0,moveZ:0,forwardX:0,forwardZ:1,
      horizontal:0,vertical:0,run:false,sprint:false,jumpPressed:frame===0},slopeWorld);
    const p=slopeAvatar.position;
    parent.position.set(p.x,p.y,p.z);
    const distance=p.y-groundHeight(p.x,p.z);
    santi.update(dt,{mode:slopeAvatar.mode,moving:false,run:false,sprint:false,
      backward:false,feetY:p.y,takeoffY:beforeY,
      jumpStarted:beforeMode==='grounded'&&slopeAvatar.mode==='airborne',
      descending:slopeAvatar.mode==='airborne'&&p.y<beforeY,
      groundDistance:slopeAvatar.mode==='airborne'?distance:null});
    santi.updateGroundContact(dt,slopeAvatar.mode==='grounded',slopeWorld,{x:0,z:0});
    scene.render();
    if(slopeAvatar.mode==='airborne'&&hardLanding.isStarted&&!hardLanding.isPlaying)
      slopeApproach=true;
    if(beforeMode==='airborne'&&slopeAvatar.mode==='grounded'){
      slopeImpact=true;impactFrame=frame;
      assert.ok(slopeApproach,'impact animation starts before the physical landing');
      for(const node of [hipNode,headNode,...soles])node.computeWorldMatrix(true);
      const footY=Math.min(...soles.map(node=>node.absolutePosition.y));
      assert.ok(headNode.absolutePosition.y-footY<2.1,
        'the body is flexed at contact rather than landing upright');
      assert.ok(Math.abs(footY-p.y)<.5,
        `the planted foot stays near the sloped support: ${JSON.stringify({footY,player:p,frame:hardLanding.getCurrentFrame()})}`);
    }
    hipNode.computeWorldMatrix(true);
    assert.ok(Math.hypot(hipNode.absolutePosition.x-p.x,hipNode.absolutePosition.z-p.z)<.2,
      `stationary slope jump cannot move the model away from its collider at frame ${frame}: ${JSON.stringify({hip:hipNode.absolutePosition.asArray(),player:p})}`);
    if(impactFrame>=0&&frame-impactFrame<48){
      for(const node of soles)node.computeWorldMatrix(true);
      settlingFeet.push(soles.map(node=>node.absolutePosition.clone()));
    }
  }
  engine.getDeltaTime=originalDeltaTime;
  assert.ok(slopeImpact);
  assert.ok(Math.hypot(slopeAvatar.position.x,slopeAvatar.position.z)<1e-6);
  assert.ok(settlingFeet.length>=40);
  assert.ok(settlingFeet.every((feet,i)=>i===0||feet.every((foot,side)=>
    Vector3.Distance(foot,settlingFeet[i-1][side])<.22)),
  'feet settle continuously through impact, recovery and the return to idle');
  parent.position.set(0,0,0);
  settleCombat();
  for(const hz of [30,60,144]){
    settleCombat();
    const dt=1/hz;
    const traversal=new CharacterTraversalController();
    traversal.teleport(0,0,0);
    const flat={ground:(x,z,origin,max)=>origin>=0&&origin-max<=0?
      {height:0,normalY:1}:null,solidTop:()=>null,wall:()=>null,
      headroom:()=>true,canMove:()=>true,fallbackHeight:()=>0};
    const move={moveX:1,moveZ:0,forwardX:1,forwardZ:0,horizontal:0,
      vertical:1,run:true,sprint:false,jumpPressed:false};
    const tick=()=>{
      traversal.setAttackHold(santi.combatState?.remainingSeconds??0);
      const moving=traversal.step(dt,move,flat);
      santi.update(dt,{...grounded,moving,movementIntent:true,run:true});
    };
    assert.equal(santi.requestAttack('unarmed'),true);
    const first=santi.combatState;
    assert.ok(first.remainingSeconds<santi.actionDuration('Kicking'),
      'the combat clip has a brisker playback rate');
    assert.equal(santi.requestAttack('unarmed'),true,'Q during a strike queues the next hit');
    assert.equal(santi.requestAttack('unarmed'),false,'mashing cannot queue a whole combo');
    assert.equal(santi.playAction(SANTI_COMBAT.roll),false,
      'a queued combo cannot be interrupted by a roll');
    assert.equal(santi.playAction(SANTI_COMBAT.sweep),false,
      'the dedicated sweep cannot interrupt a strike');
    let firstElapsed=0;
    while(santi.combatState?.serial===first.serial&&firstElapsed<3){
      tick();firstElapsed+=dt;
    }
    assert.ok(firstElapsed>first.remainingSeconds*.7&&firstElapsed<first.remainingSeconds*.85,
      'the next hit waits for impact, then skips the first recovery');
    assert.ok(santi.actions.get('Inside Crescent Kick').isPlaying,
      'the buffered press links directly into the second kick');
    assert.equal(santi.actions.get('Idle (1)').isPlaying,false,
      'the combo never inserts an idle between hits');
    assert.equal(santi.actions.get('Run').isPlaying,false,
      'held movement cannot replace the combat animation');
    const second=santi.combatState;
    assert.equal(santi.requestAttack('unarmed'),true);
    for(let t=0;santi.combatState?.serial===second.serial&&t<3;t+=dt)tick();
    assert.ok(santi.actions.get('Kicking').isPlaying,'a third press reaches the finishing kick');
    assert.ok(santi.actions.get('Kicking').speedRatio>1.2);
    const finisher=santi.combatState;
    for(let t=0;santi.combatState&&t<3;t+=dt)tick();
    assert.equal(santi.combatState,null,'without another press the chain ends');
    assert.ok(Math.abs(traversal.position.x)<1e-6&&Math.abs(traversal.position.z)<1e-6,
      'all three kick animations remain planted even with movement held');
    tick();
    assert.ok(traversal.position.x>0,'movement resumes immediately after the final recovery');
    assert.ok(santi.actions.get('Run').isPlaying,'recovery blends back to the held run');
    assert.equal(santi.requestAttack('unarmed'),true);
    assert.ok(santi.actions.get('Kicking').isPlaying,'a later combo restarts from its first hit');
    assert.ok(santi.combatState.serial>finisher.serial);
  }
  settleCombat();
  // A buffered press on the finisher waits for its full recovery, then starts over.
  santi.requestAttack('unarmed');santi.requestAttack('unarmed');
  santi.update(santi.combatState.remainingSeconds*.8,grounded);
  santi.requestAttack('unarmed');
  santi.update(santi.combatState.remainingSeconds*.82,grounded);
  const finalHit=santi.combatState;
  santi.requestAttack('unarmed');
  santi.update(finalHit.remainingSeconds*.9,grounded);
  assert.equal(santi.combatState.serial,finalHit.serial,
    'a new combo cannot cancel the finisher recovery');
  santi.update(finalHit.remainingSeconds*.11,grounded);
  assert.notEqual(santi.combatState.serial,finalHit.serial);
  settleCombat();
  santi.requestAttack('unarmed');santi.requestAttack('unarmed');
  santi.prepareCombat('unarmed',false);
  settleCombat();
  assert.equal(santi.combatState,null,'opening a menu or losing focus clears the queued hit');
  assert.equal(santi.requestAttack('pickaxe'),false,'a selected tool cannot start a combat chain');
  assert.equal(santi.requestAttack('sword'),true);
  assert.ok(santi.actions.get('Two Hand Sword Combo').isPlaying);
  santi.requestAttack('sword');
  const swordStart=santi.combatState;
  santi.update(swordStart.remainingSeconds*.9,grounded);
  assert.ok(santi.actions.get('Great Sword High Spin Attack').isPlaying,
    'the selected sword links its combo into the spinning finisher');
  santi.requestAttack('sword');
  santi.prepareCombat('unarmed',true);
  santi.update(.2,grounded);
  assert.equal(santi.combatState,null,'unequipping the sword cancels active and queued sword attacks');
  assert.equal(santi.actions.get('Great Sword High Spin Attack').isPlaying,false);
  santi.requestAttack('unarmed');santi.requestAttack('unarmed');
  santi.update(.02,{...grounded,mode:'airborne',feetY:1,takeoffY:1});
  assert.equal(santi.combatState,null,'leaving the ground cancels the chain');
  settleCombat();
  for(const name of SANTI_COMBAT.attacks){
    assert.equal(santi.playAction(name),true);
    assert.ok(santi.actions.get(name).isPlaying,`${name} is available to gameplay`);
    assert.equal(santi.playAction(name),false,
      'a raw action cannot restart before its animation ends');
    santi.update(santi.actionDuration(name)+.02,grounded);
  }
  assert.equal(santi.playAction(SANTI_COMBAT.sweep),true);
  assert.equal(santi.playAction(SANTI_COMBAT.sweep),false,
    'sweep cannot restart before its animation ends');
  assert.equal(santi.playAction(SANTI_COMBAT.roll),false,
    'sweep cannot be interrupted by roll');
  assert.equal(santi.requestAttack('unarmed'),false,
    'a sweep cannot buffer an unrelated combat chain');
  santi.update(santi.actions.get(SANTI_COMBAT.sweep).getLength()+.02,
    {mode:'grounded',moving:false,run:false,backward:false,feetY:0,jumpStarted:false});
  assert.equal(santi.playAction(SANTI_COMBAT.roll),true);
  assert.equal(santi.playAction(SANTI_COMBAT.roll),false,
    'roll cannot restart before its animation ends');
  assert.equal(santi.playAction('Kicking'),false,
    'roll cannot be interrupted by an attack');
  assert.equal(santi.requestAttack('sword'),false,
    'a roll cannot buffer a sword combo');
  santi.update(santi.actions.get(SANTI_COMBAT.roll).getLength()+.02,
    {mode:'grounded',moving:false,run:false,backward:false,feetY:0,jumpStarted:false});
  assert.equal(santi.playAction(SANTI_COMBAT.sweep),true,
    'sweep is available again after roll finishes');
  for(const name of [...SANTI_COMBAT.kicks,SANTI_COMBAT.sweep,
    SANTI_COMBAT.roll,SANTI_COMBAT.highFallRoll]){
    const group=santi.actions.get(name);
    const track=group.targetedAnimations.find(entry=>
      entry.target.name==='mixamorig:Hips'&&entry.animation.targetProperty==='position');
    assert.ok(track);
    const first=track.animation.getKeys()[0].value;
    assert.ok(track.animation.getKeys().every(key=>
      key.value.x===first.x&&key.value.y===first.y),
    `${name} keeps the visual aligned with the player collider`);
    if(name===SANTI_COMBAT.sweep)
      assert.ok(track.animation.getKeys().every(key=>key.value.z===first.z),
        'the held slope-slide pose has no authored forward drift');
  }
  santi.update(santi.actionDuration(SANTI_COMBAT.sweep)+.02,grounded);
  const slideGroup=santi.actions.get(SANTI_COMBAT.sweep);
  const startSlide=slideGroup.start.bind(slideGroup);
  let slideStarts=0;
  slideGroup.start=(...args)=>{slideStarts++;return startSlide(...args);};
  const slideAngle=55*Math.PI/180;
  const downhill={x:-Math.SQRT1_2,z:-Math.SQRT1_2};
  parent.rotation.y=Math.atan2(downhill.x,downhill.z);
  const slideHeight=(x,z)=>-Math.tan(slideAngle)*(x*downhill.x+z*downhill.z);
  const slideWorld={...slopeWorld,fallbackHeight:slideHeight};
  const sliding={...grounded,mode:'airborne',moving:true,sliding:true,
    slideGrade:Math.tan(slideAngle)};
  let heldFrame=0;
  for(let frame=0;frame<150;frame++){
    const distance=4*frame/60;
    parent.position.set(downhill.x*distance,slideHeight(downhill.x*distance,downhill.z*distance),
      downhill.z*distance);
    santi.update(1/60,{...sliding,feetY:parent.position.y});
    santi.updateGroundContact(1/60,false,slideWorld,{x:0,z:0});scene.render();
    assert.ok(slideGroup.isStarted&&!slideGroup.isPlaying,
      'the slope slide holds its sampled pose instead of playing a loop');
    if(frame===60){
      heldFrame=slideGroup.getCurrentFrame();
      const tilt=scene.getTransformNodeByName('santi-slope-orientation');
      const forward=Vector3.TransformNormal(new Vector3(0,0,1),
        tilt.computeWorldMatrix(true)).normalize();
      const terrainTangent=new Vector3(downhill.x,-Math.tan(slideAngle),downhill.z).normalize();
      assert.ok(Vector3.Dot(forward,terrainTangent)>.995,
        'the visual slide axis follows the downhill surface tangent');
      const footGap=['mixamorig:LeftFoot','mixamorig:RightFoot'].map(name=>{
        const foot=scene.getTransformNodeByName(name);foot.computeWorldMatrix(true);
        return foot.absolutePosition.y-slideHeight(foot.absolutePosition.x,foot.absolutePosition.z);
      });
      assert.ok(Math.min(...footGap)>.02&&Math.min(...footGap)<.25,
        `the lower shoe stays close to the hillside: ${footGap}`);
      assert.ok(Math.abs(parent.position.y-slideHeight(parent.position.x,parent.position.z))<1e-6,
        'visual slide support leaves the physical player position unchanged');
    }
    if(frame>60)assert.ok(Math.abs(slideGroup.getCurrentFrame()-heldFrame)<.01,
      'the slide remains on its low pose for as long as the slope continues');
  }
  assert.equal(slideStarts,1,'the slide clip starts only once on a long slope');
  assert.ok(Math.abs((heldFrame-slideGroup.from)/(slideGroup.to-slideGroup.from)-.45)<.01,
    'the sustained slide holds the authored low pose');
  santi.update(.05,{...sliding,sliding:false,feetY:parent.position.y});
  santi.update(1/60,{...sliding,feetY:parent.position.y});
  assert.equal(slideStarts,1,'one uneven frame does not restart the slide');
  santi.update(.2,{...grounded,feetY:parent.position.y});
  assert.ok(Math.abs(scene.getTransformNodeByName('santi-slope-orientation').position.y)<.4,
    'the temporary slide support offset releases smoothly on solid ground');
  assert.ok(Math.abs(scene.getTransformNodeByName('santi-slope-orientation').rotation.x)<.1,
    'the model eases back upright after leaving the slope');
  parent.rotation.y=0;
  parent.position.set(0,0,0);
  assert.ok(santi.actions.get(SANTI_LOCOMOTION.idle).isPlaying,
    'leaving the slope blends back to grounded locomotion');
  assert.ok(!santi.actions.get(SANTI_COMBAT.highFallRoll).isPlaying,
    'sliding downhill does not count as a twelve-metre free fall');
  slideGroup.start=startSlide;
  // Real exported eyelids, while a skeletal action and a facial expression run.
  santi.setExpression('SF_01_FELIZ_SonrisaNatural',.22);
  scene.render();
  const blinkStorage=santiManagers.map(manager=>manager.useTextureToStoreTargets);
  const blinkInfluencers=santiManagers.map(manager=>manager.numInfluencers);
  for(const hz of [30,60,144]){
    santi.blinkTime=0;santi.repeatBlink=true;
    let peak=0,returned=false;
    for(let t=0;t<.5;t+=1/hz){
      santi.update(1/hz,grounded);scene.render();
      const left=santi.shapeKeys.get('SF_AU45_Blink_L').map(t=>t.influence);
      const right=santi.shapeKeys.get('SF_AU45_Blink_R').map(t=>t.influence);
      assert.deepEqual(left,right,'both eyelids move together on every primitive');
      peak=Math.max(peak,...left);if(peak>.95&&left.every(v=>v<.00001))returned=true;
      assert.ok(santi.shapeKeys.get('SF_01_FELIZ_SonrisaNatural').every(t=>t.influence===.22));
      assert.deepEqual(santiManagers.map(manager=>manager.numInfluencers),blinkInfluencers,
        'blinking never changes the shader influencer count');
      assert.deepEqual(santiManagers.map(manager=>manager.useTextureToStoreTargets),blinkStorage,
        'blinking never rebuilds morph storage');
    }
    assert.ok(peak>.95&&returned,`blink closes and reopens at ${hz} FPS`);
    assert.ok(santi.blinkTime< -2,'the next spontaneous blink waits several seconds');
  }
  santi.setShapeKey('SF_AU45_Blink_L',.4);santi.blinkTime=0;santi.repeatBlink=true;
  for(let i=0;i<30;i++)santi.update(1/60,grounded);
  assert.ok(santi.shapeKeys.get('SF_AU45_Blink_L').every(t=>t.influence===.4),
    'automatic blinking restores a manually authored eyelid pose');
  const abilityBinding={file:'santi',clip:'Sword And Shield Casting',speed:1.2,blendSeconds:.12};
  assert.equal(santi.hasAbilityAnimation(abilityBinding),true);
  assert.equal(santi.hasAbilityAnimation({...abilityBinding,clip:'missing ultimate'}),false);
  assert.equal(santi.startAbilityAnimation(abilityBinding),true);
  assert.equal(santi.requestAttack('sword'),false,'Q cannot overwrite a special');
  assert.equal(santi.playAction(SANTI_COMBAT.roll),false,'R cannot overwrite a special');
  santi.sampleAbilityAnimation(abilityBinding,.4);santi.update(.1,grounded);scene.render();
  assert.ok(Math.abs(santi.actions.get(abilityBinding.clip).getCurrentFrame()-
    (santi.actions.get(abilityBinding.clip).from+.4*1.2*(santi.actions.get(abilityBinding.clip).to-santi.actions.get(abilityBinding.clip).from)/santi.actions.get(abilityBinding.clip).getLength()))<.02,`special follows simulation time: ${santi.actions.get(abilityBinding.clip).getCurrentFrame()}`);
  santi.endAbilityAnimation();assert.equal(santi.actionBusy,false);
  const abilityAsset=await LoadAssetContainerAsync(url,scene);
  abilityAsset.animationGroups.forEach(g=>g.stop());
  assert.equal(santi.installAbilityAnimation(abilityAsset,{...abilityBinding,file:'/assets/matching-rig.glb'}),true,
    'an explicitly bound clip can be retargeted onto the same rig');
  assert.equal(santi.installAbilityAnimation({...abilityAsset,skeletons:[]},
    {...abilityBinding,file:'/assets/roots-are-not-a-rig.glb'}),false,'FX meshes cannot replace a character rig');
  abilityAsset.dispose();
  assert.equal(santi.hasAbilityAnimation({...abilityBinding,file:'/assets/matching-rig.glb'}),true);
  assert.equal(santi.requestAttack('sword'),true,'normal combat resumes after release');
  santi.dispose();
  assert.equal(placementReleased,true,'disposing Santi unregisters its debug placement target');
  assert.equal(santi.isReady,false);
  assert.deepEqual(new Set(scene.morphTargetManagers),managersBeforeSanti,
    'disposing Santi releases all owned morph managers instead of retaining their buffers');
}finally{
  delete globalThis.window;
  for(const file of runtimeFiles)unlinkSync(file);
}
scene.dispose();engine.dispose();
console.log('Santi GLB: 35 NLA actions, skeleton, scale and facial shape keys: OK');
