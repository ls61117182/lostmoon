import { profileStorageKey } from './BuildProfile';
import { copyAreaProgress, type AreaProgress } from './AreaObjectives';
import type { ActionDieSlot, ReservedDie } from './ActionDice';
import type { LoadedMission } from './MissionLoader';
import type { MissionSource } from './CustomMissionStore';
import type { ATGunCrewKind, BattleSideId, CrewLevels, CrewSkills, Direction, Faction, FireDirection, ShellType, ShermanCrew, Unit, UnitController, UnitKind, UnitLevel, WreckWaterState } from './types';
import { createTankCrew, isAntiTankGunKind, isTankKind, neutralizeUncrewedTank, reloadDifficulty } from './types';
import { normalizePlayerCrewLevels, normalizeUnitLevel } from './UnitLevel';
import { getUnitStats } from './UnitDB';
import { GameMode } from './GameMode';
import { HexMap } from './HexGrid';
import { AttackPositionMemory, cloneAttackPositionMemory } from './AttackPositionMemory';
import { normalizeWeather, type WeatherType } from './Weather';
import { normalizeSeason, normalizeSnowCover } from './TerrainSeason';
import type { SeasonType, SnowCover } from './types';
import { syncTankRiders } from './TankRiding';
import { cloneRegionalState } from './MultiRegion';
import { BattleStatistics, cloneBattleStatistics } from './BattleStatistics';
import { fitTwoHexDeployment } from './TwoHexDeployment';
import { isTwoHexUnit } from './UnitFootprint';
import { syncArmoredTrains } from './ArmoredTrain';

/** localStorage 的 key；数据结构升级由 version 字段控制，不一定要改 key */
export const SAVE_KEY = profileStorageKey('lone_sherman_save_v1');

/**
 * 存档版本号。
 *   1: 位置 + 朝向 + 回合 + 移动力
 *   2: 追加 attacksLeft + 每个单位的 damaged/destroyed 状态（战斗系统）
 *   3: 追加玩家子阶段 / 本阶段骰子 / 谢尔曼与敌军的战术字段（装填、舱盖、乘员、烟雾等）
 *   6: 追加非玩家单位等级与玩家独立乘员等级
 *   7: 追加乘员技能与伏击跨回合状态
 *   8: 追加本回合/上回合敌方最后攻击位置记忆
 *   9: 追加硬核模式 AP/HE 已装填弹种
 *   10: 关卡初始反坦克炮组改为真实绑定步兵单位
 *   11: 国家 faction 与战斗方 sideId、控制者 controller 分离
 */
// v12: finite ammunition is deducted only after loading completes.
const SAVE_VERSION = 12 as const;

/** 与 BattleScene PlayerStep 一致；独立在此避免 BattleScene ↔ SaveLoad 环依赖 */
export type SavePlayerStep = 'choose' | 'movement' | 'attack' | 'misc';

interface UnitSnapshot {
  trainCar?: Unit['trainCar'];
  id?: string;
  kind: UnitKind;
  faction?: Faction;
  sideId?: BattleSideId;
  controller?: UnitController;
  q: number;
  r: number;
  facing: Direction | null;
  turretFacing?: FireDirection;
  previousTurretFacing?: FireDirection;
  diagonalGunnerSidePreference?: FireDirection;
  turretVisualTarget?: { q: number; r: number };
  damaged?: boolean;
  destroyed?: boolean;
  wreckPose?: { x: number; y: number; angle: number };
  wreckWater?: WreckWaterState;
  /** v3：烟雾掩护（谢尔曼 / 德军均可能） */
  smoked?: boolean;
  hidden?: boolean;
  suppressed?: boolean;
  /** v3：仅谢尔曼 */
  fireLevel?: number;
  turretDamaged?: boolean;
  paralyzed?: boolean;
  trackDamage?: { side: 'left' | 'right'; position: number };
  loaded?: boolean;
  loadedShell?: ShellType | null;
  reloadProgress?: number;
  hvapAmmoRemaining?: number;
  smokeAmmoRemaining?: number;
  hatchOpen?: boolean;
  visionRange?: number;
  gunnerVisionRange?: number;
  interiorVisionRange?: number;
  radioDamaged?: boolean;
  crew?: ShermanCrew;
  unitLevel?: UnitLevel;
  atGunCrewLevel?: UnitLevel;
  crewLevels?: CrewLevels;
  crewSkills?: CrewSkills;
  ambushAttackedSinceTurnEnd?: boolean;
  ambushObscuredSinceTurnEnd?: boolean;
  ambushReadyThisTurn?: boolean;
  ambushEnteredOrder?: number;
  lockedFireTargetId?: string;
  ambushActedThisTurn?: boolean;
  atGunCrewAlive?: boolean;
  atGunCrewKind?: ATGunCrewKind;
  atGunCrewTargetSize?: number;
  atGunCrewGeneration?: number;
  atGunControllerUnitId?: string;
  attachedToATGunId?: string;
  mountedOnUnitId?: string;
  mountedDoubleSide?: 'left' | 'right';
}

