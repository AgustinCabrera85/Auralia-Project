import {Vector3} from '@babylonjs/core';
import {BRISALIA_BUILDINGS,BRISALIA_SCALE} from '/src/world/brisaliaLayout.ts';
import {palaceWorld,PALACE_SCALE} from '/src/world/palace/PalaceSite.ts';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const world=()=>window.__auraliaGame.world;
let viewObserver;
function fixedView(at,eye,target){
  const w=world(),c=w.camera;
  w.traversal.teleport(at.x,at.y,at.z);w.player.position.copyFrom(at);
  w.scene.onBeforeRenderObservable.remove(viewObserver);
  viewObserver=w.scene.onBeforeRenderObservable.add(()=>{
    c.setTarget(target,false,false,true);c.setPosition(eye);
  });
}
function setHour(hour){
  const w=world();w.climate.clockScale=0;w.climate.forcedWeather='clear';w.climate.setElapsedHours(24*24+hour);
  for(let i=0;i<180;i++)w.climate.update(.1);
  document.querySelector('.hud-root')?.style.setProperty('visibility','hidden');
}
export async function meadow(){
  const w=world(),o=w.village.origin,b=BRISALIA_BUILDINGS.find(b=>b.id==='B01');
  const x=o.x+b.x+10*BRISALIA_SCALE,z=o.z+b.z+13*BRISALIA_SCALE;
  await w.travelGeographic(x,z);setHour(9+21/60);
  const at=new Vector3(x,w.walkHeightAt(x,z),z);
  fixedView(at,at.add(new Vector3(5,8.0,9.2)),at.add(new Vector3(-1.5,1.1,-2)));
  await sleep(3500);
  for(let i=0;i<240&&(w.grass.pendingCount||w.mainland.pendingCount||w.scene.getWaitingItemsCount());i++)await sleep(250);
  return {material:w.mainland.material.name,near:w.grass.metrics.near,sprites:w.grass.metrics.sprites,eye:w.camera.position.asArray()};
}
function local(x,y,z){
  const at=palaceWorld(x,z);return new Vector3(at.x,world().brisaliaPalace.floorHeight+y*PALACE_SCALE,at.z);
}
export async function nightRoom(room,item){
  const w=world(),p=w.brisaliaPalace;
  setHour(22+4/60);
  const hallway=room==='pasillo',y=4.8;
  const at=hallway?local(23,y+.04,12):local(27,y,50);
  fixedView(at,hallway?local(18.5,y+1.72,12.75):local(24.8,y+1.8,47.3),
    hallway?local(29,y+1.42,11.9):local(29.8,y+1.35,52));
  // Only this disposable QA profile receives the crafted equipment.
  w.store.state.inventory.lantern=1;
  if(!w.store.equip(item).ok)throw Error('No se equipó '+item);
  const activeMaps=()=>[...p.localMaps].filter(([lamp,g])=>
    lamp.shadowEnabled&&lamp.isEnabled()&&g.darkness<1&&g.getShadowMap()?.renderList?.length);
  // Entering with the lantern already held can compile two new shadow passes.
  // Observe both lights after streaming rather than assuming a fixed frame rate.
  const shadowsReady=()=>activeMaps().length>=(hallway?1:0)+(item==='lantern'?1:0);
  const deadline=performance.now()+30000;
  while(performance.now()<deadline&&(!shadowsReady()||!!w.santi.carriedLight!==(item==='lantern')))await sleep(150);
  await sleep(800);
  if(!!w.santi.carriedLight!==(item==='lantern'))throw Error('El estado del emisor no coincide con el equipo');
  if(!hallway&&p.roomAt(w.player.position)?.id!=='S16')throw Error('No se alcanzó la cámara real este');
  const maps=activeMaps();
  if(!shadowsReady())throw Error('Falta sombra local en '+room+' con '+item+
    ' a '+w.player.position.asArray().join(', ')+' (noche '+w.climate.frame.night+', mapas '+maps.length+')');
  return {room:p.roomAt(w.player.position)?.name,item,fixtures:p.lights.filter(l=>l.isEnabled()&&l.intensity>0).length,carried:w.santi.carriedLight?.intensity,
    heightDifference:w.player.position.y-at.y,localShadows:maps.map(([,g])=>g.getShadowMap().renderList.length)};
}
export async function checkSwitch(){
  const w=world(),p=w.brisaliaPalace;
  p.update(1,local(0,0,-12),1,w.santi.carriedPalaceLight);
  for(const [lamp,g] of p.localMaps){
    if(!lamp.isEnabled())continue;
    const list=g.getShadowMap().renderList;
    if(!lamp.shadowEnabled||g.darkness!==1||!list?.length||list.some(m=>m.isVisible))
      throw Error('La puerta cambia la variante de sombras o sigue dibujando oclusores en el exterior');
  }
  w.store.equip('unarmed');await sleep(500);
  if(w.santi.carriedLight)throw Error('La linterna siguió encendida al guardarla');
  setHour(5+55/60);await sleep(500);
  const dawn=p.palaceSun.intensity;
  setHour(12);await sleep(600);
  const day=p.palaceSun.intensity;
  if(day<=dawn||[...p.localMaps.keys()].some(l=>l.shadowEnabled))throw Error('Las sombras locales no cedieron al día');
  p.update(1,new Vector3(w.geographicWorld.town.x,0,w.geographicWorld.town.z),0);
  if(p.lights.some(l=>l.isEnabled()))throw Error('Los emisores del palacio siguieron encendidos lejos del edificio');
  return {unequipped:true,dawn,day,awayLights:0};
}
