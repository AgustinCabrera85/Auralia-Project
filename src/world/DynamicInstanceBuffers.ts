import type { Mesh } from '@babylonjs/core';

type Stream={data:Float32Array;stride:number;length:number};
const streams=new WeakMap<Mesh,Map<string,Stream>>();

/** Reuse GPU storage for moving vegetation selections. Capacity is bounded by
 * the largest resident selection, not the number of refreshes or distance walked. */
export function updateInstanceBuffer(mesh:Mesh,kind:string,values:ArrayLike<number>,stride:number):number{
  let attributes=streams.get(mesh);
  if(!attributes)streams.set(mesh,attributes=new Map());
  let stream=attributes.get(kind);
  const count=values.length/stride;
  if(count===0){
    if(kind==='matrix')mesh.thinInstanceCount=0;
    if(stream)stream.length=0;
    return stream?.data.byteLength??0;
  }
  if(!stream||stream.stride!==stride||stream.data.length<values.length){
    const capacity=2**Math.ceil(Math.log2(Math.max(1,count)));
    stream={data:new Float32Array(capacity*stride),stride,length:values.length};
    stream.data.set(values);attributes.set(kind,stream);
    // SetBuffer normally scans the whole capacity. Publish the real instance
    // count first, then evaluate its bounds once, without unused/stale slots.
    const skipBounds=mesh.doNotSyncBoundingInfo;
    mesh.doNotSyncBoundingInfo=true;
    try{mesh.thinInstanceSetBuffer(kind,stream.data,stride,false);}
    finally{mesh.doNotSyncBoundingInfo=skipBounds;}
  }else{
    // Many species and rock batches keep exactly the same instances across a
    // sector boundary. Avoid both the GPU write and the CPU bounds scan.
    if(stream.length===values.length){
      let i=0;
      while(i<values.length&&stream.data[i]===Math.fround(values[i]))i++;
      if(i===values.length)return stream.data.byteLength;
    }
    stream.length=values.length;
    stream.data.set(values);
    if(kind==='matrix')mesh.thinInstanceCount=count;
    mesh.thinInstanceBufferUpdated(kind);
  }
  if(kind==='matrix'){
    mesh.thinInstanceCount=count;
    if(!mesh.doNotSyncBoundingInfo)mesh.thinInstanceRefreshBoundingInfo(false);
  }
  return stream.data.byteLength;
}