export interface SaveData {
  trains?: Array<{ id: string; routeId: string; headIndex: number; active: boolean; separated: boolean; destroyed: boolean;
    lastActionTurn?: number; carriages: UnitSnapshot[] }>;
  trainAction?: import('./ArmoredTrain').TrainActionState;
  trainEscapeDefeat?: boolean;
  /** Distinguishes old single-cell Maus positions from intentional half-exited two-cell positions. */
  twoHexFootprintVersion?: 1;
  battleStatistics?: BattleStatistics;
  turnReport?: import('./TurnReport').ReportEntry[];
  campaignCrew?: import('./CampaignCrew').CrewArchive;
  multiRegionState?: import('./types').MultiRegionState;
  multiRegionHistory?: unknown[];
  rngState?: number;
  version: typeof SAVE_VERSION | 11 | 10 | 9 | 8 | 7 | 6 | 5 | 4 | 3 | 2;
  /** v5: selected rule profile; older saves resume as classic. */
  gameMode?: GameMode | 'test'; // Legacy test saves resume with Hardcore rules.
  missionId: string;
  missionSource?: MissionSource;
  /** The weather already drawn for this game, including an explicit clear result. */
  weather?: WeatherType;
  season?: SeasonType;
  snowCover?: SnowCover;
  turn: number;
  phase: 'player' | 'enemy';
  movesLeft: number;
  attacksLeft: number;
  sherman: UnitSnapshot;
  /** v11 semantic name; `sherman` remains populated for old readers. */
  playerTank?: UnitSnapshot;
  allies?: UnitSnapshot[];
  enemies: UnitSnapshot[];
  /** v5: active smoke screen hexes, stored as HexMap.keyOf(pos). */
  smokeHexes?: string[];
  /** v5: side that deployed each active smoke hex, for phase-based clearing. */
  smokeHexOwners?: Record<string, 'friendly' | 'enemy'>;
  /** 可破坏城市建筑结构值，键为 HexMap.keyOf(pos)。 */
  urbanStructures?: Record<string, number>;
  barbedWireStates?: Record<string, number[]>;
  /** v3：杂项阶段是否已结束 */
  miscDone?: boolean;
  /** v3：玩家回合子状态 */
  playerStep?: SavePlayerStep;
  /** Whether the phase-choice hatch button has already been used this player turn. */
  hatchChangedThisTurn?: boolean;
  adjacentMoveUsedTurn?: number;
  pairedRefundUsedTurn?: number;
  retainedAttackRollId?: string;
  chosenReserve?: ReservedDie;
  radioRequest?: import('./RadioRequest').RadioRequest;
  /** v3：当前子阶段骰子槽（与 BattleScene.phaseDice 同构） */
  phaseDice?: ActionDieSlot[];
  /** 谢尔曼是否已完成 destroy_kind_evac 离场移动 */
  shermanEvacuated?: boolean;
  /** 任务 5：德军卡车是否因回合结束事件已驶出地图而判负 */
  truckEscapeDefeat?: boolean;
  /** Pacific: accumulated US casualties. */
  usCasualties?: number;
  areaProgress?: AreaProgress;
  areaPlan?: string;
  /** v8：供无可见目标时转向使用的跨回合攻击位置记忆。 */
  attackPositionMemory?: AttackPositionMemory;
}

export interface SnapshotParams {
  gameMode: GameMode;
  missionId: string;
  missionSource?: MissionSource;
  mission: LoadedMission;
  turn: number;
  phase: 'player' | 'enemy';
  movesLeft: number;
  attacksLeft: number;
  miscDone: boolean;
  playerStep: SavePlayerStep;
  hatchChangedThisTurn: boolean;
  phaseDice: ActionDieSlot[];
  attackPositionMemory?: AttackPositionMemory;
}

function cloneWreckWater(state: WreckWaterState | undefined): WreckWaterState | undefined {
  return state ? { ...state, sink: state.sink ? { ...state.sink } : undefined } : undefined;
}

