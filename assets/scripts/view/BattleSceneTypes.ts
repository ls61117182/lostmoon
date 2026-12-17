import type { Graphics, Label, Node, SpriteFrame, UIOpacity } from 'cc';
import type { Axial, Direction, FireDirection, Unit, UnitKind } from '../core/types';
import type { AttackReport, HighExplosiveReport, TankMachineGun } from '../core/Combat';
import type { FireCheckEffect } from '../core/FireCheck';
import type { TurnEndExtraDicePhase } from '../core/TurnEndEventApply';
import type { CampaignUpgradeId } from '../core/CampaignUpgradeDB';
import type { TankVisualKind } from '../core/TankVisualDB';
import type { TankExhaustPoint } from './TankEngineExhaust';

export type EnemyTopKind = TankVisualKind;
export type DestroyedTopKind = TankVisualKind;

export interface SplitTankSpriteAssets {
  hull: SpriteFrame | null;
  turret: SpriteFrame | null;
  hullDisplayW: number;
  hullDisplayH: number;
}

export interface EngineVibrationVisual {
  node: Node;
  baseX: number;
  baseY: number;
  baseAngle: number;
  bodyAngleDeg: number;
  phaseOffset: number;
}

export interface TankExhaustEmitterState {
  idleAccumulator: number;
  distanceRemainder: number;
  movingSpacing: number;
  wasMoving: boolean;
  previousOrigins: TankExhaustPoint[];
  currentOrigins: TankExhaustPoint[];
  sampleFractions: number[];
  spawnPoint: TankExhaustPoint;
}

/** 着火检定预掷结果：确认后才写入谢尔曼状态 */
export interface FireCheckPreparedStep {
  die: number;
  effect: FireCheckEffect;
  crewDie?: number;
  /** 阵亡检定为 null 表示虚惊；1–5 为乘员位 */
  crewSlot?: number | null;
}

/** 任意单位正在播放的移动 / 转向动画（谢尔曼 / 敌坦克通用） */
export interface MoveAnim {
  unit: Unit;
  kind: 'move' | 'turn';
  fromQ: number;
  fromR: number;
  toQ: number;
  toR: number;
  t: number;     // 0..1
  dur: number;   // 秒
  /** kind==='turn'：一步 60° 的起止朝向 */
  turnFrom?: Direction;
  turnTo?: Direction;
  /** 撤离位移（含双格转向），结束时置 shermanEvacuated 并判胜 */
  evacExit?: boolean;
  /** Campaign-only exit: rotate the player turret to the hull while the tank drives out. */
  campaignExitTurretPrepared?: boolean;
  campaignExitTurretFrom?: FireDirection;
  campaignExitTurretTo?: FireDirection;
  campaignExitTurretSoundPlaying?: boolean;
  /** kind==='move'：德军卡车沿公路末端驶离地图的最后一个位移，结束时置 truckEscapeDefeat（须在抵达最后一格之后的驶离段） */
  truckExitDefeat?: boolean;
  /** Fixed spatial samples keep wreck pushing independent of frame rate/redraws. */
  wreckPushStep?: number;
  /** Stationary infantry retain their pre-move positions until logical arrival. */
  infantryFormations?: Map<Unit, Array<{ ox: number; oy: number }>>;
  /** Walking soldiers interpolate between fixed departure and arrival slots. */
  infantryMoveFormation?: {
    hexSize: number;
    from: Array<{ ox: number; oy: number }>;
    to: Array<{ ox: number; oy: number }>;
  };
}

export type DestroyedTurretLaunchCause = 'impact' | 'ammoExplosion';

/** One detached turret sprite animated in map-local screen space. */
export interface DestroyedTurretVisual {
  unitId: string;
  origin: Axial;
  node: Node;
  opacity: UIOpacity;
  startX: number;
  startY: number;
  dirX: number;
  dirY: number;
  distance: number;
  duration: number;
  remainTime: number;
  fadeDuration: number;
  maxScale: number;
  /** Final scale relative to the turret's mounted size. */
  groundScale: number;
  startAngle: number;
  rotateAngle: number;
  elapsed: number;
}

