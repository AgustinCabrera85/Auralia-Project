import type { ZoneId } from '../data/world';
import { BUILD_CATALOG, RECIPES, hasCost } from './recipes';
import { type BuildType, type EquipmentId, type ItemId, type MaterialId,
  type SaveGameV1, type Structure } from './types';
import { canReplaceWall, planBuild, removalProblem, wallReplacementProblem, type BuildEnvironment } from './buildingRules';
import { sampleMainlandHeight } from '../world/terrainData';
import type { SaveRepository } from '../persistence/SaveRepository';
import { BRISALIA_SWORD_NAME, brisaliaSwordLevel } from './brisaliaSword';
import { normalizeAbilityProgress, isAbilityId } from './abilities/progress';
import { abilityDefinition } from './abilities/catalog';
import type { AbilityId } from './abilities/types';
import { levelProgress, normalizeAdventure } from './adventure';

export type Milestone = 'collect' | 'craft' | 'build' | 'sail' | 'light' | 'complete';
export type StoreListener = (state: Readonly<SaveGameV1>) => void;

export class GameStore {
  private data: SaveGameV1;
  private readonly listeners = new Set<StoreListener>();
  private nextId = 0;
  private lastPlacedId:string|null=null;
  private buildEnvironment:()=>BuildEnvironment=()=>({heightAt:sampleMainlandHeight});

  constructor(private readonly repository: SaveRepository) {
    this.data = repository.load();
    this.data.adventure = normalizeAdventure(this.data.adventure);
    this.data.abilities=normalizeAbilityProgress(this.data.abilities,this.data);
    this.nextId = this.data.structures.length;
  }

  get state(): Readonly<SaveGameV1> { return this.data; }
  get adventure() { return this.data.adventure!; }

  advanceAdventure(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const stats = this.adventure, before = stats.played;
    stats.played += seconds;
    const periods = (interval: number) => Math.floor(stats.played / interval) - Math.floor(before / interval);
    if (!periods(30)) return;
    stats.food = Math.max(0, stats.food - periods(60));
    stats.rest = Math.max(0, stats.rest - periods(90));
    this.commit();
  }

  defeatGuard(id: string, xp: number): string {
    const stats = this.adventure;
    if ((stats.defeatedUntil[id] ?? 0) > stats.played) return '';
    const before = levelProgress(stats.xp);
    stats.defeatedUntil[id] = stats.played + 120;
    stats.xp = Math.min(10000000, stats.xp + xp);
    const after = levelProgress(stats.xp);
    stats.health += after.maxHealth - before.maxHealth;
    this.commit();
    return after.level > before.level ? `+${xp} EXP · ¡Santi alcanzó el nivel ${after.level}!` : `+${xp} EXP`;
  }

  /** Restore health and record the safe location in the same save on defeat. */
  takeDamage(amount: number, safe: {x:number;z:number}): boolean {
    const stats = this.adventure;
    const fatigue = (stats.food < 20 ? 2 : 0) + (stats.rest < 20 ? 2 : 0);
    stats.health = Math.max(0, stats.health - amount - fatigue);
    const defeated = stats.health === 0;
    if (defeated) {
      stats.health = levelProgress(stats.xp).maxHealth;
      stats.food = Math.max(35, stats.food);
      stats.rest = Math.max(50, stats.rest);
      this.data.zone = 'brisalia';
      this.data.playerPosition = {zone:'brisalia', x:safe.x, z:safe.z};
    }
    this.commit();
    return defeated;
  }

  eat(): string {
    const s = this.adventure, max = levelProgress(s.xp).maxHealth;
    if (!s.rations) return 'Te faltan raciones. Podés reponerlas en Brisalia.';
    if (s.food === 100 && s.health === max) return 'Santi ya está satisfecho y tiene toda su vida.';
    s.rations--; s.food = Math.min(100, s.food + 35); s.health = Math.min(max, s.health + 15);
    this.commit();
    return 'Santi comió una ración.';
  }

  replenishRations(): string {
    if (this.adventure.rations >= 4) return 'Ya llevás provisiones suficientes.';
    this.adventure.rations = 4;
    this.commit();
    return 'Guardaste cuatro raciones para el camino.';
  }

