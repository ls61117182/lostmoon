import { fitTwoHexDeployment } from './TwoHexDeployment';
import { validateAreaPlan } from './AreaObjectives';
/**
 * 任务加载器：把 JSON 任务数据 → 内存中的 HexMap + 单位列表。
 *
 * 用法：
 *   const data = JSON.parse(jsonText) as MissionData;
 *   const { map, sherman, enemies } = loadMission(data, rng);
 */

import { breakwaterFlagsFromMapJson, directionTo, HexMap, offsetToAxial, axialToOffset, hedgeFlagsFromMapJson, hexDistance, roadFlagsFromMapJson } from './HexGrid';
import { validateElevation } from './Elevation';
import { validateRoundEvents } from './RoundEvents';
import { parseFortification } from './Fortification';
import { parseRailway } from './Railway';
import {
  createTankCrew,
  Axial,
  BattleSideId,
  DEFAULT_VISION_RANGE,
  Direction,
  Faction,
  infantryKindForFaction,
  isAntiTankGunKind,
  isFootKind,
  isTankKind,
  isMainGunLoaded,
  initialMainGunLoadingState,
  neutralizeUncrewedTank,
  MissionData,
  Offset,
  TerrainType,
  Tile,
  TileDef,
  tileHasBridge,
  Unit,
  UnitKind,
  UnitPlacement,
  UnitController,
  ShermanCrew,
} from './types';
import { getUnitStats } from './UnitDB';
import { RNG } from './Dice';
import { normalizePlayerCrewLevels, normalizeUnitLevel } from './UnitLevel';
import { createUrbanVariantAllocator } from './UrbanTerrain';
import { normalizeGermanTankCamouflage } from './TankCamouflage';
import { initializeMultiRegion } from './MultiRegion';
import { initializeArmoredTrains } from './ArmoredTrain';

/** TileDef 简写（不含已废弃的整格 b）→ TerrainType */
const TERRAIN_MAP = {
  r: 'road',
  f: 'field',
  m: 'mud',
  F: 'forest',
  w: 'water',
  c: 'clear',
  T: 'trees',
  B: 'beach',
  eb: 'europe_beach',
  esw: 'beach', // European nearshore alias; same rules and visuals as Pacific B.
  H: 'rocky',
  dw: 'deep_water',
  a: 'airstrip',
  u: 'urban_ground',
  ur: 'urban_road',
  ui: 'urban_indestructible',
  ud: 'urban_destructible',
} as const;

let currentMissionTheater: MissionData['theater'] = 'europe';

type StartOccupant = UnitKind | 'blocker';

function cellKey(pos: Axial): string {
  return `${pos.q},${pos.r}`;
}

function isJapaneseTankOrGunKind(kind: UnitKind): boolean {
  return kind === 'type95'
    || kind === 'type97'
    || kind === 'type4'
    || kind === 'at_gun'
    || kind === 'heavy_artillery';
}

function canShareStartCell(existing: StartOccupant, incoming: UnitKind, theater: MissionData['theater']): boolean {
  if (theater !== 'pacific') return false;
  if (existing === 'blocker') return false;
  return (existing === 'japanese_infantry' && isJapaneseTankOrGunKind(incoming))
    || (incoming === 'japanese_infantry' && isJapaneseTankOrGunKind(existing));
}

function startCellBlocked(
  occupied: Map<string, StartOccupant[]>,
  pos: Axial,
  incoming: UnitKind,
  theater: MissionData['theater'],
): boolean {
  const occupants = occupied.get(cellKey(pos)) ?? [];
  return occupants.some(existing => !canShareStartCell(existing, incoming, theater));
}

function addStartOccupant(occupied: Map<string, StartOccupant[]>, pos: Axial, occupant: StartOccupant): void {
  const key = cellKey(pos);
  const occupants = occupied.get(key);
  if (occupants) occupants.push(occupant);
  else occupied.set(key, [occupant]);
}

export interface LoadedMission {
  trains?: import('./ArmoredTrain').TrainRuntime[];
  trainAction?: import('./ArmoredTrain').TrainActionState;
  trainEscapeDefeat?: boolean;
  battleStatistics?: import('./BattleStatistics').BattleStatistics;
  multiRegionState?: import('./types').MultiRegionState;
  map: HexMap;
  /** The one locally controlled protagonist vehicle. */
  playerTank: Unit;
  /** Authored/rolled map marker, captured before adapting the vehicle footprint. */
  playerSpawnMarker?: { pos: Axial; facing: Direction | null };
  /** @deprecated Runtime compatibility alias for playerTank. */
  sherman: Unit;
  allies: Unit[];
  enemies: Unit[];
  smokeHexes: Set<string>;
  smokeHexOwners: Map<string, 'friendly' | 'enemy'>;
  data: MissionData;
  /** destroy_kind_evac：玩家坦克已成功执行离场移动（驶出地图） */
  playerTankEvacuated?: boolean;
  /** @deprecated Runtime compatibility alias for playerTankEvacuated. */
  shermanEvacuated?: boolean;
  /** 任务 5：德军卡车因回合结束事件驶出地图底/终点 → 玩家判负 */
  truckEscapeDefeat?: boolean;
  /** Pacific: accumulated US casualties for this mission. */
  usCasualties?: number;
  areaProgress?: import('./AreaObjectives').AreaProgress;
}

