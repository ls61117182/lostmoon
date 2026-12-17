/**
 * 核心数据类型定义 —— 纯 TypeScript，不依赖 Cocos。
 *
 * 命名约定：
 *  - Axial 坐标 (q, r)：内部计算用，方便邻接 / 距离 / 旋转
 *  - Offset 坐标 (col, row)：JSON / 编辑器友好，便于策划阅读
 *  - Direction 0..5：六边形 6 个邻边方向，pointy-top 顺时针从正东开始
 *      0=E, 1=SE, 2=SW, 3=W, 4=NW, 5=NE
 */

// ---------- 坐标 ----------
import type { TurnEndEffectType, ReinforcementSide } from './TurnEndEventDB';
import type { FortificationArtConfig } from './FortificationArt';

export interface RoundEventConfig {
  effectType: TurnEndEffectType;
  reinforcementSide?: ReinforcementSide;
  /** Omitted or 'every' runs every round; otherwise one-based round numbers. */
  turns?: 'every' | number[];
  condition?: 'clear';
}

export interface Axial {
  q: number;
  r: number;
}

export interface Offset {
  col: number;
  row: number;
}

export type Direction = 0 | 1 | 2 | 3 | 4 | 5;

/**
 * Turret/main-gun direction. Values 0..5 keep the historical six hex-axis
 * directions; 6..11 are the six rays halfway between direction n and n+1.
 * Hull facing deliberately remains Direction.
 */
export type FireDirection = Direction | 6 | 7 | 8 | 9 | 10 | 11;

// ---------- 地形 ----------
export type TerrainType =
  | 'road'
  | 'field'
  | 'mud'
  | 'forest'
  | 'water'
  | 'deep_water'
  | 'clear'
  | 'trees'
  | 'beach'
  | 'europe_beach'
  | 'rocky'
  | 'airstrip'
  | 'urban_ground'
  | 'urban_road'
  | 'urban_indestructible'
  | 'urban_destructible'
  | 'urban_rubble';

export type UrbanTileKind = 'ground' | 'road' | 'indestructible' | 'destructible';

export interface Tile {
  pos: Axial;
  terrain: TerrainType;
  /** Absolute terrain height; omitted means 1 for rocky, otherwise 0. Negative values are valid. */
  height?: number;
  /** Impassable height transitions, E, SE, SW, W, NW, NE. Either side may mark an edge. */
  cliffs?: [boolean, boolean, boolean, boolean, boolean, boolean];
  /** Purely visual terrain outside the playable battlefield; units cannot enter. */
  displayOnly?: boolean;
  /** 建筑叠加：非独立地形；坦克可入；视线仅路径中间格阻挡；目标仍 +1 掩护 */
  hasBuilding?: boolean;
  /** 城市格分类；建筑具体美术式样由关卡加载器从同类池中分配。 */
  urbanKind?: UrbanTileKind;
  /** 对应城市美术式样 id；可破坏建筑的 intact/damaged/rubble 共用此 id。 */
  urbanVariant?: string;
  /** 可破坏建筑结构值：2=完整、1=受损、0=废墟。 */
  urbanStructure?: number;
  /** 沿 6 条边是否有树篱（按 Direction 索引） */
  hedges?: [boolean, boolean, boolean, boolean, boolean, boolean];
  /** Pacific breakwater edge flags; same axial 0..5 index as hedges. */
  breakwaters?: [boolean, boolean, boolean, boolean, boolean, boolean];
  /** European concrete seawall; crossing rules match Pacific breakwaters. */
  seawalls?: [boolean, boolean, boolean, boolean, boolean, boolean];
  /** Axial edge states: 0 absent, 1 intact, 2 crushed (no rules effect). */
  barbedWire?: [number, number, number, number, number, number];
  steelHedgehogs?: boolean;
  crater?: boolean;
  /** Static earthwork; infantry occupy it automatically. Does not block sight. */
  fortification?: FortificationArtConfig;
  /**
   * 公路视觉：第 i 位为 true 表示本格与「第 i 向邻格」之间那条格边中点 → 本格心绘有一段道路。
   * 仅对 `terrain==='road'` 或叠桥水域有效；纯视觉字段，不影响移动 / 视线 / 骰子规则。
   * 当且仅当此数组只有 1 位为 true 时，BattleScene 在格心额外绘制圆形道路终点（说明书"道路尽头"图案）。
   * 索引与 `hedges`、`HEX_DIRECTIONS`、`enemyStartFacing` 完全同序（轴向 0..5）。
   */
  roads?: [boolean, boolean, boolean, boolean, boolean, boolean];
  /** Railway overlay, six port flags E,SE,SW,W,NW,NE. Preserves all base-terrain rules. */
  railway?: string;
  /** 援军生成位编号（如说明书的红色数字 1..6） */
  reinforceId?: number;
  /** Reinforcement/support spawn facing for `reinforceId` (`rf` in mission JSON). */
  reinforceFacing?: Direction;
  /** 德军初始位编号（黑色数字 1..6；掷骰出生时全图同编号至多一格） */
  enemyStartId?: number;
  /** 与 `enemyStartId` 同格：该出生点坦克初始朝向（与盘面数字贴近的边一致，0=E…5=NE） */
  enemyStartFacing?: Direction;
  /**
   * 桥梁两端方向（仅水域格 `terrain==='water'` 上有效；GDD §3.2「桥梁」叠加项）：
   * 桥梁本身不是独立地形，叠加在水域格上 → 该格对所有地面单位变为可入，且只能从桥梁两端方向进出；移动 / 攻击 / 杂项的基础骰数与公路相同（见 `effectiveDiceTerrain`），移动力消耗与公路相同（见 `terrainMoveCost`）。
   * 两端方向 `[a, b]` 决定哪两条格边「贯通」：所有地面单位只能从这两个方向之一进入 / 离开本格，其余 4 条边仍视为水面。
   * 关卡 JSON 字段：`TileDef.br = [a, b]`；MissionLoader 强校验「水域基底 + 两个相反方向」。
   */
  bridgeEnds?: [Direction, Direction];
}

/** 是否在水域格上叠加了桥梁（GDD §3.2 桥梁规则的统一判定）。 */
export function tileHasBridge(tile: Tile | undefined | null): boolean {
  return !!tile && tile.terrain === 'water' && !!tile.bridgeEnds;
}

/** Pacific beach hexes do not allow smoke, concealment, or hull-down cover. */
export function tileForbidsSmokeOrConcealment(tile: Tile | undefined | null): boolean {
  return tile?.terrain === 'beach';
}

