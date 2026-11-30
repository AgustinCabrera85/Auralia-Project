import { newGame, type SaveGameV1 } from '../domain/types';
import { EQUIPMENT_IDS, type ItemId, emptyInventory } from '../domain/types';
import { START_HOUR } from '../world/climate/ClimateModel';
import { normalizeAbilityProgress } from '../domain/abilities/progress';

/** Se puede reemplazar por IndexedDB o una API remota sin cambiar la lógica del juego. */
export interface SaveRepository {
  load(): SaveGameV1;
  save(state: SaveGameV1): void;
  clear(): void;
}

export class LocalStorageSaveRepository implements SaveRepository {
  constructor(private readonly key = 'auralia:poc:save:v1',private readonly initial:()=>SaveGameV1=newGame){}

  load(): SaveGameV1 {
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return this.initial();
      const parsed: unknown = JSON.parse(raw);
      if (!this.isValidSave(parsed)) return this.initial();
      const inventory={...emptyInventory(),...parsed.inventory};
      const selected=parsed.equippedItem;
      const equippedItem=selected&&EQUIPMENT_IDS.some(item=>item===selected)&&
        (selected==='unarmed'||inventory[selected]>0)?selected:'unarmed';
      return {
        ...parsed,
        inventory,equippedItem,
        abilities:normalizeAbilityProgress(parsed.abilities,{inventory,discoveredPlaces:
          Array.isArray(parsed.discoveredPlaces)?parsed.discoveredPlaces:[]}),
        igneousCheckpoint:typeof parsed.igneousCheckpoint==='string'&&/^[a-zA-Z0-9_]{1,40}$/.test(parsed.igneousCheckpoint)?parsed.igneousCheckpoint:undefined,
        environment: parsed.environment && Number.isFinite(parsed.environment.elapsedHours) &&
          parsed.environment.elapsedHours>=0 && parsed.environment.elapsedHours<=24*365*100
          ?{elapsedHours:parsed.environment.elapsedHours}:{elapsedHours:START_HOUR},
        structures:parsed.structures.map(structure=>{
          const anchor=structure.anchor;
          const valid=anchor&&['cell','edge','corner','roof'].includes(anchor.kind)&&
            Number.isInteger(anchor.i)&&Number.isInteger(anchor.j)&&
            Number.isInteger(anchor.level)&&anchor.level>=0&&anchor.level<=10&&
            (anchor.kind!=='edge'||Number.isInteger(anchor.side)&&anchor.side!>=0&&anchor.side!<=3)&&
            Number.isFinite(structure.baseY);
          return valid?structure:{...structure,anchor:undefined,level:undefined,
            baseY:undefined,legacy:true};
        }),
        discoveredPlaces:Array.isArray(parsed.discoveredPlaces)
          ? parsed.discoveredPlaces.filter((id):id is string=>typeof id==='string'&&/^[a-z0-9-]{1,64}$/.test(id)).slice(0,100)
          : [],
        resourceRespawns:parsed.resourceRespawns&&typeof parsed.resourceRespawns==='object'&&!Array.isArray(parsed.resourceRespawns)
          ? Object.fromEntries(Object.entries(parsed.resourceRespawns).filter(([id,time])=>
            /^[a-z0-9:-]{1,100}$/.test(id)&&typeof time==='number'&&Number.isFinite(time)&&time>=0).slice(0,2000))
          : {}
      };
    } catch (error) {
      console.warn('[Auralia] El guardado no pudo leerse.', error);
      return this.initial();
    }
  }

  save(state: SaveGameV1): void {
    try {
      localStorage.setItem(this.key, JSON.stringify(state));
    } catch (error) {
      console.warn('[Auralia] Guardado local no disponible.', error);
    }
  }

  clear(): void {
    try { localStorage.removeItem(this.key); } catch { /* almacenamiento restringido */ }
  }

  private isValidSave(input: unknown): input is SaveGameV1 {
    if (typeof input !== 'object' || input === null) return false;
    const obj = input as Partial<SaveGameV1>;
    if (obj.version !== 1 || (obj.zone !== 'brisalia' && obj.zone !== 'luciernagas')) return false;
    if (!obj.inventory || !Array.isArray(obj.structures) || !Array.isArray(obj.visited)) return false;
    if (typeof obj.inventory !== 'object') return false;
    const counts = Object.values(obj.inventory as Partial<Record<ItemId, unknown>>);
    if (counts.some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100000)) return false;
    if (obj.structures.length > 2000) return false;
    if (obj.playerPosition !== undefined) {
      const p=obj.playerPosition;
      if(p?.realm!==undefined&&!['albor','umbrael'].includes(p.realm))return false;
      if (!p || (p.zone!=='brisalia'&&p.zone!=='luciernagas') ||
          !Number.isFinite(p.x)||!Number.isFinite(p.z)||Math.abs(p.x)>10000||Math.abs(p.z)>10000) return false;
    }
    if(obj.horsePosition!==undefined){
      const h=obj.horsePosition;
      if(!h||!Number.isFinite(h.x)||!Number.isFinite(h.z)||!Number.isFinite(h.yaw)||
        Math.abs(h.x)>10000||Math.abs(h.z)>10000)return false;
    }
    return obj.structures.every(s => s && typeof s.id === 'string' &&
      ['foundation','floor','wall','stone-wall','metal-wall','door-wall','window-wall',
        'roof','roof-section','post'].includes(s.type) &&
      s.zone === 'brisalia' && Number.isFinite(s.x) && Number.isFinite(s.z) &&
      Number.isFinite(s.rotation));
  }
}
