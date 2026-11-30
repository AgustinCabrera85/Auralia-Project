// Run in an isolated /?qa game with the normal Babylon loader and streamed terrain.
export async function verifySkeletonEncounters(world) {
  const check = (ok, message) => { if (!ok) throw new Error(message); };
  const manager = world.skeletons;
  const terrain = world.traversalWorld(world.zones.get('brisalia'));
  const player = world.player.position;
  const camp = async (x, z, expected) => {
    await world.travelGeographic(x, z);
    for (let frame = 0; frame < 400; frame++) {
      world.update(1 / 60);
      manager.update(0, player, true, false, terrain);
      const visible = [...manager.enemies].filter(([,enemy]) => enemy.root.isEnabled()).map(([slot])=>slot);
      if (visible.length === expected.length && expected.every(id => visible.includes(id))) return;
      if (frame % 3 === 0) {
        world.scene.render();
        await new Promise(resolve => setTimeout(resolve, 40));
      }
    }
    throw new Error('Spawn mismatch at ' + [x,z] + ': ' + [...manager.enemies.values()]
      .filter(enemy => enemy.root.isEnabled()).map(enemy => enemy.variant));
  };
  const variants = ['directo', 'gancho', 'armadura'];
  const impactTimes = [11 / 30, 19 / 30, 28 / 30];
  const contacts = [];
  const knockBack = world.traversal.knockBack;
  const stats = world.store.adventure;
  const coins = world.store.state.inventory.copper;
  // This test runs on a disposable QA save.
  stats.defeatedUntil={};stats.xp=0;stats.health=100;
  world.store.state.discoveredPlaces=world.store.state.discoveredPlaces.filter(id=>id!=='cofre-ruina');
  const party=[...variants,'directo-2'];
  try {
    manager.reset();
    await camp(-1614, 1561, party);
    const rigs = variants.map(id => manager.enemies.get(id).asset);
    const duplicate=manager.enemies.get('directo-2');
    check(rigs[0].skeletons[0]!==duplicate.asset.skeletons[0],'Independent rigs');
    const body=actor=>actor.root.getChildMeshes().find(m=>m.skeleton);
    check(body(duplicate).geometry===body(manager.enemies.get('directo')).geometry,'Shared mesh geometry');
    for(const [i,variant] of variants.entries()){
      const mesh=body(manager.enemies.get(variant));
      mesh.computeWorldMatrix(true);
      const bounds=mesh.getBoundingInfo().boundingBox;
      const metres=(bounds.maximumWorld.y-bounds.minimumWorld.y)*1.4/3.8;
      check(Math.abs(metres-(i===2?2.10:1.70))<.012,'Physical scale '+variant+' '+metres);
    }
    const chest=manager.treasure.root.position.clone();
    check(manager.openTreasure(chest)&&world.store.state.inventory.copper===coins,'Guard locks loot');
    for (const [index, id] of variants.entries()) {
      const enemy = manager.enemies.get(id);
      const attacker = enemy.root.position.clone();
      attacker.z += 1.7;
      enemy.enter(enemy.home.x, enemy.home.z);
      enemy.root.rotation.y = 0;
      const tick = (dt = 1 / 60, paused = false) => enemy.update(dt, manager.time, attacker, paused, terrain);
      const impacts = [];
      world.hurtGrace=0;
      world.traversal.knockBack = () => impacts.push(enemy.elapsed);
      tick();
      check(enemy.action === enemy.type.attack, 'Melee selection: ' + id);
      tick(.7, true);
      check(enemy.elapsed === 0 && !impacts.length, 'Paused wind-up: ' + id);
      for (let frames = 0; frames < 240 && enemy.action === enemy.type.attack; frames++) tick();
      check(impacts.length === 1 && Math.abs(impacts[0] - impactTimes[index]) <= 1 / 60 + .0001, 'Impact timing: ' + id);
      contacts.push(impacts[0]);
      if (id !== 'directo') {
        enemy.play('Cubrirse', true);
        tick(.4);
        const hp = enemy.hp;
        manager.strike(8000 + index, attacker, Math.PI, 8, terrain);
        check(enemy.hp === hp, 'Frontal guard: ' + id);
      }
      const ability = { id: 1, definition: {id: 'forest_roots'}, hits: new Set(),
        plan: {center: enemy.root.position.clone()}, profile: {radius: .2, damageMultiplier: 1, push: 0, immobilize: .5} };
      const hp = enemy.hp;
      for(let retry = 0; retry < 2; retry++) world.abilities.targets.impact(ability, 0, 1, () => true);
      check(enemy.hp === hp - 1 && enemy.held === .5 && enemy.action === 'Recibir_golpe', 'Ability hit: ' + id);
      manager.strike(8100 + index, attacker, Math.PI, 99, terrain);
      check(enemy.hp === 0 && enemy.action === 'Morir', 'Melee defeat: ' + id);
      const cloud=enemy.cloud, origin=enemy.root.position;
      check(cloud && Math.hypot(cloud.emitter.x-origin.x,cloud.emitter.z-origin.z)<3 &&
        cloud.emitter.y>=origin.y && cloud.getCapacity()===140, 'Full-body Shadowgrabber ash source: '+id);
      tick(.35);
      check(!enemy.active && enemy.root.isEnabled() && Math.abs(enemy.root.scaling.y-.5)<.001,'Half-scale at 350 ms');
      tick(.5,true);
      check(enemy.elapsed===.35 && cloud.updateSpeed===0,'Pause freezes shrink and cloud');
      tick(.35);
      check(!enemy.root.isEnabled() && enemy.cloud===cloud,'Ash outlives the body at 700 ms');
      const xp=stats.xp;
      tick(1.31);tick();
      check(!enemy.root.isEnabled() && !enemy.cloud && xp===stats.xp,'Cloud release and single kill credit: '+id);
    }
    check(stats.xp===86 && stats.health<110,'XP, player damage and level increase');
    check(manager.openTreasure(chest) && !manager.openTreasure(chest) &&
      world.store.state.inventory.copper===coins+6,'Guardian reward is collectible once');
    const spare=duplicate.root.position.clone();spare.z+=1;
    duplicate.root.rotation.y=0;duplicate.update(0,manager.time,spare,false,terrain);
    manager.strike(8900,spare,Math.PI,1,terrain);
    const wounded=duplicate.hp;
    check(wounded===duplicate.type.hp-1 && duplicate.alerted,'Remaining guard is wounded and alerted');
    // Leaving and returning immediately must not revive the group.
    manager.update(0, player, false, false, terrain);
    manager.update(0, player, true, false, terrain);
    check(duplicate.hp===wounded && duplicate.alerted,'State survives leaving the camp');
    check(variants.every(id => !manager.enemies.get(id).root.isEnabled()), 'Early respawn');
    manager.update(121, player, true, true, terrain);
    check(variants.every(id => !manager.enemies.get(id).root.isEnabled()), 'Respawn during pause');
    manager.update(121, player, true, false, terrain);
    world.store.advanceAdventure(121);
    check(variants.every(id => !manager.enemies.get(id).root.isEnabled()), 'Respawn in view');
    await camp(-1531, 1284, ['directo','gancho','directo-2']);
    await camp(-766, 1210, ['gancho','armadura','gancho-2']);
    await camp(-1679, 2284, ['directo','directo-2']);
    await camp(-1614, 1561, party);
    check(variants.every((id, i) => manager.enemies.get(id).asset === rigs[i] &&
      manager.enemies.get(id).hp === manager.enemies.get(id).type.hp), 'Reused rigs and restored health');
    manager.update(0,player,false,false,terrain);
    manager.update(46,player,false,false,terrain);
    check(manager.enemies.size===0 && manager.models.sources.size===0 && rigs.every(r=>r.rootNodes[0]?.isDisposed()??true),'Distant rig release');
    await camp(-1614,1561,party);
    check(manager.enemies.get('directo').asset!==rigs[0], 'Rebuild after eviction');
    return { camps: 4, variants, contacts, xp:stats.xp };
  } finally {
    world.traversal.knockBack = knockBack;
    manager.reset();
  }
}