/** Roads, airstrips, bridges, and Pacific beach hexes forbid concealment. */
export function tileForbidsConcealment(tile: Tile | undefined | null): boolean {
  if (tile?.terrain === 'europe_beach') return !tile.crater;
  return tileForbidsSmokeOrConcealment(tile)
    || tile?.terrain === 'road'
    || tile?.terrain === 'urban_road'
    || tile?.terrain === 'airstrip'
    || tileHasBridge(tile);
}

/** Standing buildings provide cover and block sight; city rubble never does. */
export function tileHasBuilding(tile: Tile | undefined | null): boolean {
  if (!tile || tile.terrain === 'urban_rubble'
    || (tile.urbanKind === 'destructible' && (tile.urbanStructure ?? 2) <= 0)) return false;
  return !!tile.hasBuilding || tile.terrain === 'urban_indestructible'
    || tile.terrain === 'urban_destructible';
}

/**
 * 计算掷骰 / 移动力使用的「等效地形」：
 * - 水域 + 桥梁 → 视为公路（GDD §3.2「骰子规则与公路相同」）；
 * - 其余情况返回基底地形本身。
 *
 * 任何「按地形读骰子基数 / 移动力」的代码（`actionDicePool` / `terrainMoveCost` / tileInspect 面板）必须经过本函数，
 * 才能让"水域+桥梁"既不可入水又不会读到水域那一行 0 颗骰子的死锁配置。
 */
export function effectiveDiceTerrain(tile: Tile | undefined | null): TerrainType {
  if (!tile) return 'field';
  if (tile.terrain === 'europe_beach') return tile.crater ? 'mud' : 'clear';
  if (tileHasBridge(tile)) return 'road';
  if (tile.terrain === 'urban_road') return 'road';
  if (tile.terrain === 'urban_ground') return 'field';
  if (tile.terrain === 'urban_indestructible') return 'forest';
  if (tile.terrain === 'urban_destructible') return 'forest';
  if (tile.terrain === 'urban_rubble') return 'mud';
  return tile.terrain;
}

// ---------- 单位 ----------
export type Faction = 'usa' | 'soviet' | 'german' | 'japanese' | 'neutral';

/**
 * Runtime battle allegiance.  This is deliberately independent from
 * `Faction`: a German vehicle may fight on the local player's side while a
 * second German vehicle fights for the opposition.
 */
export type BattleSideId = 'player' | 'enemy';

/** Who issues orders to a runtime unit. */
export type UnitController = 'local_player' | 'remote_player' | 'ai';

/** 美军与苏军在战斗中属于同一友方阵线，但保留独立阵营身份。 */
export function isFriendlyFaction(faction: Faction | string): boolean {
  return faction === 'usa' || faction === 'soviet'
    || faction === 'american' || faction === 'allied';
}

export type Theater = 'europe' | 'pacific' | 'north_africa' | 'soviet';
export type WeatherType = 'clear' | 'rain' | 'light_snow' | 'heavy_snow' | 'fog';
/** Visual season only. Terrain rules continue to use the original terrain type. */
export type SeasonType = 'spring' | 'summer' | 'autumn' | 'winter';
/** Existing winter missions without this field retain their snowy appearance. */
export type SnowCover = 'none' | 'snow';

export type UnitKind =
  | 'sherman'
  | 'sherman76'
  | 'sherman_jumbo'
  | 'm26_pershing'
  | 't34'
  | 't34_85'
  | 'kv1'
  | 'is2'
  | 'su152'
  | 'tiger'
  | 'tigerking'
  | 'maus'
  | 'panther'
  | 'panzer4'
  | 'panzer4_f'
  | 'stug3'
  | 'sturmtiger'
  | 'jagdtiger'
  | 'jagdpanther'
  | 'elefant'
  | 'panzer3'
  | 'panzer3_m'
  | 'panzer3_m_no_schurzen'
  | 'panzer3_n'
  | 'panzer3_n_schurzen'
  | 'truck'
  | 'infantry'
  | 'german_infantry'
  | 'soviet_infantry'
  | 'type95'
  | 'type97'
  | 'type4'
  | 'at_gun'
  | 'pak38'
  | 'pak43'
  | 'flak88'
  | 'japanese_infantry'
  | 'american_infantry'
  | 'heavy_artillery'
  | 'german_heavy_artillery'
  /**
   * 高级军官（任务 8 起）：与步兵同属「徒步类」单位（size=0、不可朝向、机枪打、不参与坦克 AI），
   * 但在关卡目标上是与 `infantry` **互不替代**的独立 `kind`——避免与回合结束 5–6 spawn 的普通步兵
   * 混淆。视觉上由 `BattleScene` 在所在格绘制红色边框 + 单位身周红色光环，与说明书原图一致。
   */
  | 'officer'
  | 'train_locomotive' | 'train_tender' | 'train_command'
  | 'train_howitzer' | 'train_artillery_flak' | 'train_panzerjaeger';

export type TrainModuleKind = 'locomotive' | 'tender' | 'command' | 'howitzer' | 'artillery_flak' | 'panzerjaeger';
export interface TrainCarState {
  trainId: string;
  order: number;
  module: TrainModuleKind;
  presence: 'pending' | 'outside' | 'present' | 'exited';
  separated: boolean;
  /** Dynamic radio eligibility; command cars supply it to the intact formation. */
  radio: boolean;
  antiAircraftFacing?: FireDirection;
}
export function isTrainKind(kind: UnitKind): boolean { return kind.startsWith('train_'); }
export function isTrainUnit(unit: { kind: UnitKind }): boolean { return isTrainKind(unit.kind); }
export function trainBodyBlocks(unit: Unit): boolean {
  return isTrainUnit(unit) && unit.trainCar?.presence === 'present'
    && (!unit.destroyed || !unit.trainCar.separated);
}
export interface TrainRouteDefinition {
  id: string;
  cells: Offset[];
  loop?: boolean;
  /** Required for an open route; directions must lead outside the map. */
  entryDir?: Direction;
  exitDir?: Direction;
}
export interface ArmoredTrainDefinition {
  id: string;
  routeId: string;
  sideId: BattleSideId;
  faction?: Faction;
  /** First carriage's zero-based route index. Defaults to N-1 for initial formations. */
  headIndex?: number;
  /** End-of-turn entry event; omitted means initially on the map. */
  entryTurn?: number;
  carriages: Array<{ id: string; kind: Extract<UnitKind, `train_${string}`>; turretFacing?: FireDirection; unitLevel?: UnitLevel }>;
}

