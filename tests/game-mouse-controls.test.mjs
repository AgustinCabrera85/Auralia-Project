import assert from 'node:assert/strict';
import { ArcRotateCamera, NullEngine, Scene, Vector3 } from '@babylonjs/core';
import { GameCameraPointersInput, GameMouseControls } from '../src/game/GameMouseControls.ts';

class MouseDocument extends EventTarget {
  pointerLockElement=null;
  exits=0;
  exitPointerLock(){
    this.exits++;
    this.pointerLockElement=null;
    this.dispatchEvent(new Event('pointerlockchange'));
  }
}

function fixture(){
  const document=new MouseDocument();
  let allowed=true,attacks=0,releases=0,errors=0,requests=0;
  const canvas={ownerDocument:document,focus(){},requestPointerLock(){requests++;}};
  const controls=new GameMouseControls(canvas,{
    canCapture:()=>allowed,attack:()=>attacks++,release:()=>releases++,error:()=>errors++
  });
  return {document,canvas,controls,
    get attacks(){return attacks;},get releases(){return releases;},
    get errors(){return errors;},get requests(){return requests;},
    block(){allowed=false;},
    capture(){document.pointerLockElement=canvas;document.dispatchEvent(new Event('pointerlockchange'));}
  };
}

{
  const f=fixture();
  f.controls.primaryAction();
  f.controls.primaryAction();
  assert.equal(f.requests,1,'repeated entry clicks cannot start competing lock requests');
  assert.equal(f.attacks,0,'the entry click never attacks');
  f.capture();
  assert.equal(f.controls.locked,true);
  f.controls.primaryAction();f.controls.primaryAction();
  assert.equal(f.attacks,2,'captured clicks reach the existing attack/combination handler');
  const escape=new Event('keydown');Object.assign(escape,{key:'Escape'});
  f.document.dispatchEvent(escape);
  assert.equal(f.controls.locked,false,'Esc immediately stops mouse look');
  assert.equal(f.document.pointerLockElement,null,'Esc releases the actual pointer lock');
  assert.equal(f.releases,1);
  f.controls.update();
  assert.equal(f.requests,1,'the update loop does not recapture after Esc');
  f.controls.primaryAction();f.capture();
  assert.equal(f.requests,2,'another click resumes capture');
  assert.equal(f.attacks,2,'resuming capture does not attack');
  f.block();f.controls.update();
  assert.equal(f.controls.locked,false,'opening a panel or construction releases capture');
  f.controls.primaryAction();
  assert.equal(f.attacks,2,'blocked clicks cannot attack');
  assert.equal(f.requests,2,'blocked clicks cannot capture');
  f.controls.dispose();
}

{
  const f=fixture();f.controls.primaryAction();f.capture();
  f.document.exitPointerLock();
  assert.equal(f.releases,1,'browser-driven unlock also clears gameplay input');
  assert.equal(f.controls.locked,false);
  f.controls.dispose();
}

for(const reason of ['escape','panel']){
  const f=fixture();f.controls.primaryAction();
  if(reason==='escape')f.controls.release();
  else {f.block();f.controls.update();}
  f.capture();
  assert.equal(f.controls.locked,false,`${reason} cancels a pending capture`);
  assert.equal(f.document.pointerLockElement,null,'a late successful request is released');
  f.controls.dispose();
}

for(const failure of ['event','throw','promise']){
  const f=fixture();
  if(failure==='throw')f.canvas.requestPointerLock=()=>{throw new Error('denied');};
  if(failure==='promise')f.canvas.requestPointerLock=()=>Promise.reject(new Error('denied'));
  f.controls.primaryAction();
  if(failure==='event')f.document.dispatchEvent(new Event('pointerlockerror'));
  await Promise.resolve();await Promise.resolve();
  assert.equal(f.errors,1,`${failure} failure is reported without an unhandled rejection`);
  f.canvas.requestPointerLock=()=>{};
  f.controls.primaryAction();f.capture();
  assert.equal(f.controls.locked,true,'capture can be retried after failure');
  f.controls.dispose();
  assert.equal(f.document.pointerLockElement,null,'disposing releases capture');
  f.controls.primaryAction();
  assert.equal(f.attacks,0,'disposed controls cannot attack');
}

{
  const f=fixture();let finish;
  f.canvas.requestPointerLock=()=>new Promise(resolve=>{finish=resolve;});
  f.controls.primaryAction();f.controls.dispose();
  f.capture();finish();await Promise.resolve();
  assert.equal(f.document.pointerLockElement,null,'a request completing after disposal cannot trap the cursor');
}

{
  const engine=new NullEngine(),scene=new Scene(engine);
  const camera=new ArcRotateCamera('mouse-test',0,1,8,Vector3.Zero(),scene);
  let captured=false;
  const input=new GameCameraPointersInput(()=>captured);
  camera.inputs.removeByType('ArcRotateCameraPointersInput');camera.inputs.add(input);
  // The engine's native pointer-lock path calls onTouch with no pressed pointer.
  engine.isPointerLock=true;
  input.onTouch(null,30,15);
  camera._checkInputs();
  assert.equal(camera.alpha,0,'released mouse movement leaves the camera still');
  captured=true;
  input.onTouch(null,30,15);
  camera._checkInputs();
  assert.notEqual(camera.alpha,0,'captured movement rotates the camera without a button');
  captured=false;
  camera.inertialAlphaOffset=0;camera.inertialBetaOffset=0;
  const releasedAlpha=camera.alpha;
  input.onTouch({type:'mouse',button:0},30,15);camera._checkInputs();
  assert.equal(camera.alpha,releasedAlpha,'dragging an escaped cursor does not rotate the camera');
  engine.isPointerLock=false;
  input.onButtonDown({button:0,ctrlKey:false,altKey:false,shiftKey:false});
  input.onTouch({type:'touch',button:0},30,15);camera._checkInputs();
  assert.notEqual(camera.alpha,releasedAlpha,'touch camera gestures remain available');
  scene.dispose();engine.dispose();
}

console.log('Game mouse controls: capture, camera, attacks, Esc, panels, races, failures and touch OK');
