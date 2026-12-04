import type {compilePalace} from './PalaceWorker';

/** Binary views share a single decompressed buffer. Vite fingerprints the bake
 * so a new plan cannot reuse an older HTTP cache entry in production. */
export async function loadPalaceGeometry(signal:AbortSignal):Promise<ReturnType<typeof compilePalace>>{
  const response=await fetch(new URL('./palace-geometry.bin',import.meta.url),{signal});
  if(!response.ok||!response.body)throw new Error(`Palace geometry: HTTP ${response.status}`);
  const bytes=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const length=new DataView(bytes).getUint32(0,true);
  const start=4+Math.ceil(length/4)*4;
  const header=new TextDecoder().decode(new Uint8Array(bytes,4,length));
  return JSON.parse(header,(key,value)=>{
    if(typeof value?.offset!=='number'||typeof value.length!=='number')return value;
    const at=start+value.offset;
    return key==='indices'?new Uint32Array(bytes,at,value.length):new Float32Array(bytes,at,value.length);
  });
}