/**
 * 「徒步类」单位（德国步兵 / 日本步兵 / 军官）共享判定：
 * - 大多数地方原本写 `kind === 'infantry'`（机枪目标 / 相邻齐射 / 渲染分支 / AI 排除等），
 *   引入 `officer` 后这些判定都应改用本 helper，否则官官就会被坦克类逻辑误处理；
 * - **唯一例外**：`infantry_spawn` 事件 spawn 出来的单位 kind 始终为 `'infantry'`（不会复活军官），
 *   `Objective.allEnemiesOfKindDestroyed(mission, 'officer')` 等按 kind 精确判定的位置不应换成本 helper。
 */
export function isFootKind(kind: UnitKind): boolean {
  return kind === 'infantry'
    || kind === 'german_infantry'
    || kind === 'soviet_infantry'
    || kind === 'officer'
    || kind === 'japanese_infantry'
    || kind === 'american_infantry';
}

export function isFootUnit(u: { kind: UnitKind }): boolean {
  return isFootKind(u.kind);
}

export function isHeavyArtilleryUnit(u: { kind: UnitKind }): boolean {
  return u.kind === 'heavy_artillery' || u.kind === 'german_heavy_artillery';
}

export type ATGunCrewKind = Extract<
  UnitKind,
  'infantry' | 'german_infantry' | 'soviet_infantry' | 'japanese_infantry' | 'american_infantry'
>;

export function infantryKindForFaction(faction: Faction): ATGunCrewKind {
  switch (faction) {
    case 'usa': return 'american_infantry';
    case 'soviet': return 'soviet_infantry';
    case 'german': return 'german_infantry';
    case 'japanese': return 'japanese_infantry';
    default: return 'infantry';
  }
}

/**
 * 所有牵引式反坦克炮的统一类别入口。
 *
 * 新炮种只需在这里登记一次；操炮组、遗弃/接管、整炮转向、碾压、伤亡、
 * 等级与存档等规则均通过本 helper 判定，不应再按某个具体炮种 ID 分支。
 */
const ANTI_TANK_GUN_KINDS: ReadonlySet<UnitKind> = new Set<UnitKind>([
  'at_gun',
  'pak38',
  'pak43',
  'flak88',
]);

export function isAntiTankGunKind(kind: UnitKind): boolean {
  return ANTI_TANK_GUN_KINDS.has(kind);
}

/** Permanently emplaced gun: movement and base rotation cannot be repaired/unlocked. */
export function isImmobileGunUnit(u: Pick<Unit, 'kind'>): boolean {
  return u.kind === 'flak88' || isHeavyArtilleryUnit(u);
}

export function isAntiTankGunUnit(u: Pick<Unit, 'kind'>): boolean {
  return isAntiTankGunKind(u.kind);
}

/** Hardcore AT guns are operational only while their three-man crew is alive. */
export function isControlledATGun(u: Pick<Unit, 'kind' | 'destroyed' | 'atGunCrewAlive'>): boolean {
  return isAntiTankGunKind(u.kind) && !u.destroyed && u.atGunCrewAlive === true;
}

/** An abandoned gun remains on the map, but has no faction, vision, AI, or objective weight. */
export function isAbandonedATGun(u: Pick<Unit, 'kind' | 'destroyed' | 'atGunCrewAlive'>): boolean {
  return isAntiTankGunKind(u.kind) && !u.destroyed && u.atGunCrewAlive === false;
}

export function isAttachedATGunCrew(u: Pick<Unit, 'attachedToATGunId'>): boolean {
  return typeof u.attachedToATGunId === 'string' && u.attachedToATGunId.length > 0;
}

export function isTankKind(kind: UnitKind): boolean {
  return kind === 'sherman'
    || kind === 'sherman76'
    || kind === 'sherman_jumbo'
    || kind === 'm26_pershing'
    || kind === 't34'
    || kind === 't34_85'
    || kind === 'kv1'
    || kind === 'is2'
    || kind === 'su152'
    || kind === 'tiger'
    || kind === 'tigerking'
    || kind === 'maus'
    || kind === 'panther'
    || kind === 'panzer4'
    || kind === 'panzer4_f'
    || kind === 'stug3'
    || kind === 'sturmtiger'
    || kind === 'jagdtiger'
    || kind === 'jagdpanther'
    || kind === 'elefant'
    || kind === 'panzer3'
    || kind === 'panzer3_m'
    || kind === 'panzer3_m_no_schurzen'
    || kind === 'panzer3_n'
    || kind === 'panzer3_n_schurzen'
    || kind === 'type95'
    || kind === 'type97'
    || kind === 'type4';
}

export function isTankUnit(u: { kind: UnitKind }): boolean {
  return isTankKind(u.kind);
}

export type VisionType = 'turreted' | 'fixed' | 'infantry';
export interface EnemyTankActionTableIds {
  attack: string;
  move: string;
  misc: string;
}

export interface UnitStats {
  /** The persisted position is the front hex; absent means one hex. */
  footprintLength?: 1 | 2;
  turretCell?: 'front' | 'rear';
  faction: Faction;          // 阵营
  size: number;            // 命中难度：数值越高，命中所需点数越高
  armorFront: number;      // 前装甲
  armorFrontSide: number;  // 前侧装甲
  armorRearSide: number;   // 后侧装甲
  armorRear: number;       // 后装甲
  /** 炮盾附加装甲；仅硬核模式下、来袭方向位于炮塔朝向 +/-30 度时计入。 */
  gunMantletArmor?: number;
  penetration: number;     // 穿甲值
  highExplosivePower: number; // 高爆威力；仅硬核模式 HE 结算使用
  /** 重炮碉堡正面±30°射击孔精确命中的 size 替代值；未配置时按 10。 */
  shootingPortHitThreshold?: number;
  effectiveRange: number;  // 有效射程；超出后每格使本次攻击穿甲值 -1
  /** Maximum turret traverse per action, in 30-degree steps (0..6). */
  turretTraverseSpeed: number;
  /** 硬核模式基础移动骰数；非坦克单位配置为 0。 */
  mobility: number;
  usCasualtyDice: number;
  moveSound: string;        // resources 下无扩展名音效路径；空字符串不播放
  attackSound: string;      // resources 下无扩展名音效路径；空字符串不播放
  commanderSpritePath?: string; // 车长打开舱盖时使用的 resources SpriteFrame 路径；空字符串或未配置表示不显示
  infantryTankCoordination: number; // 给同格步兵提供的步坦协同命中修正；0 表示不提供
  visionType: VisionType;   // 炮塔视野 / 车体正面视野 / 步兵环形视野
  damageTargetClass?: string; // 受击目标类别；硬核模式下直接读取 damage_table.csv 的 targetClass
  actionTable?: EnemyTankActionTableIds; // 硬核敌坦按 attack/move/misc 骰类型选择的行动子表
  /** 车长开舱时的环形观察距离；运行时可由车长观察装备等效果修改。 */
  visionRange: number;
  /** 炮手沿主炮方向的直线观察距离；独立于车长与车内视野。 */
  gunnerVisionRange?: number;
  /** 关舱时的车内环形观察距离；默认 1 格。 */
  interiorVisionRange?: number;
  hasRadio: boolean;         // 是否装备无线电；运行时 radioDamaged=true 表示损坏
  crewMembers: CrewSlot[];   // 实际乘员：1车长 2炮手 3装填手 4驾驶员 5机电员 6第二装填手
  firepower?: number;       // 基础火力值（整数，可为负）；缺省2，合计修正后再取下限
  reloadDifficulty?: number; // 硬核装填难度及装填进度上限，默认1
  crewRoleAssignments?: Partial<Record<keyof ShermanCrew, CrewSlot[]>>;
}