/** Permanent ground mark for one completed hex-to-hex tank movement. */
export interface TankTrackMove {
  serial: number;
  unitId: string;
  fromQ: number;
  fromR: number;
  toQ: number;
  toR: number;
  /** Half the rendered distance between the left and right track centres. */
  halfGap: number;
  /** Half the rendered hull length used to cover both ends of the swept footprint. */
  halfBodyLength: number;
  /** Quantized from rendered hull width so similar tanks still share a stroke batch. */
  lineWidth: number;
  /** A false endpoint is trimmed so the newer straight segment owns the shared hull footprint. */
  extendFrom: boolean;
  extendTo: boolean;
  /** Uses the same eased 0..1 progress as the tank's movement animation. */
  progress: number;
  /** Number of completed full turns since this mark was created. */
  fadeSteps: number;
  /** Two-hex vehicles render at the midpoint rather than their front anchor. */
  centerOffset?: Axial;
  bodyOffset?: { forward: number; right: number; facing: Direction };
}

/** Permanent tread-end paths: pivot arcs or a translating two-hex manoeuvre. */
export interface TankTrackTurn {
  serial: number;
  unitId: string;
  q: number;
  r: number;
  halfGap: number;
  halfBodyLength: number;
  lineWidth: number;
  fromAngle: number;
  toAngle: number;
  progress: number;
  fadeSteps: number;
  steering?: {
    from: Axial;
    to: Axial;
    offsetForward: number;
    offsetRight: number;
  };
}

export interface TurretAimAnim {
  unit: Unit;
  from: FireDirection;
  to: FireDirection;
  t: number;
  dur: number;
  onDone: () => void;
  fromVisualTarget?: Axial;
  toVisualTarget?: Axial;
  preserveRuleFacing?: boolean;
  /** Whole-mount animations such as AT-gun rotation must not use the tank turret motor cue. */
  suppressTurretSound?: boolean;
}

export interface HardcoreATGunTarget {
  target: Unit;
  attacker: Unit;
  direction: FireDirection;
  turnDistance: number;
  distance: number;
  infantryAttack: boolean;
  attackable: boolean;
  terrainBlocked: boolean;
  smokeBlocked: boolean;
}

export interface CampaignPanAnim {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  t: number;
  dur: number;
  onDone: () => void;
}

export interface CampaignUpgradeCardRefs {
  id: CampaignUpgradeId;
  node: Node;
  redraw: (selected: boolean) => void;
}

export type DirectionLerp = {
  from: FireDirection;
  to: FireDirection;
  t: number;
  angular?: boolean;
  fromVisualTarget?: Axial;
  toVisualTarget?: Axial;
};

export type Phase = 'player' | 'fireCheck' | 'ally' | 'enemy';

export type PlayerStep = 'choose' | 'movement' | 'attack' | 'misc';

/** 骰子托盘里的单颗骰子；硬核模式额外记录所属动作列。 */
export type DieSlot = import('../core/ActionDice').ActionDieSlot;

/** 托盘里每颗骰子对应的视觉节点三件套（背景 + 点数文字 + 下方动作提示） */
export interface DieVisual {
  root: Node;           // 作为容器承接触摸
  bg: Graphics;         // 骰子方块 + 边框
  pips: Graphics;       // 骰面点阵
  faceLabel: Label;     // 大号点数
  hintLabel: Label;     // 下方动作提示（"转向 / 驾驶 / 主炮 / 装填 / —"）
}

export type DiceStage =
  | 'hit-roll' | 'hit-show'
  | 'pen-roll' | 'pen-show'
  | 'dmg-roll' | 'dmg-show'
  | 'crew-roll' | 'crew-show'
  | 'hold' | 'done';

export type DiceRuleKind = 'hit' | 'pen' | 'damage' | 'crew' | 'he';

export interface HighExplosiveCollateralResult {
  target: Unit;
  report: HighExplosiveReport;
}