  restAtCamp(elapsedHours:number): string {
    const s = this.adventure, max = levelProgress(s.xp).maxHealth;
    if (s.food < 10) return 'Comé algo antes de descansar.';
    if (s.rest === 100 && s.health === max) return 'Santi ya está descansado.';
    s.food -= 10; s.health = Math.min(max, s.health + 45); s.rest = 100;
    this.data.environment={elapsedHours:elapsedHours+6};
    this.commit();
    return 'Santi descansó y recuperó hasta 45 de vida.';
  }
  get swordLevel(){return brisaliaSwordLevel(this.data);}
  /** Only the sacred chamber unlocks fire; old harvested fragments do not. */
  get hasFirePower():boolean{return this.data.abilities?.unlocked.includes('igneo_fire')??false;}
  awakenFirePower():boolean{return this.claimDiscoveryReward('reino-igneo-cristal','fireCrystal',1);}
  /** Reward/mission API: idempotent and never spends inventory. */
  unlockAbility(id:AbilityId):boolean{
    if(!isAbilityId(id)||this.data.abilities!.unlocked.includes(id))return false;
    this.data.abilities!.unlocked.push(id);this.commit();return true;
  }
  selectAbility(id:AbilityId):boolean{
    if(!isAbilityId(id)||!this.data.abilities!.unlocked.includes(id)||
      abilityDefinition(id).implementation!=='available'||abilityDefinition(id).slot!=='special')return false;
    if(this.data.abilities!.selected!==id){this.data.abilities!.selected=id;this.commit();}
    return true;
  }
  advanceAbility(id:AbilityId,level:number):boolean{
    if(!isAbilityId(id)||!this.data.abilities!.unlocked.includes(id))return false;
    const definition=abilityDefinition(id);
    if(definition.levelSource==='sword'||definition.implementation!=='available'||
      !Number.isInteger(level)||level<= (this.data.abilities!.levels[id]??1)||
      !definition.profiles.some(p=>p.level===level))return false;
    this.data.abilities!.levels[id]=level;this.commit();return true;
  }
  equip(item:EquipmentId):{ok:boolean;message:string}{
    if(item!=='unarmed'&&(this.data.inventory[item]??0)<1)
      return {ok:false,message:'Todavía no tenés ese objeto.'};
    this.data.equippedItem=item;
    this.commit();
    const label=item==='unarmed'?'Mano limpia':
      item==='sword'?`${BRISALIA_SWORD_NAME} · nivel ${this.swordLevel}`:item==='pickaxe'?'Pico':
      item==='hammer'?'Martillo':'Linterna mágica';
    return {ok:true,message:`Equipo seleccionado: ${label}.`};
  }
  setBuildEnvironment(provider:()=>BuildEnvironment):void{this.buildEnvironment=provider;}

  subscribe(listener: StoreListener): () => void {
    this.listeners.add(listener);
    listener(this.data);
    return () => this.listeners.delete(listener);
  }

  private commit(): void {
    this.data.abilities=normalizeAbilityProgress(this.data.abilities,this.data);
    this.data.updatedAt = new Date().toISOString();
    this.repository.save(this.data);
    for (const listener of this.listeners) listener(this.data);
  }

  /** Persist the environmental clock periodically rather than every frame. */
  setEnvironmentTime(elapsedHours:number):void {
    if(!Number.isFinite(elapsedHours)||elapsedHours<0||elapsedHours>24*365*100)return;
    this.data.environment={elapsedHours};
    this.commit();
  }

  collect(resource: MaterialId, amount: number): boolean {
    if (!Number.isInteger(amount) || amount < 1 || amount > 10) return false;
    this.data.inventory[resource] += amount;
    this.commit();
    return true;
  }

  resourceReadyAt(id:string):number{return this.data.resourceRespawns?.[id]??0;}

  /** Atomic harvest: cooldown and inventory are committed together. */
  collectResourceNode(id:string,resource:MaterialId,amount:number,cooldownMs:number,now=Date.now()):boolean {
    if(!/^[a-z0-9:-]{1,100}$/.test(id)||!Number.isInteger(amount)||amount<1||amount>10||
      !Number.isFinite(now)||!Number.isFinite(cooldownMs)||cooldownMs<1000||cooldownMs>3600000)return false;
    const respawns=this.data.resourceRespawns??(this.data.resourceRespawns={});
    if((respawns[id]??0)>now)return false;
    for(const [oldId,readyAt] of Object.entries(respawns))if(readyAt<=now)delete respawns[oldId];
    this.data.inventory[resource]+=amount;
    respawns[id]=now+cooldownMs;
    this.commit();
    return true;
  }

