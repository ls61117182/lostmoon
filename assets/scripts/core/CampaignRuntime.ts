import type { CampaignDefinition } from './CampaignDB';
import { axialAdd, axialToOffset, neighbor, offsetToAxial } from './HexGrid';
import type { Axial, Direction, MissionData, Offset, TileDef, UnitPlacement } from './types';

export interface CampaignSegmentRuntime {
  index: number;
  id: string;
  missionPath: string;
  sourcePacificMissionId: string;
  colOffset: number;
  rowOffset: number;
  axialQOffset: number;
  axialROffset: number;
  maxColOffset: number;
  maxRowOffset: number;
  cols: number;
  rows: number;
  tileKeys: string[];
  missionId: string;
}

interface RawSegmentOffset {
  q: number;
  r: number;
}

const DEFAULT_CAMPAIGN_EVAC_AT: Offset = { col: 7, row: 2 };
const DEFAULT_CAMPAIGN_EVAC_EXIT_DIR: Direction = 0;

export interface StitchedCampaignData {
  normandy?: import('./NormandyCampaign').NormandyState;
  junction?: import('./CampaignRoutes').JunctionState;
  campaign: CampaignDefinition;
  data: MissionData;
  segmentMissionData: MissionData[];
  segments: CampaignSegmentRuntime[];
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function offsetKey(pos: Offset): string {
  return `${pos.col},${pos.row}`;
}

function localRowParity(data: MissionData): 0 | 1 {
  return data.rowParityOffset === 1 ? 1 : 0;
}

function translateOffset(pos: Offset | undefined, data: MissionData, segment: CampaignSegmentRuntime): Offset | undefined {
  if (!pos) return undefined;
  return axialToOffset(
    axialAdd(offsetToAxial(pos, localRowParity(data)), { q: segment.axialQOffset, r: segment.axialROffset }),
    0,
  );
}

function translatePlacement(p: UnitPlacement, data: MissionData, segment: CampaignSegmentRuntime): UnitPlacement {
  const out: UnitPlacement = { ...p };
  if (p.at) out.at = translateOffset(p.at, data, segment);
  if (p.crew) out.crew = { ...p.crew };
  if (p.crewLevels) out.crewLevels = { ...p.crewLevels };
  if (p.crewSkills) out.crewSkills = Object.fromEntries(
    Object.entries(p.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
  );
  if (p.startEids) out.startEids = p.startEids.slice();
  if (p.startRids) out.startRids = p.startRids.slice();
  return out;
}

function translateObjective(data: MissionData, segment: CampaignSegmentRuntime): MissionData['objective'] {
  const obj = data.objective;
  const out = cloneJson(obj);
  if (out.evacAt) out.evacAt = translateOffset(out.evacAt, data, segment);
  if (out.type === 'area' && out.area) {
    for (const goal of [out.area.main, out.area.second, ...out.area.optional]) if (goal?.at) goal.at = translateOffset(goal.at, data, segment);
  }
  return out;
}

function stripStartMarkers(tile: TileDef): TileDef {
  const out: TileDef = { ...tile };
  delete out.eid;
  delete out.ef;
  delete out.rid;
  delete out.rf;
  return out;
}

interface CampaignTileCandidate {
  tile: TileDef;
  segmentIndex: number;
  segmentId: string;
  pos: Offset;
}

function isDisplayOnlyTile(tile: TileDef): boolean {
  return tile.disp === 1 || tile.disp === true;
}

function resolveCampaignTileOverlap(
  campaignId: string,
  existing: CampaignTileCandidate | undefined,
  incoming: CampaignTileCandidate,
): CampaignTileCandidate {
  if (!existing) return incoming;

  const existingDisplayOnly = isDisplayOnlyTile(existing.tile);
  const incomingDisplayOnly = isDisplayOnlyTile(incoming.tile);
  if (!existingDisplayOnly && !incomingDisplayOnly) {
    throw new Error(
      `Campaign ${campaignId} has overlapping effective tiles at ${incoming.pos.col},${incoming.pos.row} `
      + `between ${existing.segmentId} and ${incoming.segmentId}; campaign configuration is invalid`,
    );
  }
  if (existingDisplayOnly && !incomingDisplayOnly) return incoming;
  return existing;
}

function resolveCampaignTiles(
  campaignId: string,
  missions: MissionData[],
  segments: CampaignSegmentRuntime[],
  tileForSegment: (tile: TileDef, segmentIndex: number) => TileDef,
): Map<string, CampaignTileCandidate> {
  const resolved = new Map<string, CampaignTileCandidate>();
  for (let i = 0; i < missions.length; i++) {
    const mission = missions[i]!;
    const segment = segments[i]!;
    for (let row = 0; row < mission.rows; row++) {
      for (let col = 0; col < mission.cols; col++) {
        const tile = mission.tiles[row]?.[col] ?? null;
        if (!tile) continue;
        const target = translateOffset({ col, row }, mission, segment)!;
        const key = offsetKey(target);
        const incoming: CampaignTileCandidate = {
          tile: tileForSegment(tile, i),
          segmentIndex: i,
          segmentId: segment.id || segment.missionId,
          pos: target,
        };
        resolved.set(key, resolveCampaignTileOverlap(campaignId, resolved.get(key), incoming));
      }
    }
  }
  return resolved;
}

function resolveSegmentTileKeys(
  campaignId: string,
  missions: MissionData[],
  segments: CampaignSegmentRuntime[],
): string[][] {
  const resolved = resolveCampaignTiles(campaignId, missions, segments, (tile) => tile);
  const keys = segments.map((): string[] => []);
  for (const [key, candidate] of resolved.entries()) {
    keys[candidate.segmentIndex]!.push(key);
  }
  return keys;
}

function translateTruckPath(data: MissionData, segment: CampaignSegmentRuntime): MissionData['truckPath'] {
  return data.truckPath?.map(p => ({ ...p, ...translateOffset(p, data, segment)! }));
}

function campaignExitTarget(data: MissionData, segmentOffset: RawSegmentOffset): Axial {
  const hasSpecifiedExit = !!data.objective.evacAt && data.objective.evacExitDir != null;
  const evacAt = hasSpecifiedExit ? data.objective.evacAt! : DEFAULT_CAMPAIGN_EVAC_AT;
  const evacExitDir = hasSpecifiedExit
    ? data.objective.evacExitDir!
    : DEFAULT_CAMPAIGN_EVAC_EXIT_DIR;
  const globalEvacAt = axialAdd(offsetToAxial(evacAt, localRowParity(data)), segmentOffset);
  return neighbor(globalEvacAt, evacExitDir as Direction);
}

function segmentEntryAnchor(data: MissionData): Axial {
  const playerTank = data.playerTank ?? data.sherman!;
  return offsetToAxial(playerTank.at ? playerTank.at : { col: 0, row: 0 }, localRowParity(data));
}

function calculateSegmentOffsets(missions: MissionData[], origin?: Axial): CampaignSegmentRuntime[] {
  const rawOffsets: RawSegmentOffset[] = [{ q: 0, r: 0 }];

  for (let i = 1; i < missions.length; i++) {
    const prev = missions[i - 1]!;
    const current = missions[i]!;
    const prevOffset = rawOffsets[i - 1]!;
    const exitTarget = campaignExitTarget(prev, prevOffset);
    const entry = segmentEntryAnchor(current);
    rawOffsets.push({
      q: exitTarget.q - entry.q,
      r: exitTarget.r - entry.r,
    });
  }

  const translatedTileAxials: Axial[] = [];
  for (let i = 0; i < missions.length; i++) {
    const mission = missions[i]!;
    const offset = rawOffsets[i]!;
    for (let row = 0; row < mission.rows; row++) {
      for (let col = 0; col < mission.cols; col++) {
        if (!mission.tiles[row]?.[col]) continue;
        translatedTileAxials.push(axialAdd(offsetToAxial({ col, row }, localRowParity(mission)), offset));
      }
    }
  }

  const minQ = Math.min(...translatedTileAxials.map((pos) => pos.q));
  const minR = Math.min(...translatedTileAxials.map((pos) => pos.r));
  const normalize = origin ?? { q: -minQ, r: -minR };

  return rawOffsets.map((offset, index) => {
    const mission = missions[index]!;
    const axialOffset = axialAdd(offset, normalize);
    const translatedOffsets: Offset[] = [];
    for (let row = 0; row < mission.rows; row++) {
      for (let col = 0; col < mission.cols; col++) {
        if (!mission.tiles[row]?.[col]) continue;
        translatedOffsets.push(axialToOffset(
          axialAdd(offsetToAxial({ col, row }, localRowParity(mission)), axialOffset),
          0,
        ));
      }
    }
    const minCol = Math.min(...translatedOffsets.map((pos) => pos.col));
    const minRow = Math.min(...translatedOffsets.map((pos) => pos.row));
    const maxCol = Math.max(...translatedOffsets.map((pos) => pos.col));
    const maxRow = Math.max(...translatedOffsets.map((pos) => pos.row));
    const tileKeys = translatedOffsets.map(offsetKey);
    return {
      index,
      id: '',
      missionPath: '',
      sourcePacificMissionId: '',
      colOffset: minCol,
      rowOffset: minRow,
      axialQOffset: axialOffset.q,
      axialROffset: axialOffset.r,
      maxColOffset: maxCol,
      maxRowOffset: maxRow,
      cols: mission.cols,
      rows: mission.rows,
      tileKeys,
      missionId: mission.id,
    };
  });
}

export function translateMissionData(data: MissionData, segmentIndex: number, segment: CampaignSegmentRuntime): MissionData {
  void segmentIndex;
  const translatedPlayerTank = translatePlacement(data.playerTank ?? data.sherman!, data, segment);
  return {
    ...cloneJson(data),
    rowParityOffset: 0,
    playerTank: translatedPlayerTank,
    sherman: translatedPlayerTank,
    allies: (data.allies ?? []).map(p => translatePlacement(p, data, segment)),
    enemies: data.enemies.map(p => translatePlacement(p, data, segment)),
    objective: translateObjective(data, segment),
    truckPath: translateTruckPath(data, segment),
  };
}

function buildTilesForActiveSegment(
  campaignId: string,
  missions: MissionData[],
  segments: CampaignSegmentRuntime[],
  activeIndex: number,
  totalCols: number,
  totalRows: number,
): Array<Array<TileDef | null>> {
  const rows: Array<Array<TileDef | null>> = Array.from(
    { length: totalRows },
    () => Array.from({ length: totalCols }, () => null),
  );

  const resolved = resolveCampaignTiles(campaignId, missions, segments, (tile, segmentIndex) =>
    segmentIndex === activeIndex ? { ...tile } : stripStartMarkers(tile),
  );
  for (const candidate of resolved.values()) {
    rows[candidate.pos.row]![candidate.pos.col] = candidate.tile;
  }

  return rows;
}

function buildActiveMissionData(
  campaign: CampaignDefinition,
  missions: MissionData[],
  segments: CampaignSegmentRuntime[],
  activeIndex: number,
  totalCols: number,
  totalRows: number,
): MissionData {
  const source = missions[activeIndex]!;
  const segment = segments[activeIndex]!;
  const translated = translateMissionData(source, activeIndex, segment);
  return {
    ...translated,
    id: activeIndex === 0 ? campaign.missionId : translated.id,
    name: translated.name,
    description: translated.description,
    cols: totalCols,
    rows: totalRows,
    tiles: buildTilesForActiveSegment(campaign.id, missions, segments, activeIndex, totalCols, totalRows),
  };
}

export function stitchCampaignMissions(campaign: CampaignDefinition, missions: MissionData[], origin?: Axial): StitchedCampaignData {
  if (missions.length !== campaign.segments.length) {
    throw new Error(`Campaign ${campaign.id} expected ${campaign.segments.length} segments, got ${missions.length}`);
  }

  const segments = calculateSegmentOffsets(missions, origin);

  for (let i = 0; i < missions.length; i++) {
    const mission = missions[i]!;
    const definition = campaign.segments[i]!;
    segments[i] = {
      ...segments[i]!,
      id: definition.id,
      missionPath: definition.missionPath,
      sourcePacificMissionId: definition.sourcePacificMissionId,
      missionId: mission.id,
    };
  }

  const resolvedTileKeys = resolveSegmentTileKeys(campaign.id, missions, segments);
  for (let i = 0; i < segments.length; i++) {
    segments[i] = {
      ...segments[i]!,
      tileKeys: resolvedTileKeys[i]!,
    };
  }

  const totalCols = Math.max(...segments.map(segment => segment.maxColOffset + 1));
  const totalRows = Math.max(...segments.map(segment => segment.maxRowOffset + 1));

  const segmentMissionData = missions.map((_, index) =>
    buildActiveMissionData(campaign, missions, segments, index, totalCols, totalRows),
  );

  return {
    campaign,
    data: segmentMissionData[0]!,
    segmentMissionData,
    segments,
  };
}

export function campaignSegmentForOffset(stitched: StitchedCampaignData, pos: Offset): number | null {
  const key = offsetKey(pos);
  for (const segment of stitched.segments) {
    if (segment.tileKeys.includes(key)) return segment.index;
  }
  return null;
}

export function carryPlayerTankToNextSegment(current: UnitPlacement, nextTemplate: UnitPlacement): UnitPlacement {
  return {
    kind: current.kind,
    faction: current.faction ?? nextTemplate.faction,
    at: nextTemplate.at ? { ...nextTemplate.at } : undefined,
    facing: current.facing ?? nextTemplate.facing,
    turretFacing: current.turretFacing ?? nextTemplate.turretFacing,
    crew: current.crew ? { ...current.crew } : nextTemplate.crew ? { ...nextTemplate.crew } : undefined,
    crewLevels: current.crewLevels
      ? { ...current.crewLevels }
      : nextTemplate.crewLevels
        ? { ...nextTemplate.crewLevels }
        : undefined,
    crewSkills: current.crewSkills
      ? Object.fromEntries(Object.entries(current.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]))
      : nextTemplate.crewSkills
        ? Object.fromEntries(Object.entries(nextTemplate.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]))
        : undefined,
    loaded: current.loaded === true,
    loadedShell: current.loadedShell ?? (current.loaded ? 'ap' : null),
    reloadProgress: current.reloadProgress,
    smokeAmmoRemaining: current.smokeAmmoRemaining,
    hatchOpen: current.hatchOpen === true,
  };
}

/** @deprecated Compatibility export for older tests and integrations. */
export const carryShermanToNextSegment = carryPlayerTankToNextSegment;