/** 从地图收集 eid 1..6 → 轴向坐标 + 朝向（掷骰放坦克 / 谢尔曼共用）。 */
function buildCellsByEidFromMap(missionId: string, map: HexMap): Map<number, { pos: Axial; facing: Direction }> {
  const cellsByEid = new Map<number, { pos: Axial; facing: Direction }>();
  for (const tile of map.all()) {
    if (tile.displayOnly) continue;
    const eid = tile.enemyStartId;
    if (eid != null) {
      if (!Number.isInteger(eid) || eid < 1 || eid > 6) {
        throw new Error(`任务 ${missionId}：非法 enemyStartId / eid=${eid}（须为 1..6）`);
      }
      if (cellsByEid.has(eid)) {
        throw new Error(`任务 ${missionId}：重复的敌方出生编号 eid=${eid}（全图须唯一）`);
      }
      const facing = (tile.enemyStartFacing ?? 0) as Direction;
      cellsByEid.set(eid, { pos: tile.pos, facing });
    }
  }
  return cellsByEid;
}

function validateUnitNotOnDisplayOnly(missionId: string, map: HexMap, unit: Unit): void {
  if (!map.get(unit.pos)?.displayOnly) return;
  throw new Error(`任务 ${missionId}：单位 ${unit.id} 初始位置位于纯显示格 displayOnly`);
}

/** 掷 1d6 后链式尝试 eid 1..maxEid（模 maxEid），首个未被 `taken` 占用的 eid 格胜出。 */
function pickEidDiceSlot(
  missionId: string,
  cellsByEid: Map<number, { pos: Axial; facing: Direction }>,
  occupied: Map<string, StartOccupant[]>,
  rng: RNG,
  ctxLabel: string,
  incomingKind: UnitKind,
  theater: MissionData['theater'],
  maxEid: number = 6,
): { pos: Axial; facing: Direction } {
  const cap = Math.min(6, Math.max(1, Math.floor(maxEid)));
  const d = rng.d6();
  for (let step = 0; step < cap; step++) {
    const slot = ((d - 1 + step) % cap) + 1;
    const cell = cellsByEid.get(slot);
    if (!cell) continue;
    if (startCellBlocked(occupied, cell.pos, incomingKind, theater)) continue;
    return cell;
  }
  throw new Error(
    `任务 ${missionId}：${ctxLabel} 掷骰链式占位失败（1d6=${d}，eid 1..${cap} 均无空位或缺格）`,
  );
}

function normalizeStartEids(missionId: string, raw: UnitPlacement['startEids'], ctxLabel: string): number[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`任务 ${missionId}：${ctxLabel} startEids 须为非空数组`);
  }
  const seen = new Set<number>();
  for (const eid of raw) {
    if (!Number.isInteger(eid) || eid < 1 || eid > 6) {
      throw new Error(`任务 ${missionId}：${ctxLabel} startEids=${JSON.stringify(raw)} 非法，eid 须为 1..6 整数`);
    }
    if (seen.has(eid)) {
      throw new Error(`任务 ${missionId}：${ctxLabel} startEids=${JSON.stringify(raw)} 含重复 eid=${eid}`);
    }
    seen.add(eid);
  }
  // Cocos release builds assume array spread operands are arrays, not Sets.
  return Array.from(seen).sort((a, b) => a - b);
}

