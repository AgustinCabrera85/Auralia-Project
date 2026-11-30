import type { GeographicSource } from './GeographicSource';
import type { WaterSample } from '../geographicFeatures';
import type { FlowSample } from '../water/riverFlow';
import type { Biome } from '../terrainData';
import type { GeographicBounds } from './GeographicSource';
import type { RiverStrip } from './StudioRivers';
import type { InlandWaterMask } from '../water/InlandWaterMask';

export type HorizonLagoon={bounds:GeographicBounds;level:number};

/** One geography per game session, like WorldEditState. A page reload switches
 * worlds; editor tools and the original game keep the null/default context. */
export interface ActiveWorldGeography {
  source:GeographicSource;
  town:{x:number;z:number};
  firefly:{x:number;z:number};
  destinations:readonly {id:string;name:string;x:number;z:number;floating?:string}[];
  mapMarkup(selected?:string):string;
  waterAt(x:number,z:number):WaterSample|null;
  /** Metadata waterline, including dry banks; mesh clipping uses real terrain. */
  waterFieldAt?(x:number,z:number):WaterSample|null;
  oceanExclusion?:InlandWaterMask;
  readonly tidalMouths?:readonly {x:number;z:number;width:number}[];
  /** World-space waterfall footprints consumed by the streamed pool material. */
  readonly waterImpacts?:readonly {x:number;z:number;radius:number;strength:number}[];
  /** Conservative inland-water mask; must not require resident height sectors. */
  waterMaskAt?(x:number,z:number):boolean;
  flowAt(x:number,z:number,depthAt?:(x:number,z:number)=>number):FlowSample;
  waterNear(cx:number,cz:number,size:number):boolean;
  basinWaterNear?(cx:number,cz:number,size:number):boolean;
  horizonLagoonAt?(x:number,z:number):HorizonLagoon|null;
  /** Two native basins, packed as centre XZ and inverse world radii for rendering. */
  readonly riverLodBasins?:number[];
  riverStrips?(bounds:GeographicBounds):Iterable<RiverStrip>;
  riverLevelAt?(x:number,z:number):number|null;
  ownsLagoon(x:number,z:number):boolean;
  biomeWeights(x:number,z:number):Readonly<Record<Biome,number>>;
  /** Aridity in the current continent, independent of the legacy biome palette. */
  desertAt?(x:number,z:number):number;
  vegetationAt?(x:number,z:number):{trees:number;grass:number};
  /** Signed edge distance for actual roads, trails and bridge ramps/decks. */
  vegetationClearanceAt?(x:number,z:number):number;
  masks(x:number,z:number):{lake:number;river:number;road:number;existingRoadClearance:number};
}
let active:ActiveWorldGeography|null=null;
export const activeGeography=():ActiveWorldGeography|null=>active;
export function setActiveGeography(value:ActiveWorldGeography|null):void{active=value;}