/** 非玩家单位等级；玩家控制坦克不使用整车等级。 */
export type UnitLevel = 'recruit' | 'veteran' | 'elite';

/** 硬核模式主炮弹种。经典模式继续只使用 loaded。 */
export type ShellType = 'ap' | 'he' | 'hvap' | 'smoke';

/** 玩家坦克实际乘员的独立等级。非玩家坦克通过单位等级即时继承，不单独配置。 */
export interface CrewLevels {
  commander: UnitLevel;
  loader: UnitLevel;
  gunner: UnitLevel;
  driver: UnitLevel;
  coDriver: UnitLevel;
  secondLoader?: UnitLevel;
}

/** 可配置在任一乘员槽位上的技能；只有该乘员存活时技能才生效。 */
export type CrewSkillId = 'calm' | 'ambush_master' | 'open_hatch_observation' | 'use_smoke_grenade';
export type CrewSkills = Partial<Record<keyof ShermanCrew, CrewSkillId[]>>;

/** 玩家车辆默认车长开舱观察范围；后续天气等系统可修改 Unit.visionRange。 */
export const DEFAULT_VISION_RANGE = 4;
export const DEFAULT_GUNNER_VISION_RANGE = 4;
export const DEFAULT_INTERIOR_VISION_RANGE = 1;

/** Persistent visual state; offsets use the same hex-radius units as wreckPose. */
export interface WreckWaterState {
  fraction: number;
  contactX: number;
  contactY: number;
  sink?: {
    elapsed: number;
    /** Water rings outlive the hull; older saves resume from elapsed. */
    rippleElapsed?: number;
    startX: number;
    startY: number;
    startAngle: number;
    slideX: number;
    slideY: number;
    turn: number;
  };
}

export interface Unit {
  trainCar?: TrainCarState;
  id: string;
  kind: UnitKind;
  faction: Faction;
  /** Scenario allegiance; never infer this from faction. */
  sideId?: BattleSideId;
  /** Input authority; independent from allegiance and vehicle kind. */
  controller?: UnitController;
  pos: Axial;
  /** 步兵无朝向时为 null */
  facing: Direction | null;
  /** Independent turret direction; defaults to facing for turreted vehicles. */
  turretFacing?: FireDirection;
  /** Direction occupied immediately before the latest turret turn; used to break symmetric sight-path ties. */
  previousTurretFacing?: FireDirection;
  /** Player-selected flank for the current diagonal gunner sight path. */
  diagonalGunnerSidePreference?: FireDirection;
  /** Visual-only aim point for flank attacks; rules continue to use turretFacing. */
  turretVisualTarget?: Axial;
  /** Hardcore: target acquired by a main-gun hit, valid for the next attack this turn. */
  lockedFireTargetId?: string;
  stats: UnitStats;
  /** 非玩家单位等级；旧存档或缺省值按 recruit 处理。 */
  unitLevel?: UnitLevel;
  /** 反坦克炮本身无等级；该字段记录当前操炮步兵的等级。 */
  atGunCrewLevel?: UnitLevel;
  /** 玩家坦克独立乘员等级；非玩家坦克应通过 crewLevelFor() 继承 unitLevel。 */
  crewLevels?: CrewLevels;
  /** 各乘员拥有的技能；非玩家坦克也可由关卡配置。 */
  crewSkills?: CrewSkills;
  /** Legacy save field from the former first-shot ambush rule. */
  ambushAttackedSinceTurnEnd?: boolean;
  /** Legacy save field from the former first-shot ambush rule. */
  ambushObscuredSinceTurnEnd?: boolean;
  /** Explicit ambush stance, active until triggered, interrupted, or the next own action. */
  ambushReadyThisTurn?: boolean;
  /** Monotonic activation order, used when multiple ambushers can react to one move. */
  ambushEnteredOrder?: number;
  /** Legacy save field from the former first-shot ambush rule. */
  ambushActedThisTurn?: boolean;
  // 状态
  damaged?: boolean;        // 非主角坦克（敌方坦克 / 友方谢尔曼）的受损状态；视觉固定等同着火等级 2
  destroyed?: boolean;      // 摧毁。被摧毁后单位不再行动，且不阻塞移动（视作残骸）
  /** Visual wreck displacement in hex-radius units (map-local X/Y), rotation in radians. */
  wreckPose?: { x: number; y: number; angle: number };
  wreckWater?: WreckWaterState;
  fireLevel?: number;       // 着火程度；重炮碉堡再次起火时直接摧毁
  turretDamaged?: boolean;  // 炮塔受损
  paralyzed?: boolean;
  /** Persistent loose-track placement: fraction measured from the hull front. */
  trackDamage?: { side: 'left' | 'right'; position: number };      // 痛痪
  hidden?: boolean;         // 隐蔽
  smoked?: boolean;         // 有烟雾掩护
  /** Hardcore: the infantry must forfeit its next complete action, then this flag clears. */
  suppressed?: boolean;
  loaded?: boolean;         // 主炮已装填
  loadedShell?: ShellType | null; // 硬核模式已装填弹种；null 表示未装填
  reloadProgress?: number; // 硬核装填进度；换弹种清零，发射后清零
  /** Campaign HVAP rounds remaining in the ready supply. */
  hvapAmmoRemaining?: number;
  smokeAmmoRemaining?: number;
  hatchOpen?: boolean;      // 车长打开舱盖
  /** 当前车长开舱观察范围；可受车长装备、天气等效果修改。 */
  visionRange?: number;
  /** 当前炮手直线观察范围；只受炮手专用效果修改。 */
  gunnerVisionRange?: number;
  /** 当前车内环形观察范围；只受车内/车长观察装备修改。 */
  interiorVisionRange?: number;
  radioDamaged?: boolean;   // 无线电损坏；缺省 false 即完好
  crew?: ShermanCrew;       // 坦克实际乘员；非坦克无乘员
  /** 当前加载实例已应用的硬核战役强化；用于防止刷新时重复叠加永久数值。 */
  campaignUpgradeIds?: string[];
  /** 被击穿后忽略“摧毁”伤害结果，但不重新查找其它结果。 */
  ignoreDestroyedDamage?: boolean;
  /** 被击穿后忽略“乘员阵亡”伤害结果，但不重新查找其它结果。 */
  ignoreCrewCheckDamage?: boolean;
  /** Campaign mine roller: all road/clear mine event damage is ignored. */
  campaignMineDamageImmune?: boolean;
  /** Campaign camouflage net: hidden unit cannot be targeted beyond range 2. */
  campaignHiddenLongRangeUntargetable?: boolean;
  /** Campaign reinforced transmission: turn-end mechanical failure is ignored. */
  campaignMechanicalFailureImmune?: boolean;
  /** One-shot per-segment protection against a paralyzed result from applyAttack. */
  campaignParalyzedProtectionAvailable?: boolean;
  /** One-shot per-segment protection against doubles/sniper commander death. */
  campaignCommanderShieldAvailable?: boolean;
  /** Hardcore AT gun: whether its three-man operator group is alive and controlling it. */
  atGunCrewAlive?: boolean;
  /** Infantry visuals used by the AT-gun operator group. */
  atGunCrewKind?: ATGunCrewKind;
  /** Target-size value inherited from the controlling infantry profile. */
  atGunCrewTargetSize?: number;
  /** Increments on every recapture so each operator group's blood decals are unique. */
  atGunCrewGeneration?: number;
  /** Runtime id of an infantry unit that captured this gun; omitted for scenario-start crews. */
  atGunControllerUnitId?: string;
  /** Infantry folded into an AT-gun composite unit after entering an abandoned gun's hex. */
  attachedToATGunId?: string;
  /** Exterior tank rider; retains its own identity and remains exposed to enemy fire. */
  mountedOnUnitId?: string;
  /** Vehicle side with two exterior riders; chosen once per boarding. */
  mountedDoubleSide?: 'left' | 'right';
}