  craft(recipeId: string): { ok: boolean; message: string } {
    const recipe = RECIPES.find(r => r.id === recipeId);
    if (!recipe) return { ok: false, message: 'Receta desconocida.' };
    if (!hasCost(this.data.inventory, recipe.requires)) return { ok: false, message: 'Todavía faltan materiales.' };
    if (this.data.inventory[recipe.output] >= 1) return { ok: false, message: 'Ya fabricaste ese objeto.' };
    for (const [key, amount] of Object.entries(recipe.requires) as [ItemId, number][]) {
      this.data.inventory[key] -= amount;
    }
    this.data.inventory[recipe.output]++;
    this.commit();
    return { ok: true, message: `¡Fabricaste ${recipe.title}!` };
  }

  canBuild(type: BuildType, x: number, z: number, rotation=0): ReturnType<typeof planBuild> {
    const definition = BUILD_CATALOG.find(item => item.type === type);
    if (!definition) return { ok: false, message: 'Pieza inexistente.' };
    if (this.data.zone !== 'brisalia') return { ok: false, message: 'La primera parcela está en Brisalia.' };
    if (this.data.inventory.hammer < 1) return { ok: false, message: 'Primero fabricá un martillo.' };
    const decision=planBuild(type,x,z,rotation,this.data.structures,this.buildEnvironment());
    if(!decision.ok)return decision;
    if(!hasCost(this.data.inventory,definition.requires))
      return {...decision,ok:false,message:'Necesitás más materiales.'};
    return decision;
  }

  build(type: BuildType, x: number, z: number, rotation: number): { ok: boolean; message: string; structure?: Structure } {
    const allowed = this.canBuild(type, x, z, rotation);
    if (!allowed.ok || !allowed.plan) return allowed;
    const definition = BUILD_CATALOG.find(item => item.type === type)!;
    for (const [key, amount] of Object.entries(definition.requires) as [ItemId, number][]) {
      this.data.inventory[key] -= amount;
    }
    const structure: Structure = {
      id: `build-${Date.now()}-${this.nextId++}`,
      type,zone:'brisalia',x:allowed.plan.x,z:allowed.plan.z,
      rotation:allowed.plan.rotation,anchor:allowed.plan.anchor,level:0,baseY:allowed.plan.baseY
    };
    this.data.structures.push(structure);
    this.lastPlacedId=structure.id;
    this.commit();
    return { ok: true, message: `¡Colocaste ${definition.title}!`, structure };
  }

  removeStructure(id:string):{ok:boolean;message:string;structure?:Structure}{
    const index=this.data.structures.findIndex(s=>s.id===id);
    if(index<0)return {ok:false,message:'No encontramos esa pieza.'};
    const structure=this.data.structures[index];
    const problem=removalProblem(structure,this.data.structures);
    if(problem)return {ok:false,message:problem};
    const cost=BUILD_CATALOG.find(item=>item.type===structure.type)?.requires;
    if(cost)for(const [key,amount] of Object.entries(cost) as [ItemId,number][])
      this.data.inventory[key]+=amount;
    this.data.structures.splice(index,1);
    if(this.lastPlacedId===id)this.lastPlacedId=null;
    this.commit();
    return {ok:true,message:'Pieza retirada. Recuperaste todos sus materiales.',structure};
  }