// Exercise normal HUD actions, old-save migration and Santi's recovery on defeat.
export async function verifyAdventureProgress(game) {
  const {world,store,hud,repository}=game;
  const check=(ok,reason)=>{if(!ok)throw new Error(reason);};
  const {GameStore}=await import('/src/domain/GameStore.ts');
  const legacy=structuredClone(store.state);
  delete legacy.adventure;
  const migrated=new GameStore({load:()=>legacy,save:()=>{},clear:()=>{}});
  check(migrated.adventure.health===100&&migrated.adventure.xp===0&&migrated.adventure.rations===3,'Old-save supplies');

  const safe=world.geographicWorld.spawn;
  await world.travelGeographic(safe.x,safe.z);
  for(let i=0;i<30;i++)world.update(1/60);
  const s=store.adventure;
  s.rations=1;s.health=60;s.food=55;s.rest=30;
  hud.open('equip');
  const press=id=>{
    const button=document.querySelector(`#panel-content [data-action="${id}"]`);
    check(button&&!button.disabled,'Visible action '+id);
    button.click();
  };
  press('eat');
  check(s.health===75&&s.food===90&&s.rations===0,'Food heals and consumes a ration once');
  const clock=world.climate.frame.elapsedHours;
  press('provisions');press('rest');
  check(s.rations===4&&s.food===80&&s.rest===100&&world.climate.frame.elapsedHours===clock+6,'Town supplies and rest');
  hud.close();
  const progress=new GameStore(repository).adventure;
  check(progress.rations===s.rations&&progress.health===s.health&&progress.xp===s.xp&&progress.rest===s.rest,'Persistent progress');
  const xp=s.xp;
  await world.travelGeographic(-1614,1551);
  for(let i=0;i<100;i++){
    world.update(1/60);
    if(world.skeletons.threatened(world.player.position))break;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  const rest=s.rest;
  check(world.campAction('rest').includes('enemigos')&&s.rest===rest,'Hostiles prevent resting');
  s.health=1;world.hurtGrace=0;world.enemyHit(0,1,8);
  for(let i=0;i<300&&world.geographyLoading;i++)await new Promise(resolve=>setTimeout(resolve,50));
  check(!world.geographyLoading&&Math.hypot(world.player.position.x-safe.x,world.player.position.z-safe.z)<1&&
    s.health>1&&s.xp===xp,'Defeat returns Santi to Brisalia with XP');
  return {health:s.health,xp:s.xp,rations:s.rations,rest:s.rest};
}
