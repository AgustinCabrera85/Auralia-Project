import {Color4, ParticleSystem, RawTexture, Vector3, type Scene} from '@babylonjs/core';

// Port of Bosque Babylon's EnemyAshEffect (minor / ShadowGrabber profile).
// Only sizes, velocities and gravity are converted to Auralia world units.
export const SHADOW_GRABBER_SHRINK_SECONDS=.7;
export const SHADOW_GRABBER_ASH_SECONDS=2;

export class ShadowGrabberAsh {
  private readonly texture:RawTexture;
  private readonly systems:ParticleSystem[]=[];
  private readonly busy=new Set<ParticleSystem>();
  private readonly speed:number;

  constructor(private readonly scene:Scene,private readonly unitsPerMetre:number,capacity:number){
    const data=new Uint8Array(64);
    const alpha=[0,75,75,0,75,210,210,75,75,210,210,75,0,75,75,0];
    alpha.forEach((a,i)=>{data.fill(255,i*4,i*4+3);data[i*4+3]=a;});
    this.texture=RawTexture.CreateRGBATexture(data,4,4,scene,false,false);
    this.texture.hasAlpha=true;
    for(let i=0;i<capacity;i++)this.createSystem();
    this.speed=this.systems[0].updateSpeed;
    for(const particles of this.systems)particles.isReady();
  }
  private createSystem(){
    const scale=this.unitsPerMetre;
    const p=new ParticleSystem('Cenizas de Shadowgrabber',140,this.scene);
    p.particleTexture=this.texture;
    p.minEmitPower=.55*scale;p.maxEmitPower=1.6*scale;
    p.minLifeTime=.6;p.maxLifeTime=1.35;
    p.minSize=.045*scale;p.maxSize=.15*scale;
    p.emitRate=210;p.targetStopDuration=.55;
    p.gravity=new Vector3(0,-.85*scale,0);
    p.color1=new Color4(.55,.52,.49,.9);
    p.color2=new Color4(.32,.31,.33,.75);
    p.colorDead=new Color4(.16,.16,.17,0);
    p.blendMode=ParticleSystem.BLENDMODE_STANDARD;
    p.applyFog=false;p.emitter=Vector3.Zero();
    p.createBoxEmitter(Vector3.Up(),Vector3.Up(),Vector3.Zero(),Vector3.Zero());
    this.systems.push(p);
    return p;
  }
  start(minimum:Vector3,maximum:Vector3){
    const p=this.systems.find(system=>!this.busy.has(system))??this.createSystem();
    this.busy.add(p);p.reset();p.updateSpeed=this.speed;
    const center=Vector3.Center(minimum,maximum);
    p.emitter=center;
    p.createBoxEmitter(new Vector3(-.8,.35,-.8),new Vector3(.8,1.6,.8),minimum.subtract(center),maximum.subtract(center));
    p.start();
    return p;
  }
  pause(system:ParticleSystem,paused:boolean){system.updateSpeed=paused?0:this.speed;}
  release(system:ParticleSystem){system.stop();system.reset();this.busy.delete(system);}
  dispose(){for(const p of this.systems)p.dispose(false);this.busy.clear();this.texture.dispose();}
}