  replaceWall(id:string,type:BuildType):{ok:boolean;message:string;structure?:Structure}{
    const old=this.data.structures.find(s=>s.id===id);
    const next=BUILD_CATALOG.find(item=>item.type===type);
    if(!old||!next||!canReplaceWall(old.type,type)||old.legacy||!old.anchor)
      return {ok:false,message:'Elegí una pared existente y otro material compatible.'};
    const placement=wallReplacementProblem(old,type,this.data.structures,
      this.buildEnvironment().player);
    if(placement)return {ok:false,message:placement};
    const previous=BUILD_CATALOG.find(item=>item.type===old.type)!.requires;
    const available={...this.data.inventory};
    for(const [key,amount] of Object.entries(previous) as [ItemId,number][])
      available[key]+=amount;
    if(!hasCost(available,next.requires))return {ok:false,message:'Faltan materiales para reemplazar esa pared.'};
    for(const [key,amount] of Object.entries(previous) as [ItemId,number][])
      this.data.inventory[key]+=amount;
    for(const [key,amount] of Object.entries(next.requires) as [ItemId,number][])
      this.data.inventory[key]-=amount;
    const replacement={...old,type};
    this.data.structures[this.data.structures.indexOf(old)]=replacement;
    this.commit();
    return {ok:true,message:`Pared cambiada por ${next.title}.`,structure:replacement};
  }

  undoLastBuild():{ok:boolean;message:string;structure?:Structure}{
    if(!this.lastPlacedId)return {ok:false,message:'No hay una colocación reciente para deshacer.'};
    return this.removeStructure(this.lastPlacedId);
  }

  parkHorse(horse:NonNullable<SaveGameV1['horsePosition']>):void {
    if(!Number.isFinite(horse.x)||!Number.isFinite(horse.z)||!Number.isFinite(horse.yaw)||
      Math.abs(horse.x)>10000||Math.abs(horse.z)>10000)return;
    this.data.horsePosition={...horse};
    this.commit();
  }

  setPlayerPosition(zone:ZoneId,x:number,z:number,realm?:string,horse?:SaveGameV1['horsePosition']):void {
    if(this.data.zone!==zone||!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>10000||Math.abs(z)>10000)return;
    const old=this.data.playerPosition;
    const parked=this.data.horsePosition;
    const horseMoved=horse&&(!parked||Math.hypot(parked.x-horse.x,parked.z-horse.z)>.25||Math.abs(parked.yaw-horse.yaw)>.02);
    if(old?.zone===zone && old.realm===realm && Math.hypot(old.x-x,old.z-z)<1.5&&!horseMoved)return;
    if(horseMoved)this.data.horsePosition={...horse};
    this.data.playerPosition={zone,x,z,...(realm?{realm}:{})};
    this.commit();
  }

  discoverPlace(id:string):void {
    if(!/^[a-z0-9-]{1,64}$/.test(id))return;
    const discovered=this.data.discoveredPlaces??(this.data.discoveredPlaces=[]);
    if(discovered.includes(id)||discovered.length>=100)return;
    discovered.push(id);
    this.commit();
  }

  setIgneousCheckpoint(id:string):void {
    if(!/^[a-zA-Z0-9_]{1,40}$/.test(id)||this.data.igneousCheckpoint===id)return;
    this.data.igneousCheckpoint=id;this.commit();
  }

  /** Discovery and its one-time reward are one save operation. */
  claimDiscoveryReward(id:string,resource:MaterialId,amount:number):boolean {
    if(!/^[a-z0-9-]{1,64}$/.test(id)||!Number.isInteger(amount)||amount<1||amount>10)return false;
    const discovered=this.data.discoveredPlaces??(this.data.discoveredPlaces=[]);
    if(discovered.includes(id)||discovered.length>=100)return false;
    discovered.push(id);this.data.inventory[resource]+=amount;this.commit();return true;
  }

  travel(zone: ZoneId): void {
    this.data.zone = zone;
    this.data.playerPosition=undefined;
    if (!this.data.visited.includes(zone)) this.data.visited.push(zone);
    this.commit();
  }

  get milestone(): Milestone {
    if (this.data.inventory.hammer < 1) return this.data.inventory.wood >= 2 && this.data.inventory.stone >= 1 ? 'craft' : 'collect';
    if (this.data.structures.length < 3) return 'build';
    if (!this.data.visited.includes('luciernagas')) return 'sail';
    if (this.data.inventory.lantern < 1) return 'light';
    return 'complete';
  }

  reset(): void {
    this.repository.clear();
    this.data = this.repository.load();
    this.data.adventure = normalizeAdventure(this.data.adventure);
    this.nextId = 0;
    this.lastPlacedId=null;
    this.commit();
  }
}