function captureUnit(u: Unit): UnitSnapshot {
  return {
    id: u.id,
    trainCar: u.trainCar ? { ...u.trainCar } : undefined,
    kind: u.kind,
    faction: u.faction,
    sideId: u.sideId,
    controller: u.controller,
    q: u.pos.q,
    r: u.pos.r,
    facing: u.facing,
    turretFacing: u.turretFacing,
    previousTurretFacing: u.previousTurretFacing,
    diagonalGunnerSidePreference: u.diagonalGunnerSidePreference,
    turretVisualTarget: u.turretVisualTarget ? { ...u.turretVisualTarget } : undefined,
    damaged: u.damaged,
    destroyed: u.destroyed,
    wreckPose: u.destroyed && u.wreckPose ? { ...u.wreckPose } : undefined,
    wreckWater: u.destroyed ? cloneWreckWater(u.wreckWater) : undefined,
    fireLevel: u.fireLevel,
    turretDamaged: u.turretDamaged,
    paralyzed: u.paralyzed,
    trackDamage: u.trackDamage ? { ...u.trackDamage } : undefined,
    loaded: u.loaded,
    loadedShell: u.loadedShell,
    reloadProgress: u.reloadProgress,
    hvapAmmoRemaining: u.hvapAmmoRemaining,
    smokeAmmoRemaining: u.smokeAmmoRemaining,
    hatchOpen: u.hatchOpen,
    visionRange: u.visionRange,
    gunnerVisionRange: u.gunnerVisionRange,
    interiorVisionRange: u.interiorVisionRange,
    radioDamaged: u.radioDamaged,
    crew: u.crew ? { ...u.crew } : undefined,
    unitLevel: u.unitLevel,
    atGunCrewLevel: u.atGunCrewLevel,
    crewLevels: u.crewLevels ? { ...u.crewLevels } : undefined,
    crewSkills: u.crewSkills ? Object.fromEntries(
      Object.entries(u.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
    ) : undefined,
    ambushAttackedSinceTurnEnd: u.ambushAttackedSinceTurnEnd,
    ambushObscuredSinceTurnEnd: u.ambushObscuredSinceTurnEnd,
    ambushReadyThisTurn: u.ambushReadyThisTurn,
    ambushEnteredOrder: u.ambushEnteredOrder,
    lockedFireTargetId: u.lockedFireTargetId,
    ambushActedThisTurn: u.ambushActedThisTurn,
    atGunCrewAlive: u.atGunCrewAlive,
    atGunCrewKind: u.atGunCrewKind,
    atGunCrewTargetSize: u.atGunCrewTargetSize,
    atGunCrewGeneration: u.atGunCrewGeneration,
    atGunControllerUnitId: u.atGunControllerUnitId,
    attachedToATGunId: u.attachedToATGunId,
    mountedOnUnitId: u.mountedOnUnitId,
    mountedDoubleSide: u.mountedDoubleSide,
    smoked: u.smoked,
    hidden: u.hidden,
    suppressed: u.suppressed,
  };
}

function captureSmokeHexOwners(mission: LoadedMission): Record<string, 'friendly' | 'enemy'> {
  const owners: Record<string, 'friendly' | 'enemy'> = {};
  for (const [key, owner] of mission.smokeHexOwners) owners[key] = owner;
  return owners;
}

function savedTurretFacing(value: unknown, fallback: Direction | null): FireDirection | undefined {
  const n = Number(value);
  if (Number.isInteger(n) && n >= 0 && n <= 11) return n as FireDirection;
  return fallback ?? undefined;
}

function applyUnitSnapshot(live: Unit, s: UnitSnapshot, legacyCrewlessTankFaction?: Faction): void {
  if (s.trainCar) live.trainCar = { ...s.trainCar };
  const recoverLegacyCrewlessTankFaction = isTankKind(live.kind)
    && !s.crew
    && s.faction === 'neutral'
    && legacyCrewlessTankFaction !== undefined;
  // Older turn-end reinforcements were saved without a crew object. Once any
  // attack passed through applyAttack(), that invalid state was neutralized.
  // Loading then supplied a full default crew but retained the neutral faction,
  // producing a crewed tank that its former allies could attack. The owning
  // mission array is authoritative for this one inconsistent legacy shape.
  live.faction = recoverLegacyCrewlessTankFaction
    ? legacyCrewlessTankFaction
    : (s.faction ?? live.stats.faction);
  live.sideId = s.sideId ?? live.sideId;
  live.controller = s.controller ?? live.controller;
  live.pos = { q: s.q, r: s.r };
  live.facing = s.facing;
  live.turretFacing = savedTurretFacing(s.turretFacing, s.facing);
  live.previousTurretFacing = savedTurretFacing(s.previousTurretFacing, s.facing);
  live.diagonalGunnerSidePreference = savedTurretFacing(s.diagonalGunnerSidePreference, null);
  live.turretVisualTarget = s.turretVisualTarget ? { ...s.turretVisualTarget } : undefined;
  live.damaged = s.damaged ?? false;
  live.destroyed = s.destroyed ?? false;
  live.wreckPose = live.destroyed && s.wreckPose ? { ...s.wreckPose } : undefined;
  live.wreckWater = live.destroyed ? cloneWreckWater(s.wreckWater) : undefined;
  // A snapshot is authoritative. JSON.stringify omits properties whose value is
  // undefined, so retaining the live value here leaks damage acquired after a
  // checkpoint (notably when retrying a campaign segment).
  live.smoked = s.smoked ?? false;
  live.hidden = s.hidden ?? false;
  live.suppressed = s.suppressed ?? false;
  live.fireLevel = s.fireLevel ?? 0;
  live.turretDamaged = s.turretDamaged ?? false;
  live.paralyzed = s.paralyzed ?? false;
  live.trackDamage = s.paralyzed && s.trackDamage ? { ...s.trackDamage } : undefined;
  live.loaded = s.loaded ?? false;
  live.loadedShell = s.loadedShell ?? (s.loaded ? 'ap' : null);
  live.reloadProgress = s.reloadProgress;
  live.hvapAmmoRemaining = s.hvapAmmoRemaining;
  live.smokeAmmoRemaining = s.smokeAmmoRemaining;
  if (s.visionRange !== undefined) live.visionRange = s.visionRange;
  if (s.gunnerVisionRange !== undefined) live.gunnerVisionRange = s.gunnerVisionRange;
  if (s.interiorVisionRange !== undefined) live.interiorVisionRange = s.interiorVisionRange;
  live.radioDamaged = s.radioDamaged ?? false;
  if (isTankKind(live.kind)) live.crew = createTankCrew(live.stats, s.crew ?? live.crew);
  if (live.controller === 'local_player') {
    live.crewLevels = normalizePlayerCrewLevels(s.crewLevels ?? live.crewLevels);
  } else if (isAntiTankGunKind(live.kind)) {
    live.atGunCrewLevel = normalizeUnitLevel(s.atGunCrewLevel ?? s.unitLevel ?? live.atGunCrewLevel);
    live.unitLevel = undefined;
  } else {
    live.unitLevel = normalizeUnitLevel(s.unitLevel ?? live.unitLevel);
  }
  if (s.crewSkills) live.crewSkills = Object.fromEntries(
    Object.entries(s.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
  );
  live.ambushAttackedSinceTurnEnd = s.ambushAttackedSinceTurnEnd ?? false;
  live.ambushObscuredSinceTurnEnd = s.ambushObscuredSinceTurnEnd ?? false;
  live.ambushReadyThisTurn = s.ambushReadyThisTurn ?? false;
  live.ambushEnteredOrder = s.ambushEnteredOrder;
  live.lockedFireTargetId = s.lockedFireTargetId;
  live.ambushActedThisTurn = s.ambushActedThisTurn ?? false;
  if (s.atGunCrewAlive !== undefined) live.atGunCrewAlive = s.atGunCrewAlive;
  if (s.atGunCrewKind !== undefined) live.atGunCrewKind = s.atGunCrewKind;
  if (s.atGunCrewTargetSize !== undefined) live.atGunCrewTargetSize = s.atGunCrewTargetSize;
  if (s.atGunCrewGeneration !== undefined) live.atGunCrewGeneration = s.atGunCrewGeneration;
  live.atGunControllerUnitId = s.atGunControllerUnitId;
  live.attachedToATGunId = s.attachedToATGunId;
  live.mountedOnUnitId = typeof s.mountedOnUnitId === 'string' ? s.mountedOnUnitId : undefined;
  live.mountedDoubleSide = s.mountedDoubleSide === 'left' || s.mountedDoubleSide === 'right' ? s.mountedDoubleSide : undefined;
  live.hatchOpen = s.hatchOpen === true && live.crew?.commander !== false;
  neutralizeUncrewedTank(live);
}

function makeSavedUnit(s: UnitSnapshot, idFallback: string, theater: LoadedMission['data']['theater']): Unit {
  const stats = getUnitStats(s.kind, theater ?? 'europe');
  const unit: Unit = {
    id: s.id || idFallback,
    kind: s.kind,
    faction: s.faction ?? stats.faction,
    sideId: s.sideId ?? 'enemy',
    controller: s.controller ?? 'ai',
    pos: { q: s.q, r: s.r },
    facing: s.facing,
    stats,
  };
  if (isTankKind(s.kind)) {
    unit.crew = createTankCrew(stats);
  }
  applyUnitSnapshot(unit, s);
  return unit;
}

/**
 * 将当前战局打包成纯数据。故意不引用任何 Cocos 类型，这样未来做
 * 单元测试或服务器战报回放时可以直接使用同一 JSON 格式。
 */
export function captureSave(p: SnapshotParams, synchronize = true): SaveData {
  if (synchronize) syncArmoredTrains(p.mission);
  const sh = p.mission.playerTank ?? p.mission.sherman;
  if (synchronize) syncTankRiders([sh, ...p.mission.allies, ...p.mission.enemies]);
  const playerTankSnapshot = {
    ...captureUnit(sh),
    damaged: false,
  };
  return {
    version: SAVE_VERSION,
    twoHexFootprintVersion: 1,
    battleStatistics: cloneBattleStatistics(p.mission.battleStatistics),
    multiRegionState: cloneRegionalState(p.mission.multiRegionState),
    gameMode: p.gameMode,
    missionId: p.missionId,
    missionSource: p.missionSource,
    weather: normalizeWeather(p.mission.data.weather),
    season: normalizeSeason(p.mission.data.season),
    snowCover: normalizeSnowCover(p.mission.data.season, p.mission.data.snowCover),
    turn: p.turn,
    phase: p.phase,
    movesLeft: p.movesLeft,
    attacksLeft: p.attacksLeft,
    miscDone: p.miscDone,
    playerStep: p.playerStep,
    hatchChangedThisTurn: p.hatchChangedThisTurn,
    phaseDice: p.phaseDice.map(s => ({ ...s })),
    attackPositionMemory: cloneAttackPositionMemory(p.attackPositionMemory),
    sherman: playerTankSnapshot,
    playerTank: { ...playerTankSnapshot },
    allies: p.mission.allies.filter(u => !u.trainCar).map(captureUnit),
    enemies: p.mission.enemies.filter(u => !u.trainCar).map(captureUnit),
    trains: p.mission.trains?.map(t => ({ ...t, carriages: t.carriages.map(captureUnit) })),
    trainAction: p.mission.trainAction ? JSON.parse(JSON.stringify(p.mission.trainAction)) : undefined,
    trainEscapeDefeat: p.mission.trainEscapeDefeat,
    smokeHexes: Array.from(p.mission.smokeHexes ?? []),
    smokeHexOwners: captureSmokeHexOwners(p.mission),
    urbanStructures: Object.fromEntries(p.mission.map.all()
      .filter(tile => tile.urbanKind === 'destructible')
      .map(tile => [HexMap.keyOf(tile.pos), tile.urbanStructure ?? 2])),
    barbedWireStates: Object.fromEntries(p.mission.map.all()
      .filter(tile => !!tile.barbedWire)
      .map(tile => [HexMap.keyOf(tile.pos), [...tile.barbedWire!]])),
    shermanEvacuated: p.mission.playerTankEvacuated ?? p.mission.shermanEvacuated ?? false,
    truckEscapeDefeat: p.mission.truckEscapeDefeat ?? false,
    usCasualties: p.mission.usCasualties ?? 0,
    ...(p.mission.data.objective?.type === 'area' ? {
      areaProgress: copyAreaProgress(p.mission.areaProgress),
      areaPlan: JSON.stringify(p.mission.data.objective.area),
    } : {}),
  };
}

export interface ApplyResult {
  ok: boolean;
  /** 恢复后的回合数，调用方写回场景 */
  turn?: number;
  phase?: 'player' | 'enemy';
  movesLeft?: number;
  attacksLeft?: number;
  miscDone?: boolean;
  playerStep?: SavePlayerStep;
  hatchChangedThisTurn?: boolean;
  adjacentMoveUsedTurn?: number;
  pairedRefundUsedTurn?: number;
  retainedAttackRollId?: string;
  chosenReserve?: ReservedDie;
  radioRequest?: import('./RadioRequest').RadioRequest;
  phaseDice?: ActionDieSlot[];
  attackPositionMemory?: AttackPositionMemory;
  reason?: string;
}

/** Restore the implicit initial crew represented by v9-and-older snapshots. */
function reconcileLegacyScenarioATGunCrews(units: Unit[]): void {
  for (let i = units.length - 1; i >= 0; i--) {
    const crew = units[i];
    if (!crew.id.endsWith(':scenario_crew')) continue;
    const gunId = crew.id.slice(0, -':scenario_crew'.length);
    const gun = units.find(unit => unit.id === gunId);
    const gunStillUsesImplicitCrew = !!gun
      && !gun.destroyed
      && gun.atGunCrewAlive === true
      && !gun.atGunControllerUnitId;
    if (!gunStillUsesImplicitCrew) {
      units.splice(i, 1);
      continue;
    }
    crew.faction = gun.faction;
    crew.pos = { ...gun.pos };
    crew.facing = gun.facing;
    crew.unitLevel = normalizeUnitLevel(gun.atGunCrewLevel);
    crew.crewSkills = gun.crewSkills ? Object.fromEntries(
      Object.entries(gun.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
    ) : undefined;
    crew.attachedToATGunId = gun.id;
    gun.atGunControllerUnitId = crew.id;
  }
}

/** Repair saves where a directly targeted attached infantry died without neutralizing its gun. */
function neutralizeGunsWithDeadControllers(units: Unit[]): void {
  const byId = new Map(units.map(unit => [unit.id, unit]));
  for (const gun of units) {
    if (!isAntiTankGunKind(gun.kind) || gun.atGunCrewAlive !== true || !gun.atGunControllerUnitId) continue;
    const controller = byId.get(gun.atGunControllerUnitId);
    if (!controller?.destroyed) continue;
    controller.attachedToATGunId = undefined;
    gun.atGunCrewAlive = false;
    gun.atGunControllerUnitId = undefined;
    gun.atGunCrewLevel = undefined;
    gun.faction = 'neutral';
    gun.visionRange = 0;
  }
}

/**
 * 将存档应用到当前 mission（就地修改 Unit 对象，保持引用稳定，
 * 这样外部保存的 Unit 指针/Set 缓存不会失效）。
 *
 * 严格校验：版本号、任务 id、敌人数量和种类。任何不匹配都返回 ok=false，
 * 由调用方在 UI 上提示，不做猜测性修复。
 */
export function applySave(
  mission: LoadedMission,
  missionId: string,
  save: SaveData,
): ApplyResult {
  if (save.version !== SAVE_VERSION && save.version !== 11 && save.version !== 10 && save.version !== 9 && save.version !== 8 && save.version !== 7 && save.version !== 6 && save.version !== 5 && save.version !== 4 && save.version !== 3 && save.version !== 2) {
    return { ok: false, reason: `版本不兼容 (${save.version} vs ${SAVE_VERSION})` };
  }
  if (save.missionId !== missionId) {
    return { ok: false, reason: `任务不匹配 (${save.missionId} vs ${missionId})` };
  }
  const playerTank = mission.playerTank ?? mission.sherman;
  const plan = mission.data.objective?.type === 'area' ? mission.data.objective.area : undefined;
  if (save.areaPlan !== JSON.stringify(plan) || (save.areaProgress && (!plan ||
      save.areaProgress.goals?.length !== plan.optional.length + (plan.second ? 2 : 1)))) return { ok: false, reason: '任务目标已变更' };
  if ((save.trains?.length ?? 0) !== (mission.trains?.length ?? 0)) return { ok: false, reason: '列车编组数量不匹配' };
  for (const saved of save.trains ?? []) {
    const live = mission.trains?.find(t => t.id === saved.id && t.routeId === saved.routeId);
    if (!live || !Number.isSafeInteger(saved.headIndex) || saved.carriages.length !== live.carriages.length
      || saved.carriages.some((c, i) => c.id !== live.carriages[i].id || c.kind !== live.carriages[i].kind
        || c.trainCar?.trainId !== live.id || c.trainCar?.order !== i
        || !['pending', 'outside', 'present', 'exited'].includes(c.trainCar.presence))) return { ok: false, reason: '列车车序或状态不匹配' };
  }
  const savedPlayer = save.playerTank ?? save.sherman;
  if (savedPlayer.kind !== playerTank.kind) {
    return { ok: false, reason: `玩家坦克种类不匹配` };
  }
  // v9 and older missions had no real unit object for a scenario-start AT-gun
  // crew. Compare those saves against the original authored unit list; the
  // generated controllers are reconciled after applying the old snapshots.
  const legacyCrewLayout = save.version < 10;
  const liveEnemies = legacyCrewLayout
    ? mission.enemies.filter(unit => !unit.id.endsWith(':scenario_crew'))
    : mission.enemies.filter(unit => !unit.trainCar);
  const liveAllies = legacyCrewLayout
    ? mission.allies.filter(unit => !unit.id.endsWith(':scenario_crew'))
    : mission.allies.filter(unit => !unit.trainCar);
  if (save.enemies.length < liveEnemies.length) {
    return {
      ok: false,
      reason: `敌人数不匹配 (${save.enemies.length} vs ${liveEnemies.length})`,
    };
  }
  for (let i = 0; i < liveEnemies.length; i++) {
    if (save.enemies[i].kind !== liveEnemies[i].kind) {
      return { ok: false, reason: `敌人 #${i} 种类不匹配` };
    }
  }
  const extraEnemies: Unit[] = [];
  for (let i = liveEnemies.length; i < save.enemies.length; i++) {
    extraEnemies.push(makeSavedUnit(save.enemies[i], `save_enemy_${i}`, mission.data.theater));
  }
  const extraAllies: Unit[] = [];
  if (save.version >= 4) {
    const allies = save.allies ?? [];
    if (allies.length < liveAllies.length) {
      return {
        ok: false,
        reason: `友军数不匹配 (${allies.length} vs ${liveAllies.length})`,
      };
    }
    for (let i = 0; i < liveAllies.length; i++) {
      if (allies[i].kind !== liveAllies[i].kind) {
        return { ok: false, reason: `友军 #${i} 种类不匹配` };
      }
    }
    for (let i = liveAllies.length; i < allies.length; i++) {
      const unit = makeSavedUnit(allies[i], `save_ally_${i}`, mission.data.theater);
      unit.sideId = allies[i].sideId ?? 'player';
      extraAllies.push(unit);
    }
  }

  // 校验通过，写入状态
  if (save.weather !== undefined) mission.data.weather = normalizeWeather(save.weather);
  if (save.season !== undefined) {
    mission.data.season = normalizeSeason(save.season);
    mission.data.snowCover = normalizeSnowCover(save.season, save.snowCover);
  }
  playerTank.pos = { q: savedPlayer.q, r: savedPlayer.r };
  mission.enemies.push(...extraEnemies);
  mission.allies.push(...extraAllies);
  playerTank.facing = savedPlayer.facing;
  playerTank.lockedFireTargetId = savedPlayer.lockedFireTargetId;
  playerTank.turretFacing = savedTurretFacing(savedPlayer.turretFacing, savedPlayer.facing);
  playerTank.previousTurretFacing = savedTurretFacing(savedPlayer.previousTurretFacing, savedPlayer.facing);
  playerTank.diagonalGunnerSidePreference = savedTurretFacing(savedPlayer.diagonalGunnerSidePreference, null);
  playerTank.turretVisualTarget = savedPlayer.turretVisualTarget ? { ...savedPlayer.turretVisualTarget } : undefined;
  // 谢尔曼不再使用 damaged 语义；旧档里若有也丢弃，避免地图误显示
  playerTank.damaged = false;
  playerTank.destroyed = savedPlayer.destroyed ?? false;
  playerTank.wreckPose = playerTank.destroyed && savedPlayer.wreckPose ? { ...savedPlayer.wreckPose } : undefined;
  playerTank.wreckWater = playerTank.destroyed ? cloneWreckWater(savedPlayer.wreckWater) : undefined;
  playerTank.faction = savedPlayer.faction ?? playerTank.stats.faction;
  playerTank.sideId = savedPlayer.sideId ?? 'player';
  playerTank.controller = savedPlayer.controller ?? 'local_player';
  mission.playerTank = playerTank;
  mission.sherman = playerTank;
  for (let i = 0; i < save.enemies.length; i++) {
    const s = save.enemies[i];
    const live = i < liveEnemies.length ? liveEnemies[i] : extraEnemies[i - liveEnemies.length];
    applyUnitSnapshot(
      live,
      s,
      mission.data.theater === 'pacific' ? 'japanese' : 'german',
    );
  }
  if (save.version >= 4 && save.allies) {
    for (let i = 0; i < save.allies.length; i++) {
      const s = save.allies[i];
      const live = i < liveAllies.length ? liveAllies[i] : extraAllies[i - liveAllies.length];
      applyUnitSnapshot(live, s, playerTank.faction);
    }
  }
  if (legacyCrewLayout) {
    reconcileLegacyScenarioATGunCrews(mission.enemies);
    reconcileLegacyScenarioATGunCrews(mission.allies);
  }
  neutralizeGunsWithDeadControllers([...mission.enemies, ...mission.allies]);

  if (save.version >= 3) {
    const sh = playerTank;
    const ss = savedPlayer;
    // Restore defaults as well as explicit truthy damage. Campaign checkpoints
    // are JSON-round-tripped, which removes undefined clean-state properties.
    sh.fireLevel = ss.fireLevel ?? 0;
    sh.turretDamaged = ss.turretDamaged ?? false;
    sh.paralyzed = ss.paralyzed ?? false;
    sh.trackDamage = ss.paralyzed && ss.trackDamage ? { ...ss.trackDamage } : undefined;
    sh.loaded = ss.loaded ?? false;
    sh.loadedShell = ss.loadedShell ?? (ss.loaded ? 'ap' : null);
    sh.reloadProgress = ss.reloadProgress;
    sh.hvapAmmoRemaining = ss.hvapAmmoRemaining;
    sh.smokeAmmoRemaining = ss.smokeAmmoRemaining;
    if (ss.hatchOpen !== undefined) sh.hatchOpen = ss.hatchOpen;
    if (ss.visionRange !== undefined) sh.visionRange = ss.visionRange;
    if (ss.gunnerVisionRange !== undefined) sh.gunnerVisionRange = ss.gunnerVisionRange;
    if (ss.interiorVisionRange !== undefined) sh.interiorVisionRange = ss.interiorVisionRange;
    sh.radioDamaged = ss.radioDamaged ?? false;
    if (ss.crew) sh.crew = createTankCrew(sh.stats, ss.crew);
    sh.crewLevels = normalizePlayerCrewLevels(ss.crewLevels ?? sh.crewLevels);
    if (ss.crewSkills) sh.crewSkills = Object.fromEntries(
      Object.entries(ss.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
    );
    sh.ambushAttackedSinceTurnEnd = ss.ambushAttackedSinceTurnEnd ?? false;
    sh.ambushObscuredSinceTurnEnd = ss.ambushObscuredSinceTurnEnd ?? false;
    sh.ambushReadyThisTurn = ss.ambushReadyThisTurn ?? false;
    sh.ambushEnteredOrder = ss.ambushEnteredOrder;
    sh.ambushActedThisTurn = ss.ambushActedThisTurn ?? false;
    neutralizeUncrewedTank(sh);
    if (ss.smoked !== undefined) sh.smoked = ss.smoked;
    mission.playerTankEvacuated = save.shermanEvacuated ?? false;
    mission.shermanEvacuated = mission.playerTankEvacuated;
    mission.truckEscapeDefeat = save.truckEscapeDefeat ?? false;
    mission.usCasualties = save.usCasualties ?? 0;
    if (plan) mission.areaProgress = copyAreaProgress(save.areaProgress);
  }

  mission.smokeHexes.clear();
  for (const tile of mission.map.all()) {
    const states = save.barbedWireStates?.[HexMap.keyOf(tile.pos)];
    if (tile.barbedWire && states?.length === 6 && states.every(n => n === 0 || n === 1 || n === 2)) {
      tile.barbedWire = [...states] as NonNullable<typeof tile.barbedWire>;
    }
  }
  for (const tile of mission.map.all()) {
    if (tile.urbanKind !== 'destructible') continue;
    const structure = save.urbanStructures?.[HexMap.keyOf(tile.pos)];
    if (structure === undefined) continue;
    tile.urbanStructure = Math.max(0, Math.min(2, structure));
    tile.terrain = tile.urbanStructure === 0 ? 'urban_rubble' : 'urban_destructible';
    if (tile.urbanStructure === 0) delete tile.hasBuilding;
  }
  mission.smokeHexOwners.clear();
  for (const key of save.smokeHexes ?? []) {
    mission.smokeHexes.add(key);
    mission.smokeHexOwners.set(key, save.smokeHexOwners?.[key] ?? 'friendly');
  }
  if (!save.smokeHexes) {
    for (const u of [mission.sherman, ...mission.allies]) {
      if (u.smoked) {
        const key = HexMap.keyOf(u.pos);
        mission.smokeHexes.add(key);
        mission.smokeHexOwners.set(key, 'friendly');
      }
    }
    for (const u of mission.enemies) {
      if (u.smoked) {
        const key = HexMap.keyOf(u.pos);
        mission.smokeHexes.add(key);
        mission.smokeHexOwners.set(key, 'enemy');
      }
    }
  }
  for (const u of [mission.sherman, ...mission.allies, ...mission.enemies]) {
    u.smoked = false;
  }

  // Older sessions restarted the reinforcement sequence after loading. Give
  // duplicate reinforcement tanks independent IDs before visual maps use them.
  const units = [playerTank, ...mission.allies, ...mission.enemies];
  if (save.twoHexFootprintVersion !== 1) {
    for (const unit of units) {
      if (!isTwoHexUnit(unit) || unit.destroyed || (unit === playerTank && mission.playerTankEvacuated)) continue;
      fitTwoHexDeployment(mission.map, unit, units);
    }
  }
  if (save.version < 12 && (save.gameMode === 'hardcore' || save.gameMode === 'test')) {
    for (const unit of new Set(units)) {
      const progress = unit.reloadProgress ?? 0;
      if (unit.loaded || progress <= 0) continue;
      if (progress >= reloadDifficulty(unit)) {
        // A reduced difficulty (M26: 2 -> 1) now completes its already-paid round.
        unit.loaded = true;
      } else if (unit.loadedShell === 'hvap' && unit.hvapAmmoRemaining !== undefined) {
        unit.hvapAmmoRemaining = Math.min(2, unit.hvapAmmoRemaining + 1);
      } else if (unit.loadedShell === 'smoke' && unit.smokeAmmoRemaining !== undefined) {
        unit.smokeAmmoRemaining = Math.min(7, unit.smokeAmmoRemaining + 1);
      }
    }
  }
  const reservedIds = new Set(units.map(unit => unit.id));
  const seenIds = new Set<string>();
  for (const unit of units) {
    if (seenIds.has(unit.id) && unit.id.startsWith('turnend_') && isTankKind(unit.kind)) {
      const originalId = unit.id;
      let suffix = 1;
      while (reservedIds.has(`${originalId}_restored_${suffix}`)) suffix++;
      unit.id = `${originalId}_restored_${suffix}`;
      reservedIds.add(unit.id);
    }
    seenIds.add(unit.id);
  }

  syncTankRiders(units);
  for (const saved of save.trains ?? []) {
    const train = mission.trains!.find(t => t.id === saved.id)!;
    train.headIndex = saved.headIndex; train.active = saved.active; train.separated = saved.separated;
    train.destroyed = saved.destroyed; train.lastActionTurn = saved.lastActionTurn;
    train.carriages.forEach((c, i) => applyUnitSnapshot(c, saved.carriages[i]));
  }
  mission.trainAction = save.trainAction ? JSON.parse(JSON.stringify(save.trainAction)) : undefined;
  mission.trainEscapeDefeat = save.trainEscapeDefeat === true;
  syncArmoredTrains(mission);
  mission.battleStatistics = cloneBattleStatistics(save.battleStatistics);
  if (mission.data.multiRegion && save.multiRegionState) {
    mission.multiRegionState = cloneRegionalState(save.multiRegionState);
  }
  return {
    ok: true,
    turn: save.turn,
    phase: save.phase,
    movesLeft: save.movesLeft,
    attacksLeft: save.attacksLeft,
    attackPositionMemory: save.version >= 8
      ? cloneAttackPositionMemory(save.attackPositionMemory)
      : cloneAttackPositionMemory(),
    ...(save.version >= 3
      ? {
        miscDone: save.miscDone ?? false,
        playerStep: save.playerStep ?? 'choose',
        hatchChangedThisTurn: save.hatchChangedThisTurn ?? false,
        adjacentMoveUsedTurn: save.adjacentMoveUsedTurn,
        pairedRefundUsedTurn: save.pairedRefundUsedTurn,
        retainedAttackRollId: save.retainedAttackRollId,
        chosenReserve: save.chosenReserve ? { ...save.chosenReserve } : undefined,
        radioRequest: save.radioRequest?.turn === save.turn && save.phase !== 'enemy'
          && ['advance', 'hold', 'support'].includes(save.radioRequest.intent)
          && Number.isInteger(save.radioRequest.goal?.q) && Number.isInteger(save.radioRequest.goal?.r)
          && !mission.data.multiRegion && mission.allies.some(u => u.id === save.radioRequest!.recipient)
          ? { ...save.radioRequest, goal: { ...save.radioRequest.goal } } : undefined,
        phaseDice: save.phaseDice ?? [],
      }
      : {
        miscDone: false,
        playerStep: 'choose' as SavePlayerStep,
        hatchChangedThisTurn: false,
        phaseDice: [] as Array<{ pip: number; used: boolean; type?: 'attack' | 'movement' }>,
      }),
  };
}