export function battleSideIdOf(unit: Pick<Unit, 'sideId' | 'faction'>): BattleSideId {
  // Fallback is exclusively for v10 saves and legacy test/authored objects.
  // MissionLoader assigns sideId to every new runtime unit.
  return unit.sideId ?? (isFriendlyFaction(unit.faction) ? 'player' : 'enemy');
}

export function isSameSide(
  a: Pick<Unit, 'sideId' | 'faction'>,
  b: Pick<Unit, 'sideId' | 'faction'>,
): boolean {
  return battleSideIdOf(a) === battleSideIdOf(b);
}

export function isHostile(
  a: Pick<Unit, 'sideId' | 'faction'>,
  b: Pick<Unit, 'sideId' | 'faction'>,
): boolean {
  return battleSideIdOf(a) !== battleSideIdOf(b);
}

export function isPlayerControlled(unit: Pick<Unit, 'controller' | 'id'>): boolean {
  return unit.controller === 'local_player'
    || (unit.controller === undefined && unit.id === 'sherman_player');
}

// ---------- 谢尔曼乘员 ----------
/** 1=车长, 2=炮手, 3=装填手, 4=驾驶员, 5=副驾驶 */
export type CrewSlot = 1 | 2 | 3 | 4 | 5 | 6;

export interface ShermanCrew {
  commander: boolean;   // 1
  loader: boolean;      // 3
  gunner: boolean;      // 2
  driver: boolean;      // 4
  coDriver: boolean;    // 5
  secondLoader?: boolean; // 6
}

export const CREW_SLOT_ROLES = ['commander', 'gunner', 'loader', 'driver', 'coDriver', 'secondLoader'] as const;

/** Physical people are stored separately from the duties they can perform. */
export function createTankCrew(stats: UnitStats, saved?: Partial<ShermanCrew>): ShermanCrew {
  const crew: ShermanCrew = { commander: false, gunner: false, loader: false, driver: false, coDriver: false };
  for (const slot of stats.crewMembers ?? [1, 2, 3, 4, 5] as CrewSlot[]) {
    const role = CREW_SLOT_ROLES[slot - 1];
    crew[role] = saved?.[role] ?? true;
  }
  return crew;
}

export function crewRoleAlive(unit: Unit, role: keyof ShermanCrew): boolean {
  const owners = unit.stats.crewRoleAssignments?.[role];
  if (owners) return owners.some(slot => unit.crew?.[CREW_SLOT_ROLES[slot - 1]] !== false);
  const slot = CREW_SLOT_ROLES.indexOf(role) + 1;
  return (unit.stats.crewMembers ?? [1, 2, 3, 4, 5]).includes(slot as CrewSlot) && unit.crew?.[role] !== false;
}

export function effectiveTankCrew(unit: Unit): ShermanCrew {
  return { commander: crewRoleAlive(unit, 'commander'), gunner: crewRoleAlive(unit, 'gunner'),
    loader: crewRoleAlive(unit, 'loader'), driver: crewRoleAlive(unit, 'driver'), coDriver: crewRoleAlive(unit, 'coDriver') };
}

/** A tank with no surviving crew remains on the map as an abandoned vehicle. */
export function hasLivingTankCrew(u: Pick<Unit, 'kind' | 'crew'>): boolean {
  if (!isTankKind(u.kind) || !u.crew) return false;
  return u.crew.commander
    || u.crew.loader
    || u.crew.gunner
    || u.crew.driver
    || u.crew.coDriver
    || u.crew.secondLoader === true;
}

export function isAbandonedTank(u: Pick<Unit, 'kind' | 'crew' | 'destroyed'>): boolean {
  return isTankKind(u.kind) && !u.destroyed && !hasLivingTankCrew(u);
}

/** Keep the crew-loss state transition consistent for player and AI tanks. */
export function neutralizeUncrewedTank(u: Unit): boolean {
  if (!isAbandonedTank(u)) return false;
  u.faction = 'neutral';
  u.hatchOpen = false;
  u.visionRange = 0;
  return true;
}

