// Run in a loaded /?qa game, using the normal streamed terrain, GLB and traversal controller.
export async function verifyLagoonPresentation(world) {
  const check = (value, why) => { if (!value) throw new Error(why); };
  const shore = world.geographicWorld.destination('nacar');
  await world.travelGeographic(shore.arrival.x, shore.arrival.z, shore.name, shore);
  const monster = world.lagoonMonster, player = world.player.position;
  const terrain = world.traversalWorld(world.zones.get('brisalia'));
  const tick = (target=player) => monster.update(1/60,target,true,false,terrain);
  for(let i=0;i<400 && !monster.asset;i++) {
    tick(); await new Promise(r=>setTimeout(r,25));
  }
  check(monster.asset,'loaded skinned monster');
  monster.reset();
  const seen = new Set();
  let contacts=0, largestFootError=0, retreatStep=0, impacts=0;
  const away = player.clone(); away.z += 50;
  for(let i=0;i<650;i++){
    tick();
    const status=monster.feet.status;
    for(const foot of status.feet) if(foot.lift<.03) {
      contacts++; largestFootError=Math.max(largestFootError,Math.abs(foot.error));
    }
    if(monster.fx.spray.some(s=>s.mesh.isEnabled()))impacts++;
    for(const claw of monster.fx.claws) if(claw.trail.isEnabled())seen.add(claw.side);
    if(monster.fx.rings.some(r=>r.isEnabled()))seen.add('grab');
  }
  check(contacts>500 && largestFootError<.25,'feet meet the shore: '+largestFootError);
  check(seen.size===3 && impacts>0,'three attack effects and contact splash');
  const arm=monster.asset.transformNodes.find(n=>n.name==='Brazo.L');
  const previous=arm.rotationQuaternion.clone();
  monster.strike(12000,player,Math.atan2(monster.root.position.x-player.x,monster.root.position.z-player.z),8);
  tick();
  const dot=Math.abs(previous.x*arm.rotationQuaternion.x+previous.y*arm.rotationQuaternion.y+
    previous.z*arm.rotationQuaternion.z+previous.w*arm.rotationQuaternion.w);
  check(dot>.998,'hurt begins at the previous arm pose: '+dot);
  const hold=monster.elapsed,position=monster.root.position.clone();
  monster.update(.1,away,true,true,terrain);
  check(monster.elapsed===hold && monster.root.position.equals(position),'pause freezes the encounter');
  const start=monster.root.position.clone();
  for(let i=0;i<480;i++){
    const heading=monster.root.rotation.y; tick(away);
    retreatStep=Math.max(retreatStep,Math.abs(monster.root.rotation.y-heading));
  }
  check(retreatStep>0 && retreatStep<=3.1/60+.0001,'retreat turns at a bounded rate');
  check(Math.hypot(monster.root.position.x+211,monster.root.position.z-36)<.2 &&
    Math.hypot(start.x+211,start.z-36)>4,'monster walks home after turning');
  const attacker=monster.root.position.clone();attacker.z-=1;
  monster.strike(12001,attacker,0,40);
  const defeat=monster.clip;
  check(defeat?.name==='15_Derrota' && monster.health===0,'lethal hit selects the authored defeat');
  const duration=defeat.getLength();
  monster.update(duration/2,player,true,false,terrain);
  monster.strike(12002,attacker,0,40);
  monster.update(duration,player,true,true,terrain);
  check(monster.elapsed===duration/2 && !monster.active,'pause and repeated hits preserve the defeat');
  monster.update(duration/2,player,true,false,terrain);
  check(monster.root.isEnabled() && monster.elapsed===duration,'last defeat frame is displayed');
  const track=defeat.targetedAnimations.find(t=>t.target===arm&&t.animation.targetProperty==='rotationQuaternion');
  check(arm.rotationQuaternion.equalsWithEpsilon(track.animation.evaluate(defeat.to),.0001),'the final authored pose is applied');
  tick();tick();
  check(!monster.root.isEnabled() && !monster.clip,'the defeated monster leaves the encounter once');
  monster.update(1/60,away,false,false,terrain);
  check(!monster.fx.rings.some(r=>r.isEnabled()) && !monster.fx.claws.some(c=>c.trail.isEnabled()),
    'effects are cleared outside the encounter');
  return {contacts,largestFootError,attackEffects:[...seen],retreatStep,defeatSeconds:duration};
}

export async function verifyNacarSwimToIsland(world) {
  const cx=1625,cz=-583,ux=Math.sqrt(3)/2,uz=-.5;
  const x=cx+ux*25,z=cz+uz*25;
  await world.travelGeographic(x,z);
  const zone=world.zones.get('brisalia'),sea=world.geographicWorld.waterAt(x,z).level;
  world.traversal.teleport(x,sea-1.35,z);
  world.player.position.set(x,sea-1.35,z);
  world.camera.setTarget(world.player.position.clone().addInPlaceFromFloats(0,1.25,0),false,false,true);
  world.camera.alpha=Math.atan2(uz,ux);world.camera.beta=1.5;
  world.pressed.add('w');
  const modes=new Set();let closest=Infinity,clearance=Infinity;
  try {
    for(let i=0;i<420;i++){
      world.update(1/60);
      world.updateCameraOcclusion(1/60,zone);
      world.camera.getViewMatrix(true);
      const eye=world.camera.position, p=world.player.position;
      modes.add(world.traversal.mode);
      closest=Math.min(closest,Math.hypot(eye.x-p.x,eye.z-p.z,eye.y-(p.y+1.25)));
      clearance=Math.min(clearance,eye.y-world.geographicWorld.surface.heightAt(eye.x,eye.z));
      if(world.traversal.mode==='grounded'&&(p.x-cx)*ux+(p.z-cz)*uz < -4)break;
    }
  } finally {world.pressed.delete('w');}
  if(!modes.has('swimming')||!modes.has('grounded')||closest<4||clearance<.2)
    throw new Error(JSON.stringify({modes:[...modes],closest,clearance,position:world.player.position.asArray()}));
  const dog=world.dogo.root,original=dog.position.clone(),eye=world.camera.position;
  const mesh=dog.getChildMeshes().find(m=>m.getTotalVertices()>0),mask=mesh.layerMask;
  dog.position.set(eye.x,eye.y-.68,eye.z);
  world.updateCameraBodyVisibility();
  if(mesh.layerMask!==0)throw new Error('dog muzzle intersects the near plane');
  dog.position.copyFrom(original);dog.position.x+=10;
  world.updateCameraBodyVisibility();
  if(mesh.layerMask!==mask)throw new Error('dog stays hidden after leaving the camera');
  dog.position.copyFrom(original);
  return {modes:[...modes],closest,clearance};
}