function normalizeStartRids(missionId: string, raw: UnitPlacement['startRids'], ctxLabel: string): number[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error(`任务 ${missionId}：${ctxLabel} startRids 须为非空数组`);
  }
  const seen = new Set<number>();
  for (const rid of raw) {
    if (!Number.isInteger(rid) || rid < 1 || rid > 6) {
      throw new Error(`任务 ${missionId}：${ctxLabel} startRids=${JSON.stringify(raw)} 非法，rid 须为 1..6 整数`);
    }
    if (seen.has(rid)) {
      throw new Error(`任务 ${missionId}：${ctxLabel} startRids=${JSON.stringify(raw)} 含重复 rid=${rid}`);
    }
    seen.add(rid);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

function pickRestrictedNumberedSlot(
  missionId: string,
  cellsByNumber: Map<number, { pos: Axial; facing: Direction }>,
  occupied: Map<string, StartOccupant[]>,
  rng: RNG,
  ctxLabel: string,
  allowedNumbers: number[],
  markerLabel: 'eid' | 'rid',
  incomingKind: UnitKind,
  theater: MissionData['theater'],
): { pos: Axial; facing: Direction } {
  const available: Array<{ n: number; cell: { pos: Axial; facing: Direction } }> = [];
  for (const n of allowedNumbers) {
    const cell = cellsByNumber.get(n);
    if (!cell) continue;
    if (startCellBlocked(occupied, cell.pos, incomingKind, theater)) continue;
    available.push({ n, cell });
  }
  if (available.length === 0) {
    throw new Error(
      `任务 ${missionId}：${ctxLabel} 限定 ${markerLabel}=${allowedNumbers.join('/')} 的随机出生失败（均无空位或缺格）`,
    );
  }
  return rng.pick(available).cell;
}

export interface MissionLoadOptions {
  hardcore?: boolean;
  /** Shared PvP resources keep their authored weather instead of a local random draw. */
  randomizeWeather?: boolean;
  /** Campaign continuation preserves the player's chamber; other entrants are fresh. */
  preservePlayerReload?: boolean;
}

export function loadMission(data: MissionData, rng?: RNG, options: MissionLoadOptions = {}): LoadedMission {
  if (options.randomizeWeather !== false && data.weatherPool?.length) {
    // Copy the resource so another new game draws again instead of reusing its weather.
    data = { ...data, weather: (rng ?? new RNG()).pick(data.weatherPool) };
  }
  normalizeGermanTankCamouflage(data.germanTankCamouflage);
  const roundEventErrors = validateRoundEvents(data.roundEvents);
  if (roundEventErrors.length) throw new Error(`任务 ${data.id}：${roundEventErrors.join('; ')}`);
  if (data.objective?.type === 'area') validateAreaPlan(data);
  const playerPlacement = data.playerTank ?? data.sherman;
  if (!playerPlacement) {
    throw new Error(`任务 ${data.id}：playerTank（或旧字段 sherman）必填`);
  }
  if (!isTankKind(playerPlacement.kind)) {
    throw new Error(`任务 ${data.id}：玩家单位 ${playerPlacement.kind} 不是坦克`);
  }
  // Keep both authoring keys available while the rest of the project migrates.
  // They intentionally reference the same placement object.
  data.playerTank = playerPlacement;
  data.sherman = playerPlacement;
  currentMissionTheater = data.theater ?? 'europe';
  const rowParityOffset = data.rowParityOffset === 1 ? 1 : 0;
  // 1. 构建 HexMap
  const map = new HexMap(data.cols, data.rows);
  const urbanVariants = createUrbanVariantAllocator(data.id);
  for (let row = 0; row < data.rows; row++) {
    for (let col = 0; col < data.cols; col++) {
      const def: TileDef | null | undefined = data.tiles[row]?.[col];
      if (!def) continue;
      const { terrain, hasBuilding } = parseTileDefBase(def);
      validateElevation(def);
      if (def.wire !== undefined && !/^[012]{6}$/.test(def.wire)) throw new Error('wire must contain six 0/1/2 edge states');
      if (def.sw !== undefined && !/^[01]{6}$/.test(def.sw)) throw new Error('sw must contain six 0/1 edge flags');
      if ((def.sh !== undefined || def.cr !== undefined) && (def.t !== 'eb' || (def.sh !== undefined && def.sh !== 1) || (def.cr !== undefined && def.cr !== 1))) {
        throw new Error('Steel hedgehogs and craters require European beach (eb), with sh/cr = 1');
      }
      const eid = def.eid;
      // ef 与 h[i] 使用同一套方向索引 0..5，见 `HexGrid.hedgeFlagsFromMapJson` 与 `HEX_DIRECTIONS`
      const efRaw = def.ef;
      const facing: Direction | undefined = efRaw !== undefined && efRaw !== null
        ? ((((Number(efRaw) % 6) + 6) % 6) as Direction)
        : undefined;
      const rfRaw = def.rf;
      const reinforceFacing: Direction | undefined = rfRaw !== undefined && rfRaw !== null
        ? ((((Number(rfRaw) % 6) + 6) % 6) as Direction)
        : undefined;
      const bridgeEnds = parseBridgeEnds(data.id, { col, row }, terrain, def.br);
      const roads = parseRoadFlags(data.id, { col, row }, terrain, !!bridgeEnds, def.rd);
      const fortification = parseFortification(def.fort, terrain);
      const railway = parseRailway(def.rl, terrain);
      const tile: Tile = {
        pos: offsetToAxial({ col, row }, rowParityOffset),
        terrain,
        ...(def.disp === 1 || def.disp === true ? { displayOnly: true } : {}),
        ...(hasBuilding ? { hasBuilding: true } : {}),
        hedges: hedgeFlagsFromMapJson(def.h),
        breakwaters: breakwaterFlagsFromMapJson(def.bw),
        seawalls: breakwaterFlagsFromMapJson(def.sw),
        ...(def.height !== undefined ? { height: def.height } : {}),
        ...(def.cliff ? { cliffs: hedgeFlagsFromMapJson(def.cliff) } : {}),
        ...(def.wire ? { barbedWire: def.wire.split('').map(Number) as Tile['barbedWire'] } : {}),
        ...(def.sh === 1 ? { steelHedgehogs: true } : {}),
        ...(def.cr === 1 ? { crater: true } : {}),
        ...(roads ? { roads } : {}),
        ...(fortification ? { fortification } : {}),
        ...(railway ? { railway } : {}),
        reinforceId: def.rid,
        ...(reinforceFacing !== undefined ? { reinforceFacing } : {}),
        ...(eid !== undefined && eid !== null ? { enemyStartId: eid } : {}),
        ...(facing !== undefined ? { enemyStartFacing: facing } : {}),
        ...(bridgeEnds ? { bridgeEnds } : {}),
      };
      if (terrain === 'urban_ground') tile.urbanKind = 'ground';
      else if (terrain === 'urban_road') tile.urbanKind = 'road';
      else if (terrain === 'urban_indestructible') {
        tile.urbanKind = 'indestructible';
        tile.urbanVariant = urbanVariants.nextIndestructible();
      } else if (terrain === 'urban_destructible') {
        tile.urbanKind = 'destructible';
        tile.urbanVariant = urbanVariants.nextDestructible();
        tile.urbanStructure = 2;
      }
      map.set(tile);
    }
  }

  // 2. 谢尔曼（须先于无坐标敌军的掷骰占位；可与敌军共用 eid 黑格表）
  const useDice = !!data.enemyStartByDice;
  const needsShermanDice = !!(data.shermanStartByDice && !data.sherman.at);
  const needsEnemyDice = useDice && data.enemies.some((p) => !p.at);
  if (data.shermanStartByDice && data.sherman.at) {
    throw new Error(`任务 ${data.id}：shermanStartByDice 为 true 时不应填写 sherman.at`);
  }
  if (needsShermanDice && !data.enemyStartByDice) {
    throw new Error(`任务 ${data.id}：shermanStartByDice 须与 enemyStartByDice 同时为 true`);
  }
  if (!needsShermanDice && !data.sherman.at) {
    throw new Error(`任务 ${data.id}：sherman.at 必填（未启用 shermanStartByDice）`);
  }
  const needsDice = needsEnemyDice || needsShermanDice;
  let rngResolved = rng;
  if (!rngResolved && needsDice) {
    rngResolved = new RNG(0x5EEDFACE);
  }

  const occupiedBeforeSherman = new Map<string, StartOccupant[]>();
  for (let i = 0; i < (data.allies ?? []).length; i++) {
    const p = data.allies![i];
    if (!p.at) {
      throw new Error(`任务 ${data.id}：友军单位 ${i} 缺少 at`);
    }
    const ax = offsetToAxial(p.at, rowParityOffset);
    addStartOccupant(occupiedBeforeSherman, ax, 'blocker');
  }
  for (let i = 0; i < data.enemies.length; i++) {
    const p = data.enemies[i];
    if (p.at) {
      const ax = offsetToAxial(p.at, rowParityOffset);
      addStartOccupant(occupiedBeforeSherman, ax, p.kind);
    }
  }

  let shermanPlacement: UnitPlacement;
  if (needsShermanDice) {
    const cellsByEid = buildCellsByEidFromMap(data.id, map);
    const cell = pickEidDiceSlot(
      data.id,
      cellsByEid,
      occupiedBeforeSherman,
      rngResolved!,
      '玩家坦克',
      playerPlacement.kind,
      data.theater,
      6,
    );
    shermanPlacement = {
      ...data.sherman,
      at: axialToOffset(cell.pos, rowParityOffset),
      facing: cell.facing,
    };
  } else {
    shermanPlacement = data.sherman as UnitPlacement;
  }
  // Preserve the historical id for replay/save compatibility. Runtime logic
  // must use controller/playerTank identity rather than this string.
  const sherman = makeUnit('sherman_player', shermanPlacement, rowParityOffset, {
    sideId: 'player',
    controller: 'local_player',
  });
  const playerSpawnMarker = { pos: { ...sherman.pos }, facing: sherman.facing };
  const allies = (data.allies ?? []).map((p, i) => makeUnit(`ally_${i}`, p, rowParityOffset, {
    sideId: 'player',
    controller: 'ai',
  }));
  validateUnitNotOnDisplayOnly(data.id, map, sherman);
  for (const ally of allies) validateUnitNotOnDisplayOnly(data.id, map, ally);

  // 3. 德军：可选掷骰出生
  // enemyStartByDice 为 true 时：有 `at` 的单位用 JSON 固定格；无 `at` 的单位掷 1d6 链式占位——
  // 步兵用红格 rid（1..6），坦克等非步兵用黑格 eid（1..6）（见 GDD）
  const diceList =
    useDice && needsEnemyDice && rngResolved
      ? resolveEnemyDicePlacements(data, map, sherman.pos, allies.map(u => u.pos), rngResolved)
      : null;

  let di = 0;
  const enemies = data.enemies.map((p, i) => {
    if (useDice) {
      if (p.at) {
        return makeUnit(`enemy_${i}`, p, rowParityOffset, { sideId: 'enemy', controller: 'ai' });
      }
      if (!diceList || di >= diceList.length) {
        throw new Error(`任务 ${data.id}： enemyStartByDice 时缺少第 ${i} 个单位的掷骰格`);
      }
      const slot = diceList[di++]!;
      const merged: UnitPlacement = {
        // 随机出生只替换位置与朝向；等级、乘员、初始状态等其它配置必须完整保留。
        ...p,
        at: slot.at,
        facing: slot.facing,
      };
      return makeUnit(`enemy_${i}`, merged, rowParityOffset, { sideId: 'enemy', controller: 'ai' });
    }
    if (!p.at) {
      throw new Error(`任务 ${data.id}：敌方单位 ${i} 缺少 at（非 enemyStartByDice 模式）`);
    }
    return makeUnit(`enemy_${i}`, p, rowParityOffset, { sideId: 'enemy', controller: 'ai' });
  });
  for (const enemy of enemies) validateUnitNotOnDisplayOnly(data.id, map, enemy);
  const deploymentUnits = [sherman, ...allies, ...enemies];
  for (const unit of deploymentUnits) fitTwoHexDeployment(map, unit, deploymentUnits);
  attachScenarioATGunCrews(allies, data.theater);
  attachScenarioATGunCrews(enemies, data.theater);
  if (options.hardcore) {
    for (const unit of [sherman, ...allies, ...enemies]) {
      if (unit === sherman && options.preservePlayerReload) continue;
      Object.assign(unit, initialMainGunLoadingState(unit.stats));
    }
    // Fresh AP/HE preparation cannot consume a smoke round from an authored chamber.
    if (!options.preservePlayerReload && playerPlacement.smokeAmmoRemaining === undefined) sherman.smokeAmmoRemaining = 7;
  }
  if (diceList && di !== diceList.length) {
    throw new Error(
      `任务 ${data.id}：内部错误：无坐标掷骰数 ${diceList.length} 与无 at 的敌方数不一致`,
    );
  }

  if (data.truckPath && data.truckPath.length > 0) {
    validateTruckPath(data, map);
  }

  const mission: LoadedMission = {
    map,
    playerTank: sherman,
    playerSpawnMarker,
    sherman,
    allies,
    enemies,
    smokeHexes: new Set<string>(),
    smokeHexOwners: new Map<string, 'friendly' | 'enemy'>(),
    data,
    playerTankEvacuated: false,
    shermanEvacuated: false,
    truckEscapeDefeat: false,
    usCasualties: 0,
  };
  if (data.truckPath && data.truckPath.length >= 2) {
    const truckU = enemies.find(e => e.kind === 'truck' && !e.destroyed);
    if (truckU) {
      const a0 = offsetToAxial(data.truckPath[0]!, rowParityOffset);
      const a1 = offsetToAxial(data.truckPath[1]!, rowParityOffset);
      const face = directionTo(a0, a1) ?? (0 as Direction);
      truckU.facing = face;
    }
  }
  initializeMultiRegion(mission);
  initializeArmoredTrains(mission);
  return mission;
}

/**
 * Give every scenario-deployed AT gun a real infantry controller. The attached
 * unit remains folded into the composite gun until the gun is destroyed or
 * abandoned, at which point BattleScene releases this exact object with its
 * original faction, level, and skills intact.
 */
function attachScenarioATGunCrews(units: Unit[], theater: MissionData['theater']): void {
  const guns = units.filter(unit => isAntiTankGunKind(unit.kind));
  for (const gun of guns) {
    const crewKind = gun.atGunCrewKind ?? infantryKindForFaction(gun.faction);
    const crewStats = getUnitStats(crewKind, theater ?? 'europe');
    const crew: Unit = {
      id: `${gun.id}:scenario_crew`,
      kind: crewKind,
      faction: gun.faction,
      sideId: gun.sideId,
      controller: 'ai',
      pos: { ...gun.pos },
      facing: gun.facing,
      stats: crewStats,
      visionRange: crewStats.visionRange,
      unitLevel: normalizeUnitLevel(gun.atGunCrewLevel),
      crewSkills: gun.crewSkills ? Object.fromEntries(
        Object.entries(gun.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
      ) : undefined,
      attachedToATGunId: gun.id,
    };
    gun.atGunCrewAlive = true;
    gun.atGunCrewKind = crewKind;
    gun.atGunCrewTargetSize = crewStats.size;
    gun.atGunControllerUnitId = crew.id;
    units.push(crew);
  }
}

function validateTruckPath(data: MissionData, map: HexMap) {
  const p = data.truckPath!;
  for (let i = 0; i < p.length; i++) {
    const o = p[i]!;
    const t = map.get(offsetToAxial(o, data.rowParityOffset === 1 ? 1 : 0));
    if (!t) throw new Error(`任务 ${data.id}：truckPath[${i}] 不在地图内 ${JSON.stringify(o)}`);
    // 公路格 / 水域+桥梁格皆视为「卡车可走的路网」（GDD §3.2：桥梁等效公路）；其余抛错。
    const isRoad = t.terrain === 'road';
    const isBridge = tileHasBridge(t);
    if (!isRoad && !isBridge) {
      throw new Error(`任务 ${data.id}：truckPath[${i}] 非公路或桥梁格（须 t="r" / t="ur"，或 t="w" + br=[a,b]）`);
    }
    // exitDir 仅末格生效：中间格写了直接抛错（避免误以为可以中途换出口）
    if (o.exitDir !== undefined) {
      if (i !== p.length - 1) {
        throw new Error(
          `任务 ${data.id}：truckPath[${i}] 误填 exitDir，仅末格（i=${p.length - 1}）允许；当前值 ${o.exitDir}`,
        );
      }
      if (!Number.isInteger(o.exitDir) || o.exitDir < 0 || o.exitDir > 5) {
        throw new Error(
          `任务 ${data.id}：truckPath 末格 exitDir=${o.exitDir} 非法（须 0..5：0=E,1=SE,2=SW,3=W,4=NW,5=NE）`,
        );
      }
      // 末格若是桥梁，exitDir 必须是桥端两方向之一（GDD §3.2：车辆只能从桥端方向驶出桥梁格）
      if (isBridge && t.bridgeEnds && !t.bridgeEnds.includes(o.exitDir as Direction)) {
        throw new Error(
          `任务 ${data.id}：truckPath 末格 (${o.col},${o.row}) 是桥梁，exitDir=${o.exitDir} 不在桥端 [${t.bridgeEnds.join(',')}] 内`,
        );
      }
    }
  }
  for (let i = 0; i < p.length - 1; i++) {
    const parity = data.rowParityOffset === 1 ? 1 : 0;
    const a = offsetToAxial(p[i]!, parity);
    const b = offsetToAxial(p[i + 1]!, parity);
    if (hexDistance(a, b) !== 1) {
      throw new Error(
        `任务 ${data.id}：truckPath[${i}] 与 [${i + 1}] 不相邻：${JSON.stringify(p[i])} / ${JSON.stringify(p[i + 1])}`,
      );
    }
    // 桥梁边向校验：若 a / b 任一为桥梁格，跨边方向必须命中其桥端方向
    const tA = map.get(a);
    const tB = map.get(b);
    const dirAB = directionTo(a, b);
    const dirBA = directionTo(b, a);
    if (dirAB !== null && tileHasBridge(tA) && !tA!.bridgeEnds!.includes(dirAB)) {
      throw new Error(
        `任务 ${data.id}：truckPath[${i}]→[${i + 1}] 从桥梁 (${p[i]!.col},${p[i]!.row}) 驶出方向=${dirAB} 不在桥端 [${tA!.bridgeEnds!.join(',')}] 内`,
      );
    }
    if (dirBA !== null && tileHasBridge(tB) && !tB!.bridgeEnds!.includes(dirBA)) {
      throw new Error(
        `任务 ${data.id}：truckPath[${i}]→[${i + 1}] 进入桥梁 (${p[i + 1]!.col},${p[i + 1]!.row}) 的方向=${dirBA} 不在桥端 [${tB!.bridgeEnds!.join(',')}] 内`,
      );
    }
  }
}

/** 掷骰链：步兵用 rid 红格，坦克等用 eid 黑格；先试编号=骰点，再 eid/rid+1…6→1 循环直至空位或试满 6 档。 */
function resolveEnemyDicePlacements(
  data: MissionData,
  map: HexMap,
  shermanPos: Axial,
  alliedBlockedPositions: Axial[],
  rng: RNG,
): Array<{ at: Offset; facing: Direction }> {
  const cellsByEid = buildCellsByEidFromMap(data.id, map);
  const cellsByRid = new Map<number, { pos: Axial; facing: Direction }>();
  for (const tile of map.all()) {
    if (tile.displayOnly) continue;
    const rid = tile.reinforceId;
    if (rid != null) {
      if (!Number.isInteger(rid) || rid < 1 || rid > 6) {
        throw new Error(`任务 ${data.id}：非法 reinforceId / rid=${rid}（须为 1..6）`);
      }
      if (cellsByRid.has(rid)) {
        throw new Error(`任务 ${data.id}：重复的援军编号 rid=${rid}（全图须唯一）`);
      }
      const facing = (tile.reinforceFacing ?? tile.enemyStartFacing ?? 3) as Direction;
      cellsByRid.set(rid, { pos: tile.pos, facing });
    }
  }

  const occupied = new Map<string, StartOccupant[]>();
  addStartOccupant(occupied, shermanPos, 'blocker');
  for (const pos of alliedBlockedPositions) {
    addStartOccupant(occupied, pos, 'blocker');
  }
  for (let i = 0; i < data.enemies.length; i++) {
    const p = data.enemies[i];
    if (p.at) {
      const ax = offsetToAxial(p.at, data.rowParityOffset === 1 ? 1 : 0);
      addStartOccupant(occupied, ax, p.kind);
    }
  }

  const out: Array<{ at: Offset; facing: Direction }> = [];
  for (let ei = 0; ei < data.enemies.length; ei++) {
    const p = data.enemies[ei];
    if (p.at) {
      if (p.startEids || p.startRids) {
        throw new Error(`任务 ${data.id}：第 ${ei + 1} 个敌方单位已固定 at，不能同时配置 startEids/startRids`);
      }
      continue;
    }
    const ctxLabel = `第 ${ei + 1} 个无坐标敌方单位`;
    if (p.startEids && p.startRids) {
      throw new Error(`任务 ${data.id}：${ctxLabel} 不能同时配置 startEids 与 startRids`);
    }
    const allowedRids = normalizeStartRids(data.id, p.startRids, ctxLabel);
    if (allowedRids) {
      if (cellsByRid.size === 0) {
        throw new Error(
          `任务 ${data.id}：${ctxLabel} 配置了 startRids，但地图上没有 rid 编号格`,
        );
      }
      const placed = pickRestrictedNumberedSlot(data.id, cellsByRid, occupied, rng, ctxLabel, allowedRids, 'rid', p.kind, data.theater);
      addStartOccupant(occupied, placed.pos, p.kind);
      out.push({ at: axialToOffset(placed.pos, data.rowParityOffset === 1 ? 1 : 0), facing: placed.facing });
      continue;
    }
    const useRid = isFootKind(p.kind);
    const cellMap = useRid ? cellsByRid : cellsByEid;
    if (useRid && cellsByRid.size === 0) {
      throw new Error(
        `任务 ${data.id}：掷骰放置步兵需要地图上至少一处 rid（1..6 援军格），且与既有 rid 不重复`,
      );
    }
    if (!useRid) {
      const eidCtxLabel = `${ctxLabel}（坦克 eid）`;
      const allowedEids = normalizeStartEids(data.id, p.startEids, eidCtxLabel);
      const placed = allowedEids
        ? pickRestrictedNumberedSlot(data.id, cellsByEid, occupied, rng, eidCtxLabel, allowedEids, 'eid', p.kind, data.theater)
        : pickEidDiceSlot(
          data.id,
          cellsByEid,
          occupied,
          rng,
          eidCtxLabel,
          p.kind,
          data.theater,
          data.enemyDiceEidMax ?? 6,
        );
      addStartOccupant(occupied, placed.pos, p.kind);
      out.push({ at: axialToOffset(placed.pos, data.rowParityOffset === 1 ? 1 : 0), facing: placed.facing });
      continue;
    }
    if (p.startEids) {
      throw new Error(`任务 ${data.id}：第 ${ei + 1} 个无坐标步兵单位不能配置 startEids（步兵使用 rid）`);
    }
    const d = rng.d6();
    let placedRid: { pos: Axial; facing: Direction } | null = null;
    for (let step = 0; step < 6; step++) {
      const slot = ((d - 1 + step) % 6) + 1;
      const cell = cellMap.get(slot);
      if (!cell) continue;
      if (startCellBlocked(occupied, cell.pos, p.kind, data.theater)) continue;
      placedRid = cell;
      break;
    }
    if (!placedRid) {
      throw new Error(
        `任务 ${data.id}：第 ${ei + 1} 个无坐标敌方单位（步兵 rid）掷骰出生失败（1d6=${d}，链式 1..6 均无空位或缺格）`,
      );
    }
    addStartOccupant(occupied, placedRid.pos, p.kind);
    out.push({ at: axialToOffset(placedRid.pos, data.rowParityOffset === 1 ? 1 : 0), facing: placedRid.facing });
  }
  return out;
}

/** 解析基底地形 + 是否带建筑；兼容旧版 `t: "b"` 整格建筑 */
function parseTileDefBase(def: TileDef): { terrain: TerrainType; hasBuilding: boolean } {
  if (def.t === 'b') {
    return { terrain: 'field', hasBuilding: true };
  }
  const hasBuilding = def.bd === 1;
  const terrain = TERRAIN_MAP[def.t as keyof typeof TERRAIN_MAP];
  return { terrain, hasBuilding };
}

/**
 * 解析 `TileDef.br` → `Tile.bridgeEnds`，并强校验 GDD §3.2「桥梁」字段：
 * - 仅水域格允许带桥梁；任何非水域基底配 `br` 立即抛错（避免「公路上又叠桥」这类无意义配置悄悄忽略）；
 * - `br` 必须为长度 2 的数组，每项是 0..5 整数，且两端方向必须相反；
 * - 通过校验则归一为 `[Direction, Direction]`，未配置则返回 undefined。
 */
function parseBridgeEnds(
  missionId: string,
  pos: Offset,
  terrain: TerrainType,
  raw: TileDef['br'],
): [Direction, Direction] | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (terrain !== 'water') {
    throw new Error(
      `任务 ${missionId}：tile (${pos.col},${pos.row}) 配置了桥梁 br=${JSON.stringify(raw)}，但基底地形非水域（t='${terrain}'）`
      + `。GDD §3.2：桥梁必须叠加在水域格上`,
    );
  }
  if (!Array.isArray(raw) || raw.length !== 2) {
    throw new Error(
      `任务 ${missionId}：tile (${pos.col},${pos.row}) 桥梁 br=${JSON.stringify(raw)} 非法，须为长度 2 的方向数组 [a, b]`,
    );
  }
  const [aRaw, bRaw] = raw;
  if (!Number.isInteger(aRaw) || !Number.isInteger(bRaw)) {
    throw new Error(
      `任务 ${missionId}：tile (${pos.col},${pos.row}) 桥梁 br=${JSON.stringify(raw)} 非法，两端方向须为整数`,
    );
  }
  if (aRaw < 0 || aRaw > 5 || bRaw < 0 || bRaw > 5) {
    throw new Error(
      `任务 ${missionId}：tile (${pos.col},${pos.row}) 桥梁 br=${JSON.stringify(raw)} 非法，方向须 0..5（0=E,1=SE,2=SW,3=W,4=NW,5=NE）`,
    );
  }
  if ((aRaw + 3) % 6 !== bRaw) {
    throw new Error(
      `任务 ${missionId}：tile (${pos.col},${pos.row}) 桥梁 br=${JSON.stringify(raw)} 非法，两端方向必须相反（[0,3] / [1,4] / [2,5]）`,
    );
  }
  return [aRaw as Direction, bRaw as Direction];
}

/**
 * 解析 `TileDef.rd` → `Tile.roads`（公路视觉条带方向），并强校验：
 * - 仅 `t==='r'`（公路）或水域+桥梁（视觉同公路）允许配置；其它基底立即抛错，避免田地/林地误配；
 * - 必须是长度 6、仅 `0/1` 字符的字符串；
 * - 全 0 等价于未配置（返回 undefined，不写入 Tile.roads）。
 */
function parseRoadFlags(
  missionId: string,
  pos: Offset,
  terrain: TerrainType,
  hasBridge: boolean,
  raw: TileDef['rd'],
): Tile['roads'] {
  if (raw === undefined || raw === null) return undefined;
  if (terrain !== 'road' && terrain !== 'urban_road' && terrain !== 'airstrip' && !hasBridge) {
    throw new Error(
      `任务 ${missionId}：tile (${pos.col},${pos.row}) 配置了道路方向 rd='${raw}'，但基底地形非公路（t='${terrain}'）。`
      + `公路视觉字段仅允许在 t='r' 或叠桥水域上使用`,
    );
  }
  if (typeof raw !== 'string' || raw.length !== 6 || !/^[01]{6}$/.test(raw)) {
    throw new Error(
      `任务 ${missionId}：tile (${pos.col},${pos.row}) 道路方向 rd='${raw}' 非法，须为长度 6 的 0/1 字符串`,
    );
  }
  const flags = roadFlagsFromMapJson(raw);
  if (!flags || !flags.some(Boolean)) return undefined;
  return flags;
}

interface UnitRuntimeRole {
  sideId: BattleSideId;
  controller: UnitController;
}

export function makeUnit(id: string, p: UnitPlacement, rowParityOffset: 0 | 1, role: UnitRuntimeRole): Unit {
  if (p.kind.startsWith('train_')) throw new Error('Train carriages must be configured in mission.trains, with a route and formation');
  if (!p.at) {
    throw new Error(`makeUnit(${id})：缺少 at`);
  }
  const stats = getUnitStats(p.kind, currentMissionTheater ?? 'europe');
  // 旧关卡 JSON 以 allied 记录美军单位；运行时迁移为新的精确阵营，保持旧任务可加载。
  const placementFaction = p.faction === ('allied' as unknown as Faction) ? 'usa' : p.faction;
  // Legacy `at_gun` placements share one historical profile whose default is Japanese.
  // Preserve theater-based inference for that compatibility ID; named models such as
  // Pak 38 keep the explicit faction from their own UnitDB row.
  const defaultFaction = p.kind === 'at_gun'
    ? (currentMissionTheater === 'pacific' ? 'japanese' : 'german')
    : stats.faction;
  /** 朝向仅 0..5（E…NE）。关卡 JSON 误填 6 或负数时归一，避免 neighbor → axialAdd 读 undefined.q 崩溃。 */
  let facingNorm: Direction | null = p.facing ?? null;
  if (facingNorm !== null) {
    const n = ((Number(facingNorm) % 6) + 6) % 6;
    facingNorm = n as Direction;
  }
  const u: Unit = {
    id,
    kind: p.kind,
    faction: placementFaction ?? defaultFaction,
    sideId: role.sideId,
    controller: role.controller,
    pos: offsetToAxial(p.at, rowParityOffset),
    facing: facingNorm,
    stats,
    // The protagonist always starts a newly loaded mission with the hatch open.
    // Other tanks remain closed unless their placement explicitly opts in.
    hatchOpen: role.controller === 'local_player',
    visionRange: stats.visionRange,
    gunnerVisionRange: stats.gunnerVisionRange,
    interiorVisionRange: stats.interiorVisionRange,
  };
  if (p.crewSkills) {
    u.crewSkills = Object.fromEntries(
      Object.entries(p.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
    );
  }
  if (role.controller === 'local_player') u.crewLevels = normalizePlayerCrewLevels(p.crewLevels);
  else if (isAntiTankGunKind(u.kind)) u.atGunCrewLevel = normalizeUnitLevel(p.atGunCrewLevel ?? p.unitLevel);
  else u.unitLevel = normalizeUnitLevel(p.unitLevel);
  if (isAntiTankGunKind(u.kind)) {
    const crewKind = infantryKindForFaction(u.faction);
    const crewStats = getUnitStats(crewKind, currentMissionTheater ?? 'europe');
    u.atGunCrewAlive = true;
    u.atGunCrewKind = crewKind;
    u.atGunCrewTargetSize = crewStats.size;
    u.atGunCrewGeneration = 0;
    // In hardcore mode the gun sees exactly as its operator infantry does.
    u.visionRange = crewStats.visionRange;
  }
  if (stats.visionType === 'turreted' && u.facing !== null) {
    const rawTurretFacing = Number(p.turretFacing ?? u.facing);
    u.turretFacing = (Number.isInteger(rawTurretFacing) && rawTurretFacing >= 0 && rawTurretFacing <= 11
      ? rawTurretFacing
      : u.facing) as Unit['turretFacing'];
  }
  if (isTankKind(p.kind)) {
    u.crew = createTankCrew(stats, p.crew);

    // Preserve explicit mission placement values, while keeping the player's
    // default open hatch across every game mode.
    u.hatchOpen = p.hatchOpen ?? role.controller === 'local_player';
    neutralizeUncrewedTank(u);
  }
  u.reloadProgress = p.reloadProgress;
  if (role.controller !== 'local_player') {
    u.loaded = p.loaded;
    u.loadedShell = p.loadedShell;
  }
  if (role.controller === 'local_player') {
    u.fireLevel = p.fireLevel !== undefined ? p.fireLevel : 0;
    u.loaded = p.loaded === true;
    u.loadedShell = p.loadedShell ?? (p.loaded === true ? 'ap' : null);
    u.smokeAmmoRemaining = Math.max(0, Math.floor(p.smokeAmmoRemaining ?? (u.loadedShell === 'smoke' && isMainGunLoaded(u, true) ? 6 : 7)));
    if (p.hvapAmmoRemaining !== undefined) {
      u.hvapAmmoRemaining = Math.max(0, Math.floor(p.hvapAmmoRemaining));
    }
    u.visionRange = typeof p.visionRange === 'number' && Number.isFinite(p.visionRange)
      ? Math.max(0, Math.floor(p.visionRange))
      : stats.visionRange ?? DEFAULT_VISION_RANGE;
    u.gunnerVisionRange = typeof p.gunnerVisionRange === 'number' && Number.isFinite(p.gunnerVisionRange)
      ? Math.max(0, Math.floor(p.gunnerVisionRange))
      : stats.gunnerVisionRange;
    u.interiorVisionRange = typeof p.interiorVisionRange === 'number' && Number.isFinite(p.interiorVisionRange)
      ? Math.max(0, Math.floor(p.interiorVisionRange))
      : stats.interiorVisionRange;
    if (p.turretDamaged) u.turretDamaged = true;
  }
  if (p.paralyzed) {
    u.paralyzed = true;
    u.trackDamage = p.trackDamage ? { ...p.trackDamage } : undefined;
  }
  return u;
}