export function restoreFullTankCrew(u: Unit): void {
  if (!isTankKind(u.kind)) return;
  u.crew = createTankCrew(u.stats);
}

// ---------- 任务 ----------
export type ObjectiveType =
  | 'area'
  | 'destroy_train' | 'destroy_train_carriage'
  | 'destroy_all_enemies'   // 击毁所有当前存活敌军单位（含增援）
  | 'destroy_kind'          // 摧毁某种单位
  | 'destroy_kind_evac'     // 先歼指定种类（`kind` 或 `kinds`）再撤离；若二者皆省略则仅撤离（驶出地图即胜）
  | 'exit_from_edge'        // 从某方向移出地图
  | 'destroy_truck';        // 旧格式兼容：摧毁卡车后撤离；缺省撤离点为 {7,2}、方向 0

export interface AreaGoal {
  kind: 'reach' | 'capture' | 'hold' | 'protect' | 'escort' | 'survive' | 'loss_limit' | 'finish_by'
    | 'destroy_unit' | 'destroy_kind' | 'destroy_all_enemies' | 'destroy_train' | 'destroy_train_carriage' | 'evac';
  /** Initial placement index, independent of runtime array order. */
  unitIndex?: number;
  unitKind?: UnitKind;
  count?: number;
  trainId?: string;
  carriageId?: string;
  exitDir?: Direction;
  at: Offset;
  radius: number;
  /** Inclusive absolute turn. Omitted for an open-ended objective. */
  deadline?: number;
  /** Required duration, counted from activation rather than from battle start. */
  rounds: number;
  allowAllies: boolean;
}

export interface AreaBonus extends AreaGoal {
  stars: number;
  /** Absent for an ordinary objective. One optional slot may open on a later player turn. */
  offerTurn?: number;
}

export interface AreaPlan {
  main: AreaGoal;
  second?: AreaGoal;
  mode?: 'all' | 'any' | 'then';
  optional: AreaBonus[];
  settlement: 'immediate' | 'choice';
  /** Index in the mission's original ally placements. */
  protectAlly?: number;
}

export interface MissionObjective {
  type: ObjectiveType;
  area?: AreaPlan;
  trainId?: string;
  carriageId?: string;
  /** Optional cumulative destroyed-unit requirement, rather than all units of a kind. */
  count?: number;
  /** destroy_kind / destroy_kind_evac 用 */
  kind?: UnitKind;
  /**
   * destroy_kind_evac 专用：须将所列 **每一种** kind 的敌方单位全部击毁后，才允许撤离结算。
   * 与 `kind` 二选一——若 `kinds` 非空则优先用 `kinds`，忽略单独的 `kind`（典型：任务 9「歼灭全部德军坦克」= 虎式 + IV 号，步兵不计入）。
  */
  kinds?: UnitKind[];
  /** destroy_kind_evac: all currently alive enemies, including reinforcements, must be destroyed before evac. */
  destroyAllEnemiesBeforeEvac?: boolean;
  /** exit_from_edge 用：箭头方向（Direction） */
  exitDirection?: Direction;
  /** destroy_kind_evac / 旧 destroy_truck：撤离六角格（offset）；谢尔曼在此格且目标格无地形时，沿 evacExitDir 前进或反向后退离场 */
  evacAt?: Offset;
  /** destroy_kind_evac / 旧 destroy_truck：驶出地图的六向（0=E … 5=NE），须与「前进」或「后退」的位移方向一致 */
  evacExitDir?: Direction;
}

/** Resolve the hardcore chamber state, using `loaded` only for legacy data without a shell field. */
export function resolvedLoadedShell(unit: Pick<Unit, 'loaded' | 'loadedShell'>): ShellType | null {
  return unit.loadedShell !== undefined ? unit.loadedShell : unit.loaded === true ? 'ap' : null;
}

/** The configured number of loading actions required in Hardcore mode. */
export function reloadDifficulty(unit: { stats?: Pick<UnitStats, 'reloadDifficulty'> }): number {
  return Math.max(1, Math.floor(unit.stats?.reloadDifficulty ?? 1));
}

/** Fresh battlefield entrants need one more loading action, with AP winning ties. */
export function initialMainGunLoadingState(stats: Pick<UnitStats, 'reloadDifficulty' | 'penetration' | 'highExplosivePower'>): Pick<Unit, 'loaded' | 'loadedShell' | 'reloadProgress'> {
  return {
    loaded: false,
    loadedShell: stats.highExplosivePower > stats.penetration ? 'he' : 'ap',
    reloadProgress: reloadDifficulty({ stats }) - 1,
  };
}

export function mainGunReloadProgress(unit: Pick<Unit, 'loaded' | 'loadedShell' | 'reloadProgress'> & { stats?: Pick<UnitStats, 'reloadDifficulty'> }): number {
  const legacy = resolvedLoadedShell(unit) !== null;
  return Math.min(reloadDifficulty(unit), Math.max(0, Math.floor(unit.reloadProgress ?? (legacy ? reloadDifficulty(unit) : 0))));
}

/** AI loading has no shell selection; ammunition is chosen only when firing. */
export function reloadAIMainGun(unit: Unit): boolean {
  unit.reloadProgress = Math.min(reloadDifficulty(unit), mainGunReloadProgress(unit) + 1);
  unit.loaded = unit.reloadProgress === reloadDifficulty(unit);
  return unit.loaded;
}

export function isMainGunLoaded(unit: Pick<Unit, 'loaded' | 'loadedShell' | 'reloadProgress'> & { stats?: Pick<UnitStats, 'reloadDifficulty'> }, hardcore: boolean): boolean {
  return hardcore ? mainGunReloadProgress(unit) === reloadDifficulty(unit) : unit.loaded === true;
}

