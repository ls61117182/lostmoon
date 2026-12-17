import type { CampaignDefinition } from './CampaignDB';
import { campaignSegmentForOffset, stitchCampaignMissions, type StitchedCampaignData } from './CampaignRuntime';
import { newAreaGoal } from './AreaObjectives';
import { loadMission } from './MissionLoader';
import { axialToOffset, neighbor, neighbors, offsetToAxial, hexDistance } from './HexGrid';
import type { Axial, MissionData, Offset } from './types';

type RouteId = 'north' | 'east';
export interface CampaignRoute {
  id: RouteId;
  slot: number;
  center: Axial;
  marker: Axial;
}
export interface JunctionState {
  routes: CampaignRoute[];
  selected?: RouteId;
  stars?: number;
  seed: number;
}

export function routeBrief(id: RouteId, en: boolean) {
  if (id === 'north') return en
    ? ['A  North · Rescue · Autumn rain', 'Protect the ally through turn 3, then exit east. Ally survives to exit: +2★']
    : ['A  北侧 · 救援线 · 秋季雨天', '保护友军至第 3 回合末，再向东撤离。撤离时友军存活 +2★'];
  return en
    ? ['B  East · Transit · Clear summer', 'Exit east. Leave by the end of turn 6 for +1★. No time limit for victory.']
    : ['B  东侧 · 常规线 · 夏季晴天', '向东撤离，主目标不限时。第 6 回合结束前撤离 +1★'];
}

const east = { col: 5, row: 2 };
const west = { col: 0, row: 2 };
const north = { col: 3, row: 0 };
export function junctionMissions(id: RouteId): MissionData[] {
  function map(name: string, at: Offset, rows: string[]): MissionData {
    return {
      id: 'junction_' + name, name, description: '', cols: 6, rows: 5, theater: 'europe',
      season: 'summer', weather: 'clear', roundEvents: [],
      tiles: rows.map(row => Array.from(row, ch => ({ t: ch as 'f' | 'F' | 'm' }))),
      sherman: { kind: 'sherman', faction: 'usa', at: { ...at }, facing: 0 },
      enemies: [{ kind: 'german_infantry', at: { col: 4, row: 1 }, facing: 3 }],
      objective: { type: 'destroy_kind_evac', evacAt: { ...east }, evacExitDir: 0 },
    };
  }
  const start = map('crossroads', { col: 2, row: 3 }, ['FffffF','ffFfff','mfffff','fffffm','FFffFf']);
  const rescue = id === 'north';
  if (rescue) start.objective = { type: 'destroy_kind_evac', evacAt: { ...north }, evacExitDir: 5 };
  const next = rescue
    ? map(id, { col: 3, row: 4 }, ['Ffmfff','fffffF','Ffffff','mFfffm','ffFffF'])
    : map(id, west, ['ffFFff','fmffff','ffffff','FffFfm','ffmfff']);
  const exit = { ...newAreaGoal(east), kind: 'evac' as const, exitDir: 0 as const };
  const protect = { ...newAreaGoal({ col: 2, row: 2 }), kind: 'protect' as const, unitIndex: 0 };
  if (rescue) {
    next.season = 'autumn';
    next.weather = 'rain';
    next.sherman!.facing = 5;
    next.allies = [{ kind: 'american_infantry', faction: 'usa', at: { ...protect.at }, facing: 0 }];
  }
  next.objective = { ...next.objective, type: 'area', area: rescue
    ? { main: { ...protect, deadline: 3 }, mode: 'then', second: exit,
        optional: [{ ...protect, stars: 2 }], settlement: 'immediate' }
    : { main: exit, optional: [{ ...newAreaGoal(east), kind: 'finish_by', deadline: 6, stars: 1 }], settlement: 'immediate' } };
  const end = map('rendezvous', west, ['Ffffff','ffmfff','fffffF','Ffffmf','ffFffF']);
  end.objective = { type: 'area', area: { main: newAreaGoal({ col: 4, row: 2 }), optional: [], settlement: 'immediate' } };
  return [start, next, end];
}

function path(campaign: CampaignDefinition, id: RouteId) {
  // Reserve five rows above the fork so both paths share the very same opening coordinates.
  const runtime = stitchCampaignMissions(campaign, junctionMissions(id), { q: 2, r: 5 });
  return hideFutureSegments(runtime);
}

export function hideFutureSegments(runtime: StitchedCampaignData) {
  runtime.segmentMissionData.forEach((data, index) => {
    // Keep earlier regions for the pan, but leave the active exit open until the transition.
    data.tiles.forEach((row, r) => row.forEach((tile, col) => {
      if (tile && (campaignSegmentForOffset(runtime, { col, row: r }) ?? -1) > index) row[col] = null;
    }));
  });
  return runtime;
}

export function validRoute(runtime: StitchedCampaignData, id: RouteId): CampaignRoute | undefined {
  const first = runtime.data, obj = first.objective;
  if (first.multiRegion || !obj.evacAt || obj.evacExitDir == null) return;
  const center = offsetToAxial(obj.evacAt);
  const marker = neighbor(center, obj.evacExitDir);
  const next = runtime.segmentMissionData[1];
  const entry = (next.playerTank ?? next.sherman)?.at;
  if (!entry || hexDistance(marker, offsetToAxial(entry)) || campaignSegmentForOffset(runtime, entry) !== 1) return;
  const { map, sherman } = loadMission(first);
  if (map.has(marker) || !loadMission(next).map.canUnitEnter(marker, sherman.faction)) return;
  const queue = [sherman.pos], visited = new Set<string>();
  for (const pos of queue) {
    const key = pos.q + ',' + pos.r;
    if (visited.has(key) || campaignSegmentForOffset(runtime, axialToOffset(pos)) !== 0 || map.get(pos)?.displayOnly) continue;
    if (!hexDistance(pos, center)) return { id, slot: id === 'north' ? 0 : 1, center, marker };
    visited.add(key);
    for (const to of neighbors(pos)) if (map.has(to) && map.canUnitCrossEdge(pos, to, sherman)) queue.push(to);
  }
}

export function buildJunctionCampaign(campaign: CampaignDefinition): StitchedCampaignData {
  const eastPath = path(campaign, 'east');
  const routes = [validRoute(path(campaign, 'north'), 'north'), validRoute(eastPath, 'east')]
    .filter((route): route is CampaignRoute => !!route);
  if (!routes.length) throw Error('No reachable campaign exit');
  eastPath.data.objective = { type: 'destroy_kind_evac' };
  eastPath.junction = { routes, seed: Date.now() >>> 0 };
  return eastPath;
}

export function chooseRoute(runtime: StitchedCampaignData, route: CampaignRoute): StitchedCampaignData | undefined {
  const junction = runtime.junction;
  if (!junction || junction.selected || !junction.routes.includes(route)) return;
  const chosen = path(runtime.campaign, route.id);
  const valid = validRoute(chosen, route.id);
  if (!valid || hexDistance(valid.center, route.center) || hexDistance(valid.marker, route.marker)) return;
  return { ...chosen, junction: { ...junction, selected: route.id } };
}