export interface DiceShow {
  stage: DiceStage;
  t: number;                 // 当前阶段已经经过的秒数
  report: AttackReport;      // 已 rollAttack 得出的最终结果（不能再变）
  /** Hardcore HE uses the same modal lifecycle with blast-specific labels. */
  highExplosiveReport: HighExplosiveReport | null;
  /** Protected HE blast checks against infantry sharing the primary tank's hex. */
  highExplosiveCollateral: HighExplosiveCollateralResult[];
  attackerLabel: string;     // 标题里的攻击方名（"玩家" / "敌方 panzer4"）
  targetLabel: string;       // 标题里的目标名（"panzer4" / "谢尔曼"）
  mg: boolean;
  /** Second independent MG result when coaxial and hull weapons cover one target. */
  secondaryMGReport: AttackReport | null;
  /** Weapon committed to this attack before aiming; never predict another traverse for VFX. */
  tankMachineGun?: TankMachineGun;
  attackSound: string;
  /** Precision fire already played cannon audio/muzzle flash after its aim hold. */
  fireEffectPlayed: boolean;
  attacker: Unit | null;
  target: Unit | null;
  /** Snapshot before attack resolution, so a doubles kill cannot erase the exposed-commander hint. */
  targetCommanderExposed: boolean;
  onDone: () => void;        // 确认/自动关闭回调：确保已结算并继续后续调度
  /** 骰面最终结果揭示时立即写入状态；确认按钮不负责延迟展示结果。 */
  onHold: (() => void) | null;
  /** HE 炮弹到达目标并生成爆炸后，再同帧落地伤害表现。 */
  onHighExplosiveImpact: (() => void) | null;
  requireManualClose: boolean;
  finalized: boolean;        // 保险位，避免 onDone 被回调多次
  holdNotified: boolean;
  earlyDestroyedVisualApplied: boolean;
  // 视觉
  panelRoot: Node;
  hitDieLabels: Label[];     // 2 颗命中骰
  hitSumLabel: Label;        // "= N"
  hitNeedLabel: Label;       // "需≥N"
  hitVerdictLabel: Label;    // "命中！" / "未命中"
  hitSpecialLabel: Label | null;
  secondaryMGDieLabel: Label | null;
  secondaryMGNeedLabel: Label | null;
  secondaryMGVerdictLabel: Label | null;
  penDieLabels: Label[];    // 穿甲骰（2 颗）
  penNeedLabel: Label | null;
  penVerdictLabel: Label | null;
  highExplosiveCollateralRows: Array<{
    dieLabels: Label[];
    needLabel: Label;
    verdictLabel: Label;
  }>;
  dmgDieLabel: Label | null; // 1 颗伤害骰（仅 penetrated 时展示）
  dmgTitleLabel: Label | null;  // "伤害检定" 标题
  dmgEffectLabel: Label | null; // "起火 / 炮塔受损 / 痛痪 / 阵亡检定 / 摧毁 / 受损"
  crewDieLabel: Label | null;    // 1 颗阵亡检定骰（仅 damageEffect==='crewCheck' 时存在）
  crewTitleLabel: Label | null;  // "阵亡检定" 标题
  crewEffectLabel: Label | null; // "驾驶员阵亡 / 虚惊 / …"
  outcomeLabel: Label;       // 底部大字：起火 / 击毁 / 跳弹 / MISS / 炮塔 / 痛痪 / 乘员阵亡
  confirmButton: Node | null;
  ruleModalRoot: Node | null;
}

export type CombatLogParams = Record<string, string | number>;
export interface CombatLogI18nEntry {
  key: string;
  params?: CombatLogParams;
  replay?: CombatLogReplay;
  regionId?: string;
  regionTurn?: number;
}
export type CombatLogEntry = string | CombatLogI18nEntry;
export type CombatLogTone = 'good' | 'bad' | 'neutral';
export type CombatLogUnitTone = 'player' | 'ally' | 'enemy';
export type CombatLogReplay =
  | { kind: 'attack'; report: AttackReport; attackerKind: UnitKind; targetKind: UnitKind; mg: boolean; attackerTone?: CombatLogUnitTone; targetTone?: CombatLogUnitTone; highExplosiveReport?: HighExplosiveReport; highExplosiveCollateral?: HighExplosiveCollateralResult[]; secondaryMGReport?: AttackReport }
  | { kind: 'fire'; dice: number[]; introKey: string; introParams: Record<string, string | number>; bodyText: string; resultKey: string; resultParams?: Record<string, string | number> }
  | { kind: 'turnEnd'; dice: number[]; extraPhases: TurnEndExtraDicePhase[]; bodyKey: string; bodyParams: Record<string, string | number>; effectKey: string }
  | { kind: 'casualty'; dice: number[]; providerText: string; resultText: string; hits: number; limit: number };

export type AIMoveState = 'turn_cw' | 'turn_ccw' | 'advance' | 'reverse';
