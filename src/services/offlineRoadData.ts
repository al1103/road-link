import { cumulative, distance, pointAt, projectOnRoute } from '../domain/geometry';
import { buildRoadQuery,parseRoadData,type RoadData,type RoadFeature,type SpeedSection } from '../domain/roadData';
import type { Coordinate, Route } from '../domain/types';
import type { UserRoadEdit } from '../domain/userRoadEdits';
export const PACK_BASE='/data/vn-osm-20261120/';
type Tile={path:string;bytes:number;sha256:string;elements:number};
export type RoadPackManifest={schema:1;country:'VN';version:string;sourceUrl:string;license:string;attribution:string;coverageNotice:string;wayCount:number;nodeCount:number;tiles:Record<string,Tile>};
let manifestPromise:Promise<RoadPackManifest>|null=null;
const tileCache=new Map<string,unknown[]>();
const inFlight=new Map<string,Promise<unknown[]>>();

async function readPack<T>(url: string, read: (response: Response) => Promise<T>, unavailable: string, cache: RequestCache = 'default'): Promise<T> {
  // AbortSignal.timeout is missing on older supported WebKit versions.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 20000);
  try {
    const response = await fetch(url, { cache, signal: controller.signal });
    if (!response.ok) throw new Error(unavailable);
    return await read(response);
  } catch (error) {
    if (timedOut) throw new Error('Đọc dữ liệu đường phản hồi chậm. Vui lòng thử lại.');
    throw error;
  } finally { clearTimeout(timer); }
}

export function tilesForRoute(route:Route,along:number):string[] {
  const window=buildRoadQuery(route,along),lengths=cumulative(route.coordinates);
  const points=[pointAt(route.coordinates,lengths,window.start),...route.coordinates.filter((_,i)=>lengths[i]>=window.start&&lengths[i]<=window.end),pointAt(route.coordinates,lengths,window.end)];
  const lat=points.map(p=>p.lat),lon=points.map(p=>p.lng),pad=.0004;
  const minLat=Math.floor((Math.min(...lat)-pad)*10),maxLat=Math.floor((Math.max(...lat)+pad)*10);
  const minLon=Math.floor((Math.min(...lon)-pad)*10),maxLon=Math.floor((Math.max(...lon)+pad)*10);
  if((maxLat-minLat+1)*(maxLon-minLon+1)>16)throw new Error('Phạm vi dữ liệu đường quá lớn.');
  const keys=[];for(let x=minLat;x<=maxLat;x++)for(let y=minLon;y<=maxLon;y++)keys.push(`${x}_${y}`);
  return keys;
}
export async function loadRoadManifest():Promise<RoadPackManifest>{
  if(!manifestPromise)manifestPromise=(async()=>{
    const raw=await readPack(PACK_BASE+'manifest.json?revision=warnings-v2', r=>r.text(), 'Chưa có gói dữ liệu đường Việt Nam trên thiết bị.', 'no-cache');
    if(raw.length>2_000_000)throw new Error('Manifest dữ liệu quá lớn.');
    const m=JSON.parse(raw);if(!m||m.schema!==1||m.country!=='VN'||typeof m.tiles!=='object'||!m.tiles||Array.isArray(m.tiles)||typeof m.version!=='string')throw new Error('Gói dữ liệu Việt Nam không hợp lệ.');
    return m as RoadPackManifest;
  })().catch(e=>{manifestPromise=null;throw e;});
  return manifestPromise;
}
export async function loadTile(key:string,tile:Tile):Promise<unknown[]>{
  if(!/^\d{1,4}_\d{1,4}$/.test(key)||!tile||tile.path!==`tiles/${key}.json`||!Number.isSafeInteger(tile.bytes)||tile.bytes<=0||tile.bytes>12_000_000||!Number.isSafeInteger(tile.elements)||tile.elements<0||typeof tile.sha256!=='string'||!/^[a-f0-9]{64}$/.test(tile.sha256))throw new Error('Chỉ mục dữ liệu không hợp lệ.');
  // A pack update may replace a tile at the same coordinate while the app remains open.
  const cacheKey=`${key}/${tile.sha256}/${tile.bytes}/${tile.elements}`;
  const cached=tileCache.get(cacheKey);if(cached)return cached;
  const existing=inFlight.get(cacheKey);if(existing)return existing;
  const task=(async()=>{
    const bytes=await readPack(PACK_BASE+tile.path+'?sha256='+tile.sha256, r=>r.arrayBuffer(), 'Thiếu phần dữ liệu đường đã đóng gói.');
    if(bytes.byteLength!==tile.bytes)throw new Error('Phần dữ liệu đường chưa tải đủ.');
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hex=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('');
    if(hex!==tile.sha256)throw new Error('Kiểm tra toàn vẹn dữ liệu đường thất bại.');
    const data=JSON.parse(new TextDecoder().decode(bytes));if(!data||!Array.isArray(data.elements)||data.elements.length!==tile.elements)throw new Error('Dữ liệu đường sai cấu trúc.');
    if(tileCache.size>=16)tileCache.delete(tileCache.keys().next().value!);tileCache.set(cacheKey,data.elements);return data.elements;
  })();
  inFlight.set(cacheKey,task);try{return await task;}finally{inFlight.delete(cacheKey);}
}
export async function fetchOfflineRoadData(route:Route,along:number,signal:AbortSignal):Promise<RoadData>{
  if(signal.aborted)throw new DOMException('Aborted','AbortError');
  const m=await loadRoadManifest();if(signal.aborted)throw new DOMException('Aborted','AbortError');
  const keys=tilesForRoute(route,along).filter(key=>m.tiles[key]);
  const chunks=await Promise.all(keys.map(key=>loadTile(key,m.tiles[key])));
  if(signal.aborted)throw new DOMException('Aborted','AbortError');
  const objects=new Map<string,unknown>();
  for(const chunk of chunks)for(const obj of chunk){const el=obj as {type?:string;id?:number};if(el&&['way','node'].includes(el.type??'')&&Number.isSafeInteger(el.id))objects.set(`${el.type}/${el.id}`,el);}
  const result=parseRoadData({elements:[...objects.values()]},route,buildRoadQuery(route,along));
  return {...result,source:{kind:'offline',version:m.version,attribution:m.attribution,license:m.license,wayCount:m.wayCount,nodeCount:m.nodeCount}};
}

