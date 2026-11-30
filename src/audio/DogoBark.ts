import {audioSettings} from './AudioSettings';

/** A short voiced bark with a noisy attack and two vocal resonances. */
export class DogoBark {
  private context:AudioContext|null=null;
  private sample:AudioBuffer|null=null;
  private volume:GainNode|null=null;
  private readonly unsubscribe=audioSettings.subscribe(()=>{
    if(this.volume)this.volume.gain.value=audioSettings.gain('ambience');
  });
  private readonly unlock=()=>{
    if(typeof AudioContext==='undefined')return;
    this.context??=new AudioContext();
    if(this.context.state==='suspended')void this.context.resume().catch(()=>{});
  };
  constructor(){
    window.addEventListener('pointerdown',this.unlock);window.addEventListener('keydown',this.unlock);
  }
  play(distance:number,pan:number){
    const ctx=this.context;
    if(!ctx||ctx.state!=='running'||audioSettings.gain('ambience')===0)return;
    if(!this.sample){
      const rate=22050;this.sample=ctx.createBuffer(1,Math.ceil(rate*.29),rate);
      const pcm=this.sample.getChannelData(0);
      let phase=0,seed=7351;
      for(let i=0;i<pcm.length;i++){
        const t=i/rate,f0=122+105*Math.exp(-((t-.047)**2)/.0018)-48*t;
        phase+=2*Math.PI*f0/rate;
        let voice=0;
        for(let k=1;k<=16;k++){
          const hz=k*f0;
          const resonance=.7*Math.exp(-(((hz-620)/230)**2))+.35*Math.exp(-(((hz-1460)/390)**2));
          voice+=Math.sin(k*phase)*(.4/k+resonance*.36);
        }
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        const breath=(seed/2147483648-1)*(.04+.26*Math.exp(-t*34));
        pcm[i]=Math.tanh(voice+breath)*Math.min(1,t/.012)*Math.exp(-t*9)*Math.min(1,(.29-t)/.06);
      }
      this.volume=ctx.createGain();this.volume.gain.value=audioSettings.gain('ambience');this.volume.connect(ctx.destination);
    }
    const sound=ctx.createBufferSource(),gain=ctx.createGain(),stereo=ctx.createStereoPanner();
    sound.buffer=this.sample;gain.gain.value=.68/(1+distance/40);stereo.pan.value=Math.max(-1,Math.min(1,pan));
    sound.connect(gain).connect(stereo).connect(this.volume!);
    sound.onended=()=>{sound.disconnect();gain.disconnect();stereo.disconnect();};sound.start();
  }
  dispose(){
    window.removeEventListener('pointerdown',this.unlock);window.removeEventListener('keydown',this.unlock);
    this.unsubscribe();void this.context?.close().catch(()=>{});this.context=null;this.volume=null;this.sample=null;
  }
}