export interface UnitPlacement {
  kind: UnitKind;
  faction?: Faction;
  /** 非玩家单位等级；缺省为 recruit。 */
  unitLevel?: UnitLevel;
  /** 反坦克炮的操炮步兵等级；所有 isAntiTankGunKind 单位使用，缺省为 recruit。 */
  atGunCrewLevel?: UnitLevel;
  /** 玩家坦克各乘员独立等级；各槽位缺省为 recruit。非玩家单位忽略此字段。 */
  crewLevels?: Partial<CrewLevels>;
  /** 坦克乘员技能；键为乘员岗位，值为该乘员的技能列表。 */
  crewSkills?: CrewSkills;
  /** Offset 坐标；若关卡 `enemyStartByDice` 则可省略（步兵→rid 链，坦克等→eid 链）；谢尔曼在 `shermanStartByDice` 时亦可省略 */
  at?: Offset;
  /** 与 `at` 同：谢尔曼在 `shermanStartByDice` 时由格上 `ef` 写入 */
  facing?: Direction;
  /** Optional initial turret direction; defaults to facing. */
  turretFacing?: FireDirection;
  /** 已废弃：掷骰出生见关卡 `enemyStartByDice` 与格上 `rid`（步兵）/ `eid`（坦克等） */
  startId?: number;
  /** enemyStartByDice 下非步兵单位可选：只从这些 eid 黑格中随机开局。 */
  startEids?: number[];
  /** enemyStartByDice 下可选：从这些 rid 援军/蓝编号格中随机开局。 */
  startRids?: number[];
  /** 任务 6 等：单位以**初始瘫痪**入场（放置「瘫痪」标记）；与回合结束 `mechanical_failure` 同义，由 `MissionLoader` 写入 `unit.paralyzed = true`。 */
  paralyzed?: boolean;
  /** Persistent loose-track placement: fraction measured from the hull front. */
  trackDamage?: { side: 'left' | 'right'; position: number };
  /** 谢尔曼专用：乘员存活；键缺省视为 `true`（存活），显式 `false` 表示该槽位开局阵亡 */
  crew?: Partial<ShermanCrew>;
  /** 谢尔曼专用：着火程度；缺省 0 */
  fireLevel?: number;
  /** 谢尔曼专用：炮塔受损 */
  turretDamaged?: boolean;
  /** 谢尔曼专用：舱盖开启 */
  hatchOpen?: boolean;
  /** 谢尔曼专用：初始视野范围；缺省为 DEFAULT_VISION_RANGE (4) */
  visionRange?: number;
  /** 初始炮手直线视野范围；缺省为单位表 gunnerVisionRange。 */
  gunnerVisionRange?: number;
  /** 初始车内环形视野范围；缺省为单位表 interiorVisionRange。 */
  interiorVisionRange?: number;
  /** 谢尔曼专用：主炮是否已装填；缺省 false（未装填） */
  loaded?: boolean;
  /** 硬核模式初始弹种；旧关卡仅 loaded=true 时迁移为 AP。 */
  loadedShell?: ShellType | null;
  reloadProgress?: number;
  /** 战役强化提供的 HVAP 剩余弹数。 */
  hvapAmmoRemaining?: number;
  smokeAmmoRemaining?: number;
}

/** Mission-wide paint for German tanks; omitted settings retain the original grey assets. */
export type GermanTankCamouflage = 'grey' | 'late_war';

export interface MissionData {
  fixedSeed?: number;
  trainRoutes?: TrainRouteDefinition[];
  trains?: ArmoredTrainDefinition[];
  id: string;
  /** Simultaneous regions on a single continuous hex grid. */
  multiRegion?: MultiRegionConfig;
  name: string;
  description: string;
  theater?: Theater;
  /** Visual season for European terrain. Omitted missions use summer. */
  season?: SeasonType;
  /** Ground cover, independent of falling snow/weather; winter defaults to snow for legacy missions. */
  snowCover?: SnowCover;
  /** Applies to every German tank, including allies, the player, reinforcements and wrecks. */
  germanTankCamouflage?: GermanTankCamouflage;
  /** Fixed weather for the mission. Omitted missions use clear weather. */
  weather?: WeatherType;
  /** Draw once at mission start; repeated entries increase that weather's probability. */
  weatherPool?: WeatherType[];
  /** Battlefield view rotation in degrees counterclockwise; omitted means 0. Does not change map coordinates or facing. */
  cameraRotation?: 0 | 90;
  /** Guaranteed end-of-round events; omitted means skip this phase. */
  roundEvents?: RoundEventConfig[];
  /** 地图列数 / 行数（offset） */
  cols: number;
  rows: number;
  /** 地形矩阵：tiles[row][col]；null 表示该 offset 位置没有地图格。 */
  tiles: Array<Array<TileDef | null>>;
  /** odd-r 首行奇偶基准；编辑器向地图上方扩展时切换，确保旧格子的几何关系不变。 */
  rowParityOffset?: 0 | 1;
  /** @deprecated 旧自定义关卡兼容字段；战斗地图现按有效格范围自动缩放。 */
  allowMapPan?: boolean;
  /** 玩家主角坦克初始放置。新关卡使用此字段。 */
  playerTank?: UnitPlacement;
  /** @deprecated 旧关卡兼容字段；加载时归一化为 playerTank。 */
  sherman?: UnitPlacement;
  /** 玩家阵营 AI 队友；玩家不可直接控制 */
  allies?: UnitPlacement[];
  /** 德军初始放置 */
  enemies: UnitPlacement[];
  /**
   * 为 true 时：无 `at` 的单位开局掷 1d6，按编号 1..6 链式占位——步兵用格子 `rid`，坦克等非步兵用 `eid`
   * （见 GDD / MissionLoader）；此时 `enemies[].at` / `facing` 可省略。
   */
  enemyStartByDice?: boolean;
  /**
   * 仅影响**开局** `enemyStartByDice` 的坦克链式占位：掷 1d6 后只在 **eid 1..此值** 上轮换尝试（默认 6）。
   * 任务 12 填 **4** 时虎式与两辆 III 号仅占 1～4 号黑格；**eid 5、6** 仍可存在于地图上供 `panzer3_spawn` 等回合结束事件使用。
   */
  enemyDiceEidMax?: number;
  /**
   * 任务 11 等：谢尔曼开局亦掷 1d6，在 **eid 1..6 黑格**链式择空位（与德军坦克共用同一套 eid 表、不重掷）。
   * 为 true 时须同时 `enemyStartByDice: true`，且地图上须有互不重复的 eid 1..6；`sherman` 可省略 **`at` 与 `facing`**（由掷骰写入格上 `ef`）。
   */
  shermanStartByDice?: boolean;
  /** 胜负条件 */
  objective: MissionObjective;
  /** Pacific: US casualty defeat threshold. Omit or set <=0 to disable. */
  usCasualtyLimit?: number;
  /** 使用的行动表 / AI 表 / 事件表 ID（默认 'standard'） */
  actionTableId?: string;
  aiTableId?: string;
  eventTableId?: string;
  /**
   * 任务 5 等：德军卡车沿 `t: "r"` 公路推进的格序（offset col,row），须两两相邻且均为公路。
   * 首格为卡车初始格，与 `enemies` 中 `kind: "truck"` 的 `at` 一致；回合结束 6–9 行效果 `german_truck_move` 会沿此表推进。
   * **末格**可加 `exitDir`：卡车在末格继续推进时，沿该方向再走一格驶离地图（替代原本读取 `truck.facing`）；
   * 仅最后一格的 `exitDir` 会被使用，中间格上写了也会被忽略。
   */
  truckPath?: TruckPathEntry[];
}