/** Cover both distance pages and dense OSM-node pages, including the destination. */
export function routeScanRequests(route:Route):number[] {
  const total=cumulative(route.coordinates).at(-1)??0;
  const triggers=[0,total];
  for(let along=4300.01;along<total;along+=4000)triggers.push(along);
  for(let i=500;i<(route.osmEdges?.length??0);i+=500)triggers.push(route.osmEdges![i].start+.01);
  return [...new Set(triggers.sort((a,b)=>a-b).map(along=>{
    const page=Math.floor(Math.max(0,along-300)/4000);
    const edgePage=Math.floor(Math.max(0,route.osmEdges?.findIndex(e=>e.end>=along)??0)/500);
    const edgeStart=route.osmEdges?.[edgePage*500]?.start;
    const edgeAnchor=typeof edgeStart==='number'?Math.min(total,edgeStart+.01):0;
    return Math.max(page*4000+300,edgeAnchor);
  }))];
}

/** Scan the bundled source only; never issue a full-route batch to public Overpass. */
export async function fetchOfflineRouteData(route:Route,signal:AbortSignal,onProgress?:(data:RoadData)=>void):Promise<RoadData> {
  const requests=routeScanRequests(route),total=cumulative(route.coordinates).at(-1)??0;
  const features=new Map<string,RoadFeature>(),sections=new Map<string,SpeedSection>();
  const ranges:Array<{start:number;end:number}>=[];
  let snapshot:RoadData|null=null,lastPublished=0;
  for(let i=0;i<requests.length;i++){
    if(signal.aborted)throw new DOMException('Aborted','AbortError');
    const part=await fetchOfflineRoadData(route,requests[i],signal);
    ranges.push({start:part.windowStart,end:part.windowEnd});
    for(const feature of part.features){const previous=features.get(feature.id);if(!previous||feature.along<previous.along)features.set(feature.id,feature);}
    for(const section of part.sections)sections.set(section.id,section);
    const complete=i===requests.length-1;
    if(complete){
      let covered=0;
      for(const range of ranges.sort((a,b)=>a.start-b.start)){if(range.start>covered+1)throw new Error('Chưa quét đủ toàn tuyến. Một phần dữ liệu chưa được kiểm tra.');covered=Math.max(covered,range.end);}
      if(covered<total-1)throw new Error('Chưa quét tới cuối tuyến. Vui lòng thử tải lại dữ liệu.');
    }
    if(complete||!snapshot||Date.now()-lastPublished>=200){
      snapshot={...part,scope:'route',windowStart:0,windowEnd:total,sections:[...sections.values()].sort((a,b)=>a.start-b.start),features:[...features.values()].sort((a,b)=>a.along-b.along),scan:{completed:i+1,total:requests.length,complete}};
      onProgress?.(snapshot);lastPublished=Date.now();
    }
    if(!complete)await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
  if(!snapshot)throw new Error('Chưa đọc được dữ liệu toàn tuyến.');
  return snapshot;
}

type TurnRestrictionKind = 'no_left' | 'no_right' | 'no_uturn' | 'no_turn_any' | 'entry';

function classifyRestrictionTags(tags: Record<string, string>, profile: 'car' | 'bike' | 'walk' = 'car'): TurnRestrictionKind[] {
  const ts = (tags.traffic_sign ?? '').toUpperCase();
  const rest = (tags.restriction ?? '').toLowerCase();
  const kinds: TurnRestrictionKind[] = [];
  if (/\b(?:VN:)?P\.?123A\b|NO_LEFT_TURN/.test(ts) || /no_left_turn/.test(rest)) kinds.push('no_left');
  if (/\b(?:VN:)?P\.?123B\b|NO_RIGHT_TURN/.test(ts) || /no_right_turn/.test(rest)) kinds.push('no_right');
  if (/\b(?:VN:)?P\.?123(?![AB])\b/.test(ts)) kinds.push('no_turn_any');
  if (/\b(?:VN:)?P\.?124/.test(ts) || /no_u_turn/.test(rest)) kinds.push('no_uturn');
  if (/only_straight_on/.test(rest)) {
    kinds.push('no_left', 'no_right', 'no_uturn');
  }
  if (/\b(?:VN:)?P\.?102\b|\bVN:102\b|WRONG WAY/.test(ts) || ts === 'NO_ENTRY' || (profile === 'car' && /\b(?:VN:)?P\.?103\b/.test(ts))) {
    kinds.push('entry');
  }
  return kinds;
}

/** Ưu tiên xếp các tuyến đường không đi qua điểm cấm rẽ/cấm quay đầu (P.123/P.124) hoặc cấm đi vào (P.102) lên đầu. */
export async function rankRoutesByRestrictions(routes: Route[], userEdits: UserRoadEdit[] = [], signal?: AbortSignal, profile: 'car' | 'bike' | 'walk' = 'car'): Promise<Route[]> {
  if (routes.length <= 1) return routes;

  const noLeft: Coordinate[] = [];
  const noRight: Coordinate[] = [];
  const noUturn: Coordinate[] = [];
  const noTurnAny: Coordinate[] = [];
  const noEntries: Coordinate[] = [];
  const suppressedIds = new Set<string>();

  for (const edit of userEdits) {
    if (edit.kind === 'suppress') {
      suppressedIds.add(edit.targetId);
      continue;
    }
    if (edit.kind !== 'addition') continue;
    if (edit.featureKind === 'no-entry') noEntries.push({ lat: edit.lat, lng: edit.lng });
    else if (edit.featureKind === 'prohibition') noTurnAny.push({ lat: edit.lat, lng: edit.lng });
  }

  try {
    const manifest = await loadRoadManifest();
    if (!signal?.aborted) {
      const tileKeys = new Set<string>();
      const pad = 0.0004;
      for (const r of routes) {
        for (const p of r.coordinates) {
          for (const dLat of [-pad, pad]) {
            for (const dLng of [-pad, pad]) {
              const key = `${Math.floor((p.lat + dLat) * 10)}_${Math.floor((p.lng + dLng) * 10)}`;
              if (manifest.tiles[key]) tileKeys.add(key);
            }
          }
        }
      }

      if (tileKeys.size > 0 && tileKeys.size <= 16) {
        const chunks = await Promise.all([...tileKeys].map(k => loadTile(k, manifest.tiles[k]).catch(() => [])));
        if (!signal?.aborted) {
          for (const chunk of chunks) {
            for (const item of chunk) {
              const el = item as { type?: string; id?: number; lat?: number; lon?: number; tags?: Record<string, string> };
              if (el?.type !== 'node' || typeof el.lat !== 'number' || typeof el.lon !== 'number' || !el.tags) continue;
              if (el.id && suppressedIds.has(`node/${el.id}`)) continue;
              const coordPoint = { lat: el.lat, lng: el.lon };
              for (const kind of classifyRestrictionTags(el.tags, profile)) {
                if (kind === 'no_left') noLeft.push(coordPoint);
                else if (kind === 'no_right') noRight.push(coordPoint);
                else if (kind === 'no_uturn') noUturn.push(coordPoint);
                else if (kind === 'no_turn_any') noTurnAny.push(coordPoint);
                else if (kind === 'entry') noEntries.push(coordPoint);
              }
            }
          }
        }
      }
    }
  } catch {
    // Vẫn giữ lại userEdits nếu offline pack chưa tải được
  }

  if (!noLeft.length && !noRight.length && !noUturn.length && !noTurnAny.length && !noEntries.length) return routes;

  const scored = routes.map((r, idx) => {
    let penalties = 0;
    for (const step of r.steps) {
      const m = step.maneuver;
      if (m === 'uturn') {
        if (noUturn.some(p => distance(step.at, p) <= 28) || noTurnAny.some(p => distance(step.at, p) <= 28)) penalties += 10;
      } else if (m === 'left' || m === 'slight-left') {
        if (noLeft.some(p => distance(step.at, p) <= 28) || noTurnAny.some(p => distance(step.at, p) <= 28)) penalties += 10;
      } else if (m === 'right' || m === 'slight-right') {
        if (noRight.some(p => distance(step.at, p) <= 28) || noTurnAny.some(p => distance(step.at, p) <= 28)) penalties += 10;
      }
    }
    if (noEntries.length) {
      const lengths = cumulative(r.coordinates);
      for (const ne of noEntries) {
        if (projectOnRoute(ne, r.coordinates, lengths).distance <= 12) penalties += 10;
      }
    }
    return { route: r, penalties, idx };
  });

  scored.sort((a, b) => a.penalties - b.penalties || a.idx - b.idx);
  return scored.map(s => s.route);
}
