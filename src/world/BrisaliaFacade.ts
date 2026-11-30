import { BoundingBox, Vector3, type Mesh } from '@babylonjs/core';

interface Piece {
  vertices: number[];
  min: number[];
  max: number[];
}

/** Rev3 packs independent panes, reveals and plinth runs into meshes by material.
 * Join UV seams for measuring each solid, while keeping every authored UV and normal. */
function piecesOf(mesh: Mesh, positions: ArrayLike<number>): Piece[] {
  const indices = mesh.getIndices();
  if (!indices) return [];
  const parent = Array.from({length: positions.length / 3}, (_, i) => i);
  const root = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const seen = new Map<string, number>();
  for (let i = 0; i < parent.length; i++) {
    const p = 3*i, key = positions[p]+','+positions[p+1]+','+positions[p+2];
    parent[i] = seen.get(key) ?? i;
    seen.set(key, parent[i]);
  }
  for (let t = 0; t < indices.length; t += 3) {
    const a = root(indices[t]);
    parent[root(indices[t+1])] = a;
    parent[root(indices[t+2])] = a;
  }
  const groups = new Map<number, Piece>();
  for (let i = 0; i < parent.length; i++) {
    const id = root(i);
    let g = groups.get(id);
    if (!g) {
      g = {vertices: [], min:[Infinity,Infinity,Infinity], max:[-Infinity,-Infinity,-Infinity]};
      groups.set(id,g);
    }
    g.vertices.push(i);
    for (let k = 0; k < 3; k++) {
      const v = positions[3*i+k];
      g.min[k] = Math.min(g.min[k],v); g.max[k] = Math.max(g.max[k],v);
    }
  }
  return [...groups.values()];
}

/** Work in the exported metre coordinates before Babylon's axis conversion and batching. */
export function fitBrisaliaFacade(meshes: readonly Mesh[], residential: boolean): void {
  const walls = meshes.filter(m => /_(lower_masonry|upper_plaster)(?:_primitive\d+)?$/i.test(m.name))
    .map(m => m.getBoundingInfo().boundingBox);
  if (!walls.length) return;
  // Several gables share a plaster mesh with the entire upper storey.
  for(const m of meshes.filter(m=>/runtime_static/.test(m.name)&&/plaster/.test(m.material?.name??''))){
    const pos=m.getVerticesData('position');
    if(!pos)continue;
    for(const {min,max} of piecesOf(m,pos)){
      if(max[0]-min[0]>3 && max[2]-min[2]>3 && max[1]-min[1]>2)
        walls.push(new BoundingBox(Vector3.FromArray(min),Vector3.FromArray(max)));
    }
  }
  const wallAt = (y:number) => walls.find(w => y >= w.minimum.y && y <= w.maximum.y);
  const lower = wallAt(.5);
  const fronts = new Map<string,number>();
  for (const mesh of meshes) {
    const match = /^(.*_window\d+)_shutter(-?1)$/i.exec(mesh.name);
    if (!match) continue;
    const box = mesh.getBoundingInfo().boundingBox, wall = wallAt(box.center.y);
    if (!wall) {
      fronts.set(match[1]+':'+match[2],box.maximum.z+mesh.position.z);
      continue;
    }
    // The plank back lands on the wall. The straps then sit on the plank face.
    const dz = wall.maximum.z + .006 - box.minimum.z;
    mesh.position.z = dz;
    fronts.set(match[1]+':'+match[2],box.maximum.z+dz);
  }
  for (const mesh of meshes) {
    const match = /^(.*_window\d+)_hinge(-?1)/i.exec(mesh.name);
    const panel = match && fronts.get(match[1]+':'+match[2]);
    if (typeof panel === 'number') mesh.position.z = panel + .002 - mesh.getBoundingInfo().boundingBox.minimum.z;
  }

  const panes: {piece: Piece; shift:number}[] = [];
  for (const m of meshes.filter(m => /glass|glaz/i.test(m.material?.name ?? ''))) {
    const pos = m.getVerticesData('position');
    if (!pos) continue;
    for (const piece of piecesOf(m,pos)) {
      const {min,max} = piece, wall = wallAt((min[1]+max[1])/2);
      if (!wall || max[2]-min[2] > .06 || max[0]-min[0] < .2 || max[1]-min[1] < .2) continue;
      const recess = wall.maximum.z-max[2];
      if (recess > .035 && recess < .21) panes.push({piece,shift:recess-.025});
    }
  }
  for (const mesh of meshes) {
    if (!/runtime_static|glazing|window\d+_(?:jamb|lintel|sill|frame|mullion)/i.test(mesh.name)) continue;
    const pos = mesh.getVerticesData('position');
    if (!pos) continue;
    const result = new Float32Array(pos);
    let changed = false;
    for (const piece of piecesOf(mesh,pos)) {
      const {min,max,vertices} = piece;
      const pane = panes.find(({piece:p}) => min[0]>=p.min[0]-.23 && max[0]<=p.max[0]+.23 &&
        min[1]>=p.min[1]-.23 && max[1]<=p.max[1]+.23 && min[2]>=p.min[2]-.20 && max[2]<=p.max[2]+.16);
      if (pane) {
        for (const i of vertices) result[3*i+2]+=pane.shift;
        changed=true;
      } else if (residential && lower && /granite|limestone/i.test(mesh.material?.name ?? '') &&
                 Math.abs(min[1])<.001 && Math.abs(max[1]-.94)<.001) {
        // End grain meets the adjacent course at each corner. Keep the doorway gap.
        const longX = max[0]-min[0] > max[2]-min[2];
        const outer = longX ? 2 : 0, along = longX ? 0 : 2;
        const lo = lower.minimum.asArray(), hi = lower.maximum.asArray();
        const positive = (min[outer]+max[outer])/2 > lower.center.asArray()[outer];
        const face = positive ? hi[outer]+.055 : lo[outer]-.055;
        for (const i of vertices) {
          const p = i*3;
          const outside = positive ? pos[p+outer]===max[outer] : pos[p+outer]===min[outer];
          result[p+outer]=outside ? face : face+(positive ? -.14 : .14);
          if (pos[p+along]<lo[along]+.3) result[p+along]=lo[along]+(longX ? -.055 : .085);
          if (pos[p+along]>hi[along]-.3) result[p+along]=hi[along]+(longX ? .055 : -.085);
        }
        changed=true;
      }
    }
    if (changed) {
      mesh.makeGeometryUnique();
      mesh.setVerticesData('position',result);
      mesh.refreshBoundingInfo();
    }
  }
}
