/** Fine plants in the sward sit below the streamed 3D tufts. Bake their pigment
 * and shallow relief into the two existing meadow array slices at import. */
export function meadowDetail(size:number){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=size;
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  ctx.scale(size/512,size/512);
  let seed=184729;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  function wrapped(x:number,y:number,draw:()=>void){
    const wrapX=x<26?512:x>486?-512:0,wrapY=y<26?512:y>486?-512:0;
    for(const dx of wrapX?[0,wrapX]:[0])for(const dy of wrapY?[0,wrapY]:[0]){
      ctx.save();ctx.translate(x+dx,y+dy);draw();ctx.restore();
    }
  }
  const greens=['#566f38','#738d43','#84904c','#607b3c','#878950'];
  const straw=['#a1965c','#ad9d69','#948854'];
  for(let i=0;i<620;i++){
    const x=random()*512,y=random()*512,angle=random()*Math.PI*2;
    const dry=random()<.16,fan=3+Math.floor(random()*3),palette=dry?straw:greens;
    const blades=Array.from({length:fan},()=>({
      direction:(random()-.5)*2.3,length:6+random()*13,width:.65+random()*1.55,
      bend:(random()-.35)*6,color:palette[Math.floor(random()*palette.length)]
    }));
    wrapped(x,y,()=>{
      ctx.rotate(angle);
      for(const b of blades){
        ctx.save();ctx.rotate(b.direction);
        ctx.fillStyle=b.color;ctx.beginPath();ctx.moveTo(0,0);
        ctx.quadraticCurveTo(-b.width,-b.length*.45,b.bend,-b.length);
        ctx.quadraticCurveTo(b.width*1.5,-b.length*.5,0,0);ctx.fill();ctx.restore();
      }
    });
  }
  // Clover grows in small colonies with gaps between them. A central fold on
  // each of the three leaflets catches the changing sun in the normal map.
  for(let colony=0;colony<21;colony++){
    const cx=random()*512,cy=random()*512;
    for(let j=0;j<6;j++){
      const x=(cx+(random()-.5)*60+512)%512,y=(cy+(random()-.5)*60+512)%512;
      const angle=random()*6.28,r=2+random()*2.3,color=greens[Math.floor(random()*greens.length)];
      wrapped(x,y,()=>{
        ctx.rotate(angle);
        for(let k=0;k<3;k++){
          ctx.rotate(Math.PI*2/3);ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(0,0);
          ctx.bezierCurveTo(-r*1.25,-r*.7,-r,-2*r,-.12*r,-1.65*r);
          ctx.bezierCurveTo(r,-2*r,r*1.3,-.7*r,0,0);ctx.fill();
          ctx.fillStyle='#a4ad6d';ctx.beginPath();ctx.moveTo(0,0);
          ctx.lineTo(-.18*r,-1.48*r);ctx.lineTo(.12*r,-1.12*r);ctx.fill();
        }
      });
    }
  }
  return ctx.getImageData(0,0,size,size).data;
}

export function dressMeadowPixels(pixels:Uint8ClampedArray,detail:Uint8ClampedArray,size:number,normal:boolean){
  const height=(p:number)=>detail[p+3]/255*(.65+.35*detail[p]/160);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,a=detail[i+3]/255;
    if(normal){
      const west=(y*size+(x+size-1)%size)*4,north=(((y+size-1)%size)*size+x)*4;
      pixels[i]+=44*(height(west)-height(i));pixels[i+1]+=44*(height(i)-height(north));
    }else if(a){
      const strength=.83*a;
      for(let c=0;c<3;c++)pixels[i+c]+=(detail[i+c]-pixels[i+c])*strength;
    }
  }
}
