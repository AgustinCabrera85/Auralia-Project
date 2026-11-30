// Run in an isolated /?qa game after startup, with the render loop paused.
export async function verifyFaunaMount(world) {
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const fauna = world.fauna, horse = fauna.horse, town = world.geographicWorld.town;
  const tick = count => {
    for (let i = 0; i < count; i++) world.update(.04);
    world.scene.render();
  };
  const key = (name, down) =>
    window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', {key: name, bubbles: true}));
  const interact = () => { key('e', true); key('e', false); };
  await world.travelGeographic(town.x + 14, town.z + 30);
  fauna.restoreHorse();
  world.abilityFocus = true;
  for (let i = 0; i < 200 && (!horse.seat || !horse.placed || !world.santi.isReady); i++) {
    tick(1);
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  check(horse.seat && horse.placed, 'The local horse loads on traversable ground');
  const p = horse.root.position, terrain = world.traversalWorld(world.zones.get('brisalia'));
  verifyHorseFeeding(horse,terrain,world.scene,check);
  world.traversal.teleport(p.x - 2.7, p.y, p.z);
  tick(2);
  for (const dog of [false, true]) {
    const contacts = fauna.walkerWorld(terrain, dog);
    check(!contacts.canMove(p.x + 4, p.z, p.x - 4, p.z, p.y), 'A ground actor cannot cross the horse in a single step');
  }
  const top = fauna.walkerWorld(terrain).ground(p.x, p.z, p.y + 7, 6, 0);
  check(top && top.height > p.y + 3, 'A descent from above meets the back');
  const joint = name => world.santi.loaded.transformNodes.find(n => n.name === 'mixamorig:' + name);
  const point = node => node.computeWorldMatrix(true).getTranslation();
  const right = () => horse.root.right.normalize();
  const offset = name => {
    const delta = point(joint(name)).subtract(point(horse.seat)), axis = right();
    return delta.x * axis.x + delta.y * axis.y + delta.z * axis.z;
  };
  const checkSeat = () => {
    const left = offset('LeftLeg'), right = offset('RightLeg');
    for(const side of ['Left','Right']){
      const knee=point(joint(side+'Leg')),hip=point(joint(side+'UpLeg')),foot=point(joint(side+'Foot'));
      const toe=point(joint(side+'ToeBase')).subtract(foot),forward=horse.root.forward;
      check(Math.abs(offset(side+'Leg'))>.62 && Math.abs(offset(side+'Leg'))<.84 &&
        hip.y-knee.y>.33 && knee.y-foot.y>.63,'Thighs slope down and calves follow both flanks');
      check(toe.x*forward.x+toe.z*forward.z>.26 && Math.abs(offset(side+'ToeBase')-offset(side+'Foot'))<.10,
        'Both shoes point forward');
    }
    check(left*right<0 && Math.abs(Math.abs(left)-Math.abs(right))<.11,'Legs are centered across the back');
    const dy = point(joint('Hips')).y - point(horse.seat).y;
    check(dy > .18 && dy < .49, 'The pelvis rests at sitting height');
  };
  const torsoReach=()=>point(joint('Head')).subtract(point(joint('Hips'))).dot(horse.root.forward);
  const mount=side=>{
    interact();let crossed=false,braced=false;
    let planted,previousKnee;
    const moving=side<0?'Right':'Left',support=side<0?'Left':'Right';
    for(let i=0;i<115&&fauna.phase!=='montado';i++){
      tick(1);
      if(fauna.phase!=='subiendo')continue;
      const ankle=point(joint(moving+'Foot')),seat=point(horse.seat);
      const t=fauna.seatWeight,knee=point(joint(moving+'Leg'));
      if(t>.21&&t<.31){
        const foot=point(joint(support+'Foot'));
        planted??=foot;
        check(foot.subtract(planted).length()<.13,'The takeoff foot stays planted through the crouch');
      }
      if(t>.25&&t<.55)
        check(point(joint('LeftHand')).subtract(point(joint('RightHand'))).length()>.60,'The two grips stay apart');
      if(t>.58&&t<.89){
        check(knee.y<point(joint('Hips')).y-.14,'The swinging knee stays below the waist');
        if(previousKnee)check(knee.subtract(previousKnee).length()<.48,'The knee follows a continuous arc');
        previousKnee=knee;
      }
      if(fauna.seatWeight>.65 && Math.abs(offset(moving+'Foot'))<.43 && ankle.y>seat.y+.15){
        crossed=true;braced=offset(support+'Foot')*side>.65 && point(joint(support+'Foot')).y<seat.y-.4;
      }
    }
    check(fauna.phase==='montado'&&crossed&&braced,
      'One leg clears the croup while the other stays on entry side '+side+' ('+[fauna.phase,crossed,braced]+')');
    checkSeat();
  };
  mount(-1);
  const launch = p.clone();
  const horseJoint = name => horse.root.getChildTransformNodes().find(node => node.name === name);
  const hoof = horseJoint('Ant_Izq_4');
  const restingHoof = point(hoof).y - launch.y;
  key(' ',true);tick(1);
  check(fauna.airborne && p.y>launch.y && horse.current?.name==='Salto','Space launches the mounted horse');
  interact();
  tick(9);
  const apex = p.y;
  check(point(hoof).y - apex > restingHoof + .28,'Front hooves tuck relative to the body');
  for (const side of ['Izq', 'Der']) {
    const upperArm = horseJoint('Ant_' + side + '_0');
    const carpus = point(horseJoint('Ant_' + side + '_2'));
    const toe = point(horseJoint('Ant_' + side + '_4'));
    const rotation = horse.current.targetedAnimations.find(({target, animation}) =>
      target === upperArm && animation.targetProperty === 'rotationQuaternion');
    const neutral = rotation.animation.getKeys()[0].value;
    const angle = 2 * Math.acos(Math.min(1, Math.abs(upperArm.rotationQuaternion.dot(neutral))));
    check(angle < .20 && carpus.y < point(upperArm).y && toe.y + .42 < carpus.y,
      'The shoulder stays quiet while the lower foreleg folds under the chest');
  }
  check(fauna.phase==='montado' && Math.abs(point(joint('Hips')).y-point(horse.seat).y)<.65,
    'The rider stays seated through the jump');
  key(' ',false);key(' ',true);
  tick(8);
  check(p.y<apex && fauna.airborne,'A second press in the air does not restart the jump');
  tick(22);key(' ',false);
  check(!fauna.airborne && p.subtract(launch).length()<.06,'Holding Space lands once at the same spot');
  try {
    key('w', true);
    let upright=0;
    for (const gait of ['Paso', 'Trote', 'Galope']) {
      if (gait === 'Trote') key('Shift', true);
      if (gait === 'Galope') {
        await new Promise(resolve => setTimeout(resolve, 350));
        key('Shift', false); key('Shift', true);
        key('Shift', false); key('Shift', true);
      }
      const start = p.clone();
      for (let i = 0; i < 5; i++) { tick(1); checkSeat(); }
      if(gait==='Paso')upright=torsoReach();
      if(gait==='Trote'){
        const lifts=[fauna.riderMotion.bounce];
        for(let i=0;i<7;i++) { tick(1);lifts.push(fauna.riderMotion.bounce); }
        check(Math.max(...lifts)-Math.min(...lifts)>.025,'The rider absorbs both beats of the trot');
      }
      if(gait==='Galope')check(torsoReach()>upright+.27,'The rider leans toward the mane at a gallop');
      check(horse.current?.name === gait, 'Expected ' + gait + ', got ' + horse.current?.name);
      const speed = Math.hypot(p.x - start.x, p.z - start.z) / (gait==='Trote'?.48:.2);
      const expected = {Paso: 3.73 / 1.57, Trote: 31.5, Galope: 46}[gait];
      check(Math.abs(speed - expected) < .05, gait + ' travel speed was ' + speed);
      check(gait === 'Galope' ? world.speedMotionBlur.gallopStrength > .65 : world.speedMotionBlur.gallopStrength < .001,
        'Only forward gallop brings up the wind effect');
    }
  } finally {
    key('w', false); key('Shift', false);
  }
  // Place just one obstruction at a time. A ray from the horse's center misses both.
  const block = fraction => {
    const yaw = fauna.yaw, d = fraction * horse.scale;
    const cx = p.x + Math.sin(yaw) * d, cz = p.z + Math.cos(yaw) * d;
    return {...terrain, wall: (x, y, z) => Math.hypot(x - cx, z - cz) < .6 ? {distance: .1} : null};
  };
  const yaw = fauna.yaw, parked = p.clone();
  check(fauna.step(.05, 0, 1, true, true, block(.435)) !== 'Galope' && p.equals(parked),
    'Holding sprint against an obstruction stops movement and gallop feedback');
  const wallNormal=p.constructor.Forward();wallNormal.set(Math.sin(yaw),0,Math.cos(yaw));
  const wallOffset=horse.scale*(.435+.055)+.01;
  const facingWall={...terrain,wall:(x,y,z,dx,dz,reach)=>{
    const dot=dx*wallNormal.x+dz*wallNormal.z;
    const gap=wallOffset-(x-parked.x)*wallNormal.x-(z-parked.z)*wallNormal.z;
    return dot>0&&gap>=-.001&&gap<=dot*reach?
      {distance:Math.max(0,gap/dot),normalX:-wallNormal.x,normalZ:-wallNormal.z}:null;
  }};
  for(const steer of [-1,1]){
    for(let i=0;i<6;i++)fauna.step(.04,steer,1,false,false,facingWall);
    const nose=p.subtract(parked).dot(wallNormal)+horse.scale*(.435*Math.cos(fauna.yaw-yaw)+.055);
    check((fauna.yaw-yaw)*steer>.46&&nose<=wallOffset+.025,'Steer away from a frontal wall while holding forward');
    p.copyFrom(parked);horse.root.rotation.y=yaw;
  }
  fauna.step(.05, 0, -1, false, false, block(-.34));
  check(p.equals(parked), 'Backing up sweeps the rump');
  // A low transverse rail is passable at the apex. A taller wall stops the same jump.
  const forwardX=Math.sin(yaw),forwardZ=Math.cos(yaw);
  const along=(x,z)=>(x-parked.x)*forwardX+(z-parked.z)*forwardZ;
  const jumpWorld=(height,rail=17)=>({...terrain,canMove:()=>true,navigationReady:()=>true,
    waterLevel:()=>null,headroom:()=>true,ground:()=>({height:parked.y,normalY:1}),
    wall:(x,y,z,dx,dz,reach)=>y<parked.y+height && along(x,z)<rail && along(x+dx*reach,z+dz*reach)>=rail?
      {distance:rail-along(x,z)}:null});
  const flat={...jumpWorld(0),wall:()=>null,headroom:()=>true,fallbackHeight:()=>parked.y};
  verifyMountedTerrain(fauna,flat,parked,along,check);
  const stone=(rise)=>({...flat,
    ground:(x,z)=>along(x,z)>0&&along(x,z)<1.3?{height:parked.y+rise,normalY:.52,rockId:'stone'}:
      {height:parked.y,normalY:1},
    solidTop:()=>({height:parked.y+rise,rockId:'stone'}),
    headroom:(x,y,z)=>along(x,z)<-.05||along(x,z)>1.35||y>parked.y+rise
  });
  for(const rise of [.38,1.45,2.8]){
    p.copyFrom(parked);
    const rock={...stone(rise),wall:(x,y,z,dx,dz,reach)=>{
      if(y>parked.y+rise||along(x,z)>0||along(x+dx*reach,z+dz*reach)<0)return null;
      return {pointX:parked.x,pointZ:parked.z,pointY:y,rockTopY:parked.y+rise,rockId:'stone'};
    }};
    for(let i=0;i<4;i++)fauna.step(.04,0,1,true,false,rock);
    check(rise<2?along(p.x,p.z)>4:along(p.x,p.z)<.1,'Clear a low boulder and keep a tall steep rock solid');
  }
  p.copyFrom(parked);
  const realDog=fauna.dog,realDogYaw=fauna.dogYaw,follow=new world.dogo.follow.constructor();
  const rider={x:p.x,y:p.y,z:p.z,heading:yaw,supported:true,context:'horse-crossing',mountedSpeed:31.5};
  follow.step(.04,rider,flat);
  Object.assign(follow.position,{x:p.x+forwardX*7,y:p.y,z:p.z+forwardZ*7});
  fauna.dog=follow.position;
  let cleared=false,stopped=0;
  try{
    for(let i=0;i<25;i++){
      const last=p.clone();fauna.dogYaw=follow.heading;
      fauna.step(.04,0,1,true,false,flat);if(p.equals(last))stopped++;
      Object.assign(rider,{x:p.x,z:p.z});follow.step(.04,rider,fauna.walkerWorld(flat,true),flat);
      const side=(follow.position.x-p.x)*forwardZ-(follow.position.z-p.z)*forwardX;
      if(Math.abs(side)>1.8)cleared=true;
    }
    check(stopped<=2&&cleared&&along(p.x,p.z)>27,'Dogo yields and the trotting horse passes him');
  }finally{fauna.dog=realDog;fauna.dogYaw=realDogYaw;p.copyFrom(parked);}
  for(const height of [1.1,12]){
    p.copyFrom(parked);
    const env=jumpWorld(height);
    fauna.step(.04,0,1,true,true,env,true);
    // Release W in flight. The launch speed still carries the horse forward.
    for(let i=0;i<40&&fauna.airborne;i++)fauna.step(.04,0,0,false,false,env);
    const distance=along(p.x,p.z);
    check(!fauna.airborne&&Math.abs(p.y-parked.y)<.01,'The moving jump lands');
    check(height<2?distance>36:distance<17,'Jump clearance for obstacle '+height+', traveled '+distance);
  }
  const ditch={...flat,ground:(x,z)=>along(x,z)>12&&along(x,z)<18?
    {height:parked.y-4,normalY:.5}:{height:parked.y,normalY:1},waterLevel:()=>parked.y-.5};
  for(const obstacle of [jumpWorld(1.4,2.6),ditch]){
    p.copyFrom(parked);fauna.step(.04,0,1,true,false,obstacle,true);
    for(let i=0;i<40&&fauna.airborne;i++)fauna.step(.04,0,0,false,false,obstacle);
    check(!fauna.airborne&&along(p.x,p.z)>21,'Keep forward momentum across a close rail or a narrow ditch');
  }
  p.copyFrom(parked);
  const slope={...jumpWorld(0),ground:(x,z)=>({height:parked.y+.04*along(x,z),normalY:.999})};
  fauna.step(.04,0,1,true,false,slope,true);
  for(let i=0;i<40&&fauna.airborne;i++)fauna.step(.04,0,0,false,false,slope);
  check(!fauna.airborne && p.y>parked.y+.5 && Math.abs(p.y-slope.ground(p.x,p.z).height)<.01,
    'A jump onto rising terrain lands at the local height');
  p.copyFrom(parked);fauna.riderGround.copyFrom(parked);
  const lowCeiling={...jumpWorld(0),headroom:(x,y,z,height)=>y+height<=parked.y+6.7};
  fauna.step(.04,0,0,false,false,lowCeiling,true);
  check(!fauna.airborne && p.equals(parked),'A low ceiling prevents takeoff');
  interact();
  tick(51);
  check(world.speedMotionBlur.gallopStrength < .001, 'The wind fades fully after stopping');
  check(fauna.phase === 'libre' && Math.hypot(p.x - world.player.position.x, p.z - world.player.position.z) > 2.5,
    'Santi dismounts beside the horse');
  world.traversal.teleport(p.x+1.64*Math.cos(fauna.yaw)-.12*Math.sin(fauna.yaw),p.y,
    p.z-1.64*Math.sin(fauna.yaw)-.12*Math.cos(fauna.yaw));
  tick(1);world.player.rotation.y=fauna.yaw+1.9;mount(1);interact();tick(51);
  const caller=world.player.position.clone(),asset=horse.asset;
  fauna.restoreHorse({x:town.x+550,z:town.z+550,yaw:1});
  const distant=fauna.parkingPlace;
  fauna.callHorse(caller,0,{...terrain,navigationReady:()=>false});
  check(!fauna.recallTarget&&p.x===distant.x&&p.z===distant.z,'A blocked call preserves the saved horse position');
  fauna.callHorse(caller,0,flat);
  check(fauna.recallTarget,'A distant horse answers the call on clear ground');
  for(let i=0;i<180&&fauna.recallTarget;i++)fauna.approachCaller(fauna.recallTarget,flat,.04);
  check(!fauna.recallTarget&&fauna.near(caller)&&horse.asset===asset,'The same horse arrives within mounting distance');
  await verifyValleyBridge(world,check);
  await verifyPradoCrossings(world,check);
}

async function verifyPradoCrossings(world,check){
  const f=world.fauna,h=f.horse,p=h.root.position,zone=world.zones.get('brisalia');
  for(const crossing of [{x:-1221,z:2562,jump:false},{x:-1368,z:2556,jump:true}]){
    const {x,z,jump}=crossing,start=z-28;
    await world.travelGeographic(x,start);
    f.restoreHorse({x,z:start,yaw:0});
    p.y=world.traversalWorld(zone).fallbackHeight(x,start);h.placed=true;h.show(true);
    f.phase='montado';f.seatWeight=1;
    let waded=0,cleared=0;
    for(let i=0;i<1700&&(p.z<z+24||f.airborne);i++){
      const terrain=world.traversalWorld(zone,p.y),before=p.clone();
      f.step(1/60,0,1,jump,jump,terrain,jump&&i===0);
      const bed=terrain.fallbackHeight(p.x,p.z),water=terrain.waterLevel(p.x,p.z);
      check(p.y>=bed-.03,'The horse stays above the visible riverbed');
      if(before.z<z+24)check(p.z>before.z,'Horse stopped crossing the Río del Prado at '+p.x+', '+p.z);
      if(water!=null&&water>bed){
        if(!f.airborne)waded=Math.max(waded,water-p.y);
        if(f.airborne&&p.y>water)cleared=Math.max(cleared,water-bed);
      }
    }
    check(p.z>=z+24&&!f.airborne&&(jump?cleared>4:waded>1&&waded<2),
      'Cross a real deep reach in the air and the real ford on the bed');
    f.leave();
  }
}

function verifyMountedTerrain(fauna,flat,start,along,check){
  const p=fauna.horseRoot.position;
  const groundWorld=(profile,water=()=>null)=>{
    const height=(x,z)=>start.y+profile(along(x,z));
    return {...flat,fallbackHeight:height,waterLevel:(x,z)=>water(along(x,z)),
      ground:(x,z,origin,range)=>{
        const y=height(x,z),d=along(x,z);
        return y<=origin+.001&&y>=origin-range-.001?
          {height:y,normalY:1/Math.hypot(1,(profile(d+.1)-profile(d-.1))/.2)}:null;
      },
      headroom:(x,y,z)=>height(x,z)<=y+.08};
  };
  const jump=(env,run,sprint)=>{
    p.copyFrom(start);
    for(let i=0;i<300;i++){
      fauna.step(1/60,0,1,run,sprint,env,i===0);
      check(p.y>=env.fallbackHeight(p.x,p.z)-.001,'Hooves went below the slope during the mounted jump');
      if(!fauna.airborne)return along(p.x,p.z);
    }
    throw Error('Mounted jump did not land');
  };
  for(const grade of [.46,-.46]){
    const env=groundWorld(d=>d*grade);
    check(jump(env,true,true)>10,'A moving jump must advance on a hillside');
    check(Math.abs(p.y-env.fallbackHeight(p.x,p.z))<.02,'Land on the local slope');
  }
  const channel=(d,depth)=>-Math.max(0,Math.min(depth,(d-5)*.4,(55-d)*.4));
  const river=depth=>groundWorld(d=>channel(d,depth),d=>d>=5&&d<=55?start.y:null);
  check(jump(river(6),true,true)>55,'Gallop across a deep channel to the far bank');
  const walk=env=>{
    p.copyFrom(start);
    for(let i=0;i<700&&along(p.x,p.z)<57;i++)fauna.step(.04,0,1,false,false,env);
    return along(p.x,p.z);
  };
  check(walk(river(1.8))>55,'Walk along the bed of a shallow river and leave on the far bank');
  const deep=river(6);
  check(walk(deep)<25&&p.y>start.y-2.5,'Stop at wading depth');
  p.copyFrom(start);fauna.riderGround.copyFrom(start);
}

async function verifyValleyBridge(world,check){
  const {bridgeAlignment}=await import('/src/world/BridgeAlignment.ts');
  const fauna=world.fauna,horse=fauna.horse,p=horse.root.position,zone=world.zones.get('brisalia');
  const line=bridgeAlignment(world.mountainPasses.bridges.find(r=>r.id==='puente-del-valle'));
  // Run up the real stone landings and across the boards at both travel speeds.
  for(const [direction,gallop] of [[1,false],[-1,true]]){
    const start=line.sample(direction===1?-6:line.length+6);
    const goal=line.sample(direction===1?line.length+5:-5);
    await world.travelGeographic(start.x,start.z);
    fauna.restoreHorse({x:start.x,z:start.z,yaw:Math.atan2(start.dx*direction,start.dz*direction)});
    const terrain=world.traversalWorld(zone);
    p.y=terrain.fallbackHeight(p.x,p.z);horse.placed=true;horse.show(true);
    fauna.phase='montado';fauna.seatWeight=1;
    for(let i=0;i<400;i++){
      if(((goal.x-p.x)*start.dx+(goal.z-p.z)*start.dz)*direction<=0)break;
      const before=p.clone();
      fauna.step(1/50,0,1,true,gallop,world.traversalWorld(zone,p.y));
      check(p.subtract(before).length()>.05,'Horse blocked on the Puente del Valle at '+p.x+', '+p.z);
    }
    check(Math.hypot(goal.x-p.x,goal.z-p.z)<1.2,'Cross the entire bridge and leave the opposite ramp');
    fauna.leave();
  }
}

function verifyHorseFeeding(horse,terrain,scene,check){
  const p=horse.root.position,Vec=p.constructor,clock=horse.time;
  const mesh=horse.root.getChildMeshes().find(m=>m.skeleton&&m.getTotalVertices()>100);
  const muzzle=mesh.skeleton.bones.find(b=>b.name==='Hocico').getIndex();
  const joints=mesh.getVerticesData('matricesIndices'),weights=mesh.getVerticesData('matricesWeights');
  const lip=[];
  for(let v=0;v<joints.length;v+=4){
    if([0,1,2,3].some(k=>joints[v+k]===muzzle&&weights[v+k]>.12))lip.push(3*v/4);
  }
  const position=name=>horse.root.getChildTransformNodes().find(n=>n.name===name).computeWorldMatrix(true).getTranslation();
  for(const gait of ['Paso','Trote','Galope']){
    const samples=[],peaks=[0,0,0,0],shoulders=[];
    const shoulder=horse.root.getChildTransformNodes().find(n=>n.name==='Ant_Izq_0');
    const clip=horse.groups.get(gait);
    const hindTracks=clip.targetedAnimations.filter(({target,animation})=>
      /^Post_(Izq|Der)_[0-4]$/.test(target.name)&&['position','rotationQuaternion'].includes(animation.targetProperty));
    check(new Set(hindTracks.map(t=>t.target.name)).size===10,'Both five-joint hind limbs are covered');
    for(let i=0;i<24;i++){
      horse.animate(gait,0,true,i/24);
      if(gait!=='Galope'){
        for(const {target,animation} of hindTracks){
          const authored=animation.evaluate(clip.from+(clip.to-clip.from)*i/24);
          const actual=target[animation.targetProperty];
          const error=animation.targetProperty==='position'?actual.subtract(authored).length():1-Math.abs(actual.dot(authored));
          check(error<.00001,gait+' keeps the authored hind-leg pose at '+target.name);
        }
      }
      samples.push(['Ant_Izq','Ant_Der','Post_Izq','Post_Der'].map(leg=>position(leg+'_4').y-p.y));
      shoulders.push(shoulder.position.clone());
    }
    for(let leg=0;leg<4;leg++)for(let i=1;i<24;i++)if(samples[i][leg]>samples[peaks[leg]][leg])peaks[leg]=i;
    const gap=(a,b)=>Math.min(Math.abs(a-b),24-Math.abs(a-b));
    if(gait==='Galope'){
      const previous=new Map(),lengths=new Map();
      for(let frame=0;frame<=96;frame++){
        horse.animate(gait,0,true,frame/96);
        for(const side of ['Izq','Der']){
          const joints=[0,1,2,3,4].map(i=>position('Post_'+side+'_'+i));
          const links=joints.slice(1).map((end,i)=>end.subtract(joints[i]));
          if(!lengths.has(side))lengths.set(side,links.map(link=>link.length()));
          check(links.every((link,i)=>Math.abs(link.length()-lengths.get(side)[i])<.01),'Hind bones retain their length');
          const [thigh,shin,cannon,pastern]=links.map(link=>link.normalize());
          const forward=horse.root.forward,up=horse.root.up;
          const forwardBend=(a,b)=>a.dot(up)*b.dot(forward)-a.dot(forward)*b.dot(up);
          check(shin.dot(up)<-.18&&cannon.dot(up)<-.43&&cannon.dot(pastern)>Math.cos(.56)&&
            forwardBend(thigh,shin)>-.02&&forwardBend(cannon,shin)>-.02&&
            thigh.dot(shin)>Math.cos(1.82)&&shin.dot(cannon)>Math.cos(2.31),
            'Invalid hind-leg flexion at gallop '+side+' frame '+frame+': '+[shin.dot(horse.root.forward),thigh.dot(shin),shin.dot(cannon)]);
          const last=previous.get(side);
          if(last)check(joints.every((joint,i)=>joint.subtract(last[i]).length()<.35),'Hind leg continuity through the gallop loop');
          previous.set(side,joints);
        }
      }
      check(samples[2][3]<.35&&samples[2][0]>1&&samples[15][0]<.35&&Math.min(...samples[15].slice(2))>.65,
        'Gallop transfers support from hind feet to leading forefoot');
      check(samples[21].every(y=>y>.5),'All four hooves clear the ground in the gathered gallop');
    }else{
      check(gait==='Paso'?peaks.every((a,i)=>peaks.every((b,j)=>i===j||gap(a,b)>=3)):
        gap(peaks[0],peaks[3])<=3&&gap(peaks[1],peaks[2])<=3,'Walk in four beats and trot on alternating diagonals');
      check(shoulders.every(a=>shoulders.every(b=>a.subtract(b).length()<.08)),'Keep the shoulder anchored to the chest');
    }
    if(gait==='Paso'){
      horse.animate(gait,0,true,0);
      for(let t=0;t<157;t++)horse.animate(gait,.01);
      check(Math.min(horse.stridePhase,1-horse.stridePhase)<.001,'One walking cycle follows the reference footage');
    }
  }
  const checkStance=()=>{
    for(const side of ['Izq','Der']){
      const [elbow,carpus,fetlock]=[1,2,3].map(i=>position('Ant_'+side+'_'+i));
      const cosine=carpus.subtract(elbow).normalize().dot(fetlock.subtract(carpus).normalize());
      check(cosine>Math.cos(5*Math.PI/180),'The supporting foreleg stays straight at the carpus');
    }
  };
  for(const depth of [0,.4]){
    const surface={...terrain,navigationReady:()=>true,ground:()=>({height:p.y,normalY:1}),waterLevel:()=>depth?p.y+depth:null};
    for(const t of [10,0,.55,1.2,3.5,7,7.8,8.1]){
      horse.time=t;horse.graze(0,surface);checkStance();
    }
    horse.rest(.04,surface,true);checkStance();
    horse.time=3;horse.graze(.02,surface);scene.render();
    const skin=mesh.getPositionData(true,false),matrix=mesh.computeWorldMatrix(true);
    const height=Math.min(...lip.map(v=>Vec.TransformCoordinates(Vec.FromArray(skin,v),matrix).y));
    check(Math.abs(height-p.y-depth)<.12,'The skinned lip reaches the grass or the water surface');
    const left=position('Ant_Izq_4'),right=position('Ant_Der_4');
    check(left.subtract(right).dot(horse.root.forward)>.45&&Math.abs(left.y-right.y)<.1,
      'The front hooves stay planted in a staggered stance');
  }
  horse.time=clock;horse.graze(0,terrain);
}
