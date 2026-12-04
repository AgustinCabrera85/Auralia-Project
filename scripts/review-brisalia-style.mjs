// Run with the dev server on 127.0.0.1:5187. Each run owns its browser and save.
import {spawn} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir, cpus} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const phase=process.argv[2];
const street=process.argv.includes('--street');
const meadow=process.argv.includes('--pradera');
const repeatMeadow=meadow&&process.argv.includes('--repetir');
const junction=meadow||process.argv.includes('--cruce');
const moon=process.argv.includes('--luna');
const lodOnly=phase==='after'&&process.argv.includes('--lod-only');
if(!['before','after'].includes(phase))throw Error('Expected before or after');
const output=meadow?path.join('artifacts','palace-and-meadow',repeatMeadow?'repeticion':'rendimiento'):path.join('artifacts','brisalia-style',...(moon?['luna']:junction?['cruce']:street?['calle']:[]),phase);
const origin=meadow?'http://127.0.0.1:5173':'http://127.0.0.1:5187';
await mkdir(output,{recursive:true});
const profile=await mkdtemp(path.join(tmpdir(),'auralia-style-'));
const chrome=spawn(process.env.AURALIA_TEST_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ['--headless=new','--remote-debugging-pipe','--user-data-dir='+profile,'--no-first-run',
   '--disable-background-networking','--enable-precise-memory-info','--window-size=1920,1080','about:blank'],
  {windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']});
const closed=new Promise(resolve=>chrome.once('exit',resolve));
const pending=new Map(),errors=[];
let serial=0,sessionId,buffer='';
function command(method,params={},tab=true){
  const id=++serial;
  return new Promise((resolve,reject)=>{
    pending.set(id,{resolve,reject});
    chrome.stdio[3].write(JSON.stringify({id,method,params,...(tab?{sessionId}:{})})+'\0');
  });
}
chrome.stdio[4].setEncoding('utf8').on('data',chunk=>{
  buffer+=chunk;
  for(let end;(end=buffer.indexOf('\0'))>=0;){
    const message=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);
    const call=pending.get(message.id);
    if(call){pending.delete(message.id);message.error?call.reject(Error(message.error.message)):call.resolve(message.result);}
    if(message.method==='Runtime.exceptionThrown'||message.method==='Log.entryAdded'&&message.params.entry.level==='error'||
       message.method==='Runtime.consoleAPICalled'&&message.params.type==='error'){
      if(errors.length<8)console.error((message.params.exceptionDetails?.exception?.description??
        message.params.args?.map(a=>a.value??a.description).join(' ')??message.params.entry?.text)?.slice(0,450));
      errors.push(message.params);
    }
  }
});
chrome.once('exit',code=>{for(const call of pending.values())call.reject(Error('Chrome exited '+code));});
async function evaluate(expression){
  const r=await command('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
  if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);
  return r.result.value;
}
async function until(expression,timeout=180000){
  const start=Date.now();let nextStatus=start+30000;
  while(!await evaluate(expression)){
    const fatal=errors.find(e=>e.exceptionDetails||e.args?.some(a=>String(a.value).includes('SHADER ERROR:')));
    if(fatal)throw Error(fatal.exceptionDetails?.exception?.description??fatal.args.map(a=>a.value).join(' '));
    if(Date.now()>nextStatus){
      nextStatus+=30000;
      console.log('Esperando',expression,await evaluate(`({world:!!window.__auraliaGame,frame:performance.getEntriesByName('auralia:first-world-frame').length,
        buildings:window.w?.village.buildings.size,pending:window.w?.scene.getWaitingItemsCount(),grass:window.w?.grass.pendingCount})`));
    }
    if(Date.now()-start>timeout)throw Error('Timed out waiting for '+expression);
    await delay(500);
  }
}
const scenarios=meadow?[['cruce-mediodia',12.75,'clear',false],['pasillo-sin-linterna',22+4/60,'clear',false],['pasillo-con-linterna',22+4/60,'clear',false]]:moon?[['sendero-2204',22+4/60,'clear',false]]:junction?[['cruce-mediodia',12.75,'clear',false],['cruce-tarde',16,'partlyCloudy',false]]:[
  ['casa-dia',street?12.75:14,'clear',false],['panorama',street?12.75:14,'clear',true],
  ['casa-lluvia',street?12.75:14,'rain',false],['casa-noche',0,'clear',false],
];
const watchdog=setTimeout(()=>chrome.kill(),600000);
try{
  const {targetId}=await command('Target.createTarget',{url:'about:blank'},false);
  ({sessionId}=await command('Target.attachToTarget',{targetId,flatten:true},false));
  for(const domain of ['Page','Runtime','Log'])await command(domain+'.enable');
  await command('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  await command('Page.navigate',{url:origin+'/?qa&telemetry'});
  await until('!!window.__auraliaGame && performance.getEntriesByName("auralia:first-world-frame").length>0');
  await evaluate(`(async()=>{
    window.w=__auraliaGame.world;
    const {BRISALIA_BUILDINGS,BRISALIA_SCALE:s,brisaliaApproach}=await import('/src/world/brisaliaLayout.ts');
    const b=BRISALIA_BUILDINGS.find(b=>b.id==='B01'),o=w.village.origin;
    const x=o.x+b.x,z=o.z+b.z;
    window.pose={x:x+10*s,z:z+13*s,tx:x,tz:z};
    if(${junction})window.pose={x:o.x-10*s,z:o.z-26*s,tx:o.x-10*s,tz:o.z-26*s};
    if(${moon}){
      const [doorX,doorZ]=brisaliaApproach(b);
      window.pose={x:o.x+doorX+2,z:o.z+doorZ+12,tx:x,tz:z};
    }
    await w.travelGeographic(pose.x,pose.z);
    w.climate.clockScale=0;
    const style=document.createElement('style');style.id='style-review-hud';style.textContent='.hud-root,#auralia-telemetry {visibility:hidden!important}';
    document.head.append(style);
    window.fixedView=(wide)=>{
      const c=w.camera,target=c.target.clone();
      c.upperRadiusLimit=400;
      target.set(pose.tx,w.walkHeightAt(pose.tx,pose.tz)+(wide?6:7),pose.tz);
      const eye=c.position.clone();
      eye.set(pose.x+(wide?44:4),w.walkHeightAt(pose.x,pose.z)+(wide?42:6),pose.z+(wide?54:5));
      if((${street}||${junction}||${moon})&&!wide){
        const y=w.walkHeightAt(pose.x,pose.z);
        target.set(pose.x,y+2.35,pose.z);
        eye.set(pose.x+7.4,y+4.0,pose.z+9.2);
        if(${junction})eye.set(pose.x+4.7,y+3.4,pose.z+14.5);
        if(${moon})eye.set(pose.x+7,y+3.7,pose.z+12);
      }
      w.scene.onBeforeRenderObservable.remove(window.poseObserver);
      window.poseObserver=w.scene.onBeforeRenderObservable.add(()=>{c.setTarget(target,false,false,true);c.setPosition(eye);});
    };
  })()`);
  if((await evaluate('w.village.errors')).length)throw Error('Village import failed: '+await evaluate('w.village.errors.join(", ")'));
  await until('w.mainland.pendingCount===0 && (w.village.buildings.size===28 || w.village.errors.length>0) && w.scene.getWaitingItemsCount()===0');
  if((await evaluate('w.village.errors')).length)throw Error(await evaluate('w.village.errors.join(", ")'));
  // Reverse the two equipment states on the second independent run.
  if(repeatMeadow)[scenarios[1],scenarios[2]]=[scenarios[2],scenarios[1]];
  let enteredPalace=false;
  for(const [name,hour,weather,wide] of lodOnly?[]:scenarios){
    if(name.startsWith('pasillo')){
      if(!enteredPalace){
        await evaluate("w.scene.onBeforeRenderObservable.remove(window.poseObserver);import('/tests/brisalia-palace.browser.mjs').then(m=>m.visit())");
        enteredPalace=true;
      }
      const item=name==='pasillo-sin-linterna'?'unarmed':'lantern';
      await evaluate(`import('/tests/palace-and-meadow.browser.mjs').then(m=>m.nightRoom('pasillo','${item}'))`);
    }else await evaluate(`(()=>{fixedView(${wide});w.climate.forcedWeather='${weather}';w.climate.setElapsedHours(24*24+${hour});
      for(let i=0;i<400;i++)w.climate.update(.1);
    })()`);
    await delay(6000);
    await until('w.grass.pendingCount===0 && w.mainland.pendingCount===0 && w.scene.getWaitingItemsCount()===0');
    await evaluate('w.telemetry.reset()');
    await delay(10000);
    const result=await evaluate(`(()=>{
      const s=w.telemetry.snapshot(),gl=w.engine._gl,ext=gl.getExtension('WEBGL_debug_renderer_info');
      return {renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
        userAgent:navigator.userAgent,cap:w.engine.maxFPS,quality:w.renderQuality,
        material:w.mainland.material.name,materialState:w.mainland.material.metadata,errors:w.village.errors,
        season:w.climate.frame.season,hour:w.climate.frame.hour,weather:w.climate.frame.weather,
        camera:w.camera.position.asArray(),target:w.camera.target.asArray(),player:w.player.position.asArray(),
        resolution:s.resolution,resources:s.memory.samples.at(-1),frames:s.frames,grass:w.grass.metrics,
        wetness:w.climate.groundWetness,shadowCasters:w.characterShadows.generator.getShadowMap().renderList.length,
        localShadows:w.sceneryShadows?{buildings:[...w.sceneryShadows.buildings].map(m=>m.name),
          treeParts:w.sceneryShadows.trees.size}:undefined};
    })()`);
    result.cpu=cpus()[0].model;
    if(result.resolution.join('x')!=='1920x1080'||!result.frames.length)throw Error('Invalid telemetry or resolution');
    if(!meadow||name==='cruce-mediodia'&&!repeatMeadow){
      const {data}=await command('Page.captureScreenshot',{format:'png',fromSurface:true});
      await writeFile(path.join(output,name+'.png'),Buffer.from(data,'base64'));
    }
    await writeFile(path.join(output,name+'.json'),JSON.stringify(result,null,2)+'\n');
    console.log(name,result.renderer,result.frames.length,result.material);
    if(phase==='after'&&street&&name==='casa-dia'){
      const probe=await evaluate("import('/tests/brisalia-style.browser.mjs').then(m=>m.checkGroundReceivers(w))");
      console.log('Sombras visibles',probe);
      await writeFile(path.join(output,'sombras-en-suelo.json'),JSON.stringify(probe,null,2)+'\n');
    }
  }
  if(lodOnly){
    await evaluate(`(()=>{w.climate.forcedWeather='clear';w.climate.setElapsedHours(24*24+14);
      for(let i=0;i<80;i++)w.climate.update(.1);})()`);
    const {png,...tree}=await evaluate("import('/tests/brisalia-style.browser.mjs').then(m=>m.compareTreeLods(w))");
    await writeFile(path.join(output,'lod-arbol.png'),Buffer.from(png,'base64'));
    await writeFile(path.join(output,'lod-arbol.json'),JSON.stringify(tree,null,2)+'\n');
  }
  if(phase==='after'&&!lodOnly&&!junction&&!moon){
    await evaluate(`(()=>{w.climate.forcedWeather='clear';w.climate.setElapsedHours(7.5);
      for(let i=0;i<500;i++)w.climate.update(.1);fixedView(false);})()`);
    await delay(2000);
    const spring=await evaluate(`({season:w.climate.frame.season,sunHeight:w.climate.frame.sunHeight,
      autumn:w.climate.treeColors.autumnAmount,wetness:w.climate.groundWetness})`);
    const springShot=await command('Page.captureScreenshot',{format:'png'});
    await writeFile(path.join(output,'primavera-sol-bajo.png'),Buffer.from(springShot.data,'base64'));
    const shadows=await evaluate("import('/tests/brisalia-style.browser.mjs').then(m=>m.checkShadowMap(w))");
    const grass=await evaluate("import('/tests/brisalia-style.browser.mjs').then(m=>m.checkTerrainAndGrass(w))");
    const rain=await evaluate(await readFile('scripts/rain-v1.browser.js','utf8'));
    await writeFile(path.join(output,'recorrido.json'),JSON.stringify({spring,shadows,grass,rain},null,2)+'\n');
    const checks=await evaluate(`(async()=>{
      const sky=await import('/tests/sky-postprocess.browser.mjs'),water=await import('/tests/underwater-color.browser.mjs');
      return {sky:await sky.verifySkyPostprocess(),water:await water.verifyUnderwaterColor()};
    })()`);
    await writeFile(path.join(output,'postprocess.json'),JSON.stringify(checks,null,2)+'\n');
  }
  if(phase==='after'&&(junction||moon)&&!meadow){
    await evaluate(`(async()=>{
      const {BRISALIA_SCALE:s}=await import('/src/world/brisaliaLayout.ts'),o=w.village.origin;
      const x=o.x-49*s,z=o.z-72*s;
      await w.travelGeographic(x,z);const y=w.walkHeightAt(x,z);
      const c=w.camera,target=c.target.clone().set(x,y+2.55,z),eye=c.position.clone().set(x-13.8,y+3.65,z-5.2);
      w.scene.onBeforeRenderObservable.remove(window.poseObserver);
      window.poseObserver=w.scene.onBeforeRenderObservable.add(()=>{c.setTarget(target,false,false,true);c.setPosition(eye);});
      document.getElementById('style-review-hud').textContent='#auralia-telemetry {visibility:hidden!important}';
    })()`);
    await delay(6000);
    await until('w.grass.pendingCount===0 && w.mainland.pendingCount===0 && w.scene.getWaitingItemsCount()===0');
    const shot=await command('Page.captureScreenshot',{format:'png'});
    await writeFile(path.join(output,moon?'paseo-2204.png':'paseo.png'),Buffer.from(shot.data,'base64'));
    if(junction){
      const details=await evaluate("import('/tests/brisalia-style.browser.mjs').then(m=>m.checkDistantFacadeDetails(w))");
      await writeFile(path.join(output,'detalle-distante.json'),JSON.stringify(details,null,2)+'\n');
    }
  }
  if(errors.some(e=>e.entry?.url!==origin+'/favicon.ico'))throw Error('See browser-errors.json');
}finally{
  clearTimeout(watchdog);
  await writeFile(path.join(output,lodOnly?'lod-browser-errors.json':'browser-errors.json'),JSON.stringify(errors,null,2)+'\n');
  if(chrome.exitCode===null){await command('Browser.close',{},false).catch(()=>chrome.kill());}
  await closed;
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
