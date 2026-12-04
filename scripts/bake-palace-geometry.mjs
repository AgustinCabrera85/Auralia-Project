// Run after editing the palace plan, geometry or furnishings.
// node scripts/bake-palace-geometry.mjs [--check]
import {readFile, writeFile} from 'node:fs/promises';
import {gunzipSync,gzipSync} from 'node:zlib';
import {createServer} from 'vite';

const output=new URL('../src/world/palace/palace-geometry.bin',import.meta.url);
const vite=await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,watch:null},appType:'custom'});
try {
  const {compilePalace}=await vite.ssrLoadModule('/src/world/palace/PalaceWorker.ts');
  const model=compilePalace();
  // Weld only identical position/normal/UV tuples within a material batch.
  // Hard edges, tile seams, winding and collider triangle order are preserved.
  for(const {data} of model.batches){
    const vertices=new Map(),positions=[],normals=[],uvs=[],colors=[];
    for(let t=0;t<data.indices.length;t++){
      const i=data.indices[t],p=i*3,u=i*2;
      const tuple=[data.positions[p],data.positions[p+1],data.positions[p+2],
        data.normals[p],data.normals[p+1],data.normals[p+2],data.uvs[u],data.uvs[u+1]];
      if(data.colors)tuple.push(...data.colors.subarray(i*4,i*4+4));
      const key=tuple.join('|');
      let index=vertices.get(key);
      if(index===undefined){
        index=positions.length/3;vertices.set(key,index);
        positions.push(tuple[0],tuple[1],tuple[2]);normals.push(tuple[3],tuple[4],tuple[5]);uvs.push(tuple[6],tuple[7]);
        if(data.colors)colors.push(tuple[8],tuple[9],tuple[10],tuple[11]);
      }
      data.indices[t]=index;
    }
    data.positions=new Float32Array(positions);data.normals=new Float32Array(normals);data.uvs=new Float32Array(uvs);
    if(data.colors)data.colors=new Float32Array(colors);
  }
  let offset=0;
  const buffers=[];
  const header=Buffer.from(JSON.stringify(model,(_key,value)=>{
    if(!ArrayBuffer.isView(value))return value;
    const view={offset,length:value.length};
    buffers.push(Buffer.from(value.buffer,value.byteOffset,value.byteLength));offset+=value.byteLength;
    return view;
  }));
  const prefix=Buffer.alloc(4+Math.ceil(header.length/4)*4);
  prefix.writeUInt32LE(header.length);header.copy(prefix,4);
  const raw=Buffer.concat([prefix,...buffers]);
  if(process.argv.includes('--check')){
    if(!gunzipSync(await readFile(output)).equals(raw))throw Error('Palace geometry changed. Run node scripts/bake-palace-geometry.mjs');
    console.log('The baked palace matches its source geometry.');
  }else{
    const asset=gzipSync(raw,{level:6});
    await writeFile(output,asset);
    console.log(`Palace geometry: ${model.batches.length} batches, ${(asset.length/1e6).toFixed(1)} MB compressed`);
  }
}finally{await vite.close();}