export interface MultiRegionDefinition {
  id: string;
  center: Axial;
  /** Global axial keys; every playable tile belongs to exactly one region. */
  tileKeys: string[];
  enemyBudget: number;
  friendlySpawnKeys: string[];
  enemySpawnKeys: string[];
  events?: Array<{ min: number; max: number; side: 'player' | 'enemy'; kind: UnitKind; airborne?: boolean }>;
}

export interface MultiRegionConfig {
  version: 1;
  seed: number;
  regions: MultiRegionDefinition[];
  reinforcementLimit: number;
  /** Positive, shared cost scale for initial budgets and minimap intelligence. */
  powerCosts: Partial<Record<UnitKind, number>>;
}

export interface MultiRegionIntel {
  id: string;
  state: 'empty' | 'friendly' | 'enemy' | 'contested';
  friendlyPower: number;
  enemyPower: number | null;
}

export interface MultiRegionState {
  intelTurn: number;
  intel: MultiRegionIntel[];
  supportTargets: Record<string, string>;
  seenDestroyedIds: string[];
  localVictory: boolean;
}

/**
 * `truckPath` 的格条目：可写为 `Offset` 形式 `{ col, row }`；
 * **仅最后一格**可附加 `exitDir`（六向 0=E…5=NE），用于强制卡车从该格沿此方向驶出地图。
 */
export interface TruckPathEntry extends Offset {
  /** 仅末格生效：卡车从该格沿此方向再走 1 格驶出地图（必越界 → 触发 `truckEscapeDefeat` 判负）。 */
  exitDir?: Direction;
}

export interface TileDef {
  /** Absolute terrain height, default 1 for H, otherwise 0; finite negative values are allowed. */
  height?: number;
  /** Impassable slopes: six 0/1 flags, E, SE, SW, W, NW, NE. Equal heights ignore these flags. */
  cliff?: string;
  /**
   * 基底地形简写：r=公路 f=田地 m=泥地 F=林地 w=水域。
   * 旧版 `b` 表示「整格为建筑」已废弃，见 MissionLoader 会转为 f+建筑。
   */
  t: 'r' | 'f' | 'm' | 'F' | 'w' | 'b' | 'c' | 'T' | 'B' | 'H' | 'dw' | 'a'
    | 'u' | 'ur' | 'ui' | 'ud' | 'eb' | 'esw';
  /**
   * 建筑叠加在基底上：`1` 表示有建筑（坦克可进入；命中+1；视线仅路径「中间格」阻挡）。
   * 田/泥+建筑在任务表述上为「农场」，公路+建筑为「村庄」。
   */
  bd?: 1;
  /**
   * 树篱：6 位，仅 `0`/`1`；**第 i 位**与 `HexGrid.HEX_DIRECTIONS[i]` 同义（0=E, 顺时针 1=SE … 5=NE）：
   * 为 `1` 表示本格与**第 i 向邻格**之间那条格边外缘有树篱，与 `HexGrid.hedgeFlagsFromMapJson` 一致。
   */
  h?: string;
  /** Pacific breakwater edge flags: 6 chars, same axial index as h. */
  bw?: string;
  /** Concrete seawall edges, six 0/1 characters in axial direction order. */
  sw?: string;
  /** Barbed wire edges, six 0/1/2 characters: absent/intact/damaged. */
  wire?: string;
  /** Sand overlays; permitted only on European beach (eb). */
  sh?: 1;
  cr?: 1;
  /**
   * 公路绘制方向：6 位 `0/1`，与 `h` 共享轴向索引（0=E, 顺时针 1=SE … 5=NE）。
   * `1` 表示本格内沿"第 i 向邻边中点 → 格心"绘制一段道路条带。仅 `t==='r'` 或水域+桥梁允许配置（其它基底 MissionLoader 抛错）。
   * 当数组中只有 1 位为 `1` 时，BattleScene 会在格心额外绘制圆形"道路尽头"图案；`0` 个或 ≥2 个不画圆。
   * 纯视觉字段，不影响移动 / 视线 / 骰子；缺省时本格不绘制道路条带（视觉退化为整格平涂的公路色）。
   */
  rd?: string;
  /** Railway overlay on f/r/m; road-compatible six port flags. Train rules are deferred. */
  rl?: string;
  /** Earthwork overlay, connections in road rd order E,SE,SW,W,NW,NE. */
  fort?: FortificationArtConfig;
  /** 援军编号 1..6（红格；掷骰放置步兵时用，全图不重复） */
  rid?: number;
  /** `rid` support spawn facing; same 0..5 direction index as `ef`. */
  rf?: number;
  /** 敌方坦克起始编号 1..6（黑格；掷骰放置坦克等非步兵时用，全图不重复） */
  eid?: number;
  /**
   * 与 `eid` 同格：该格上掷骰/增援出生的坦克的**初始 facing**，与 `h` **共用轴向索引**：
   * i∈0..5 与 `h[i]`、`HEX_DIRECTIONS[i]` 一致（0=E, …, 5=NE）。树篱**绘制**在 `BattleScene` 中经 `HEDGE_DRAW_EDGE_BY_AXIAL` 再映到 `drawHedgeEdge` 的几何边号。
   */
  ef?: number;
  /**
   * 桥梁两端方向 `[a, b]`（GDD §3.2 桥梁；运行时归一为 `Tile.bridgeEnds`）：
   * - **仅水域格** (`t === "w"`) 允许配置；其他基底基为非法，MissionLoader 抛错；
   * - `a`、`b` 须为 0..5 整数（0=E, 1=SE, 2=SW, 3=W, 4=NW, 5=NE）且必须互为相反方向；
   * - 配置后该水域格视为可通行，骰子基数与移动力按公路计算；车辆仅能从 `a` / `b` 两端方向驶入 / 驶出本格。
   */
  br?: [number, number];
  /** Purely visual terrain outside the playable battlefield; accepts 1 or true. */
  disp?: 1 | true;
}

/** 有建筑时：田/泥+建筑=农场，公路+建筑=村庄（与 GDD §3.2 一致） */
export function buildingSceneKind(t: Tile): 'farm' | 'village' | null {
  if (!t.hasBuilding) return null;
  return t.terrain === 'road' ? 'village' : 'farm';
}
