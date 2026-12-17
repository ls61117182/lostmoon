import { Color } from 'cc';
import type { AttackReport, HighExplosiveReport, TankMachineGun } from '../core/Combat';
import { t } from '../core/Lang';
import type { PvpBattleSnapshot, PvpBattleUnitSnapshot } from '../core/PvpService';
import { repairableComponentById, type RepairableComponentId } from '../core/RepairableComponents';
import { turretTraverseAnimationDuration } from '../core/TurretTraverse';
import { getUnitStats } from '../core/UnitDB';
import { isTwoHexUnit } from '../core/UnitFootprint';
import { normalizePlayerCrewLevels, normalizeUnitLevel, unitLevelOf } from '../core/UnitLevel';
import {
  createTankCrew,
  Direction,
  Faction,
  FireDirection,
  isAntiTankGunKind,
  isAntiTankGunUnit,
  isFootUnit,
  isTankUnit,
  Unit,
} from '../core/types';
import type { MoveAnim, TurretAimAnim } from './BattleSceneTypes';

export interface PreparePvpRemoteAnimationsContext {
  nextUnits: Unit[];
  oldUnits: Map<string, Unit>;
  moveDuration: number;
  sherman: Unit;
  enemySupportsSplitTurret: (unit: Unit) => boolean;
  turretTraverseSpeedFor: (unit: Unit) => number;
  setShermanTurretFacing: (facing: FireDirection) => void;
  setEnemyTurretFacing: (unitId: string, facing: FireDirection) => void;
  hasTurretAimAnim: () => boolean;
  beginTurretAimAnim: (anim: TurretAimAnim) => void;
}

export function preparePvpRemoteAnimationsHelper(ctx: PreparePvpRemoteAnimationsContext): MoveAnim[] {
  const animations: MoveAnim[] = [];
  for (const unit of ctx.nextUnits) {
    // Riding infantry is animated by its carrier, never as a second ground move.
    if (unit.mountedOnUnitId) continue;
    const old = ctx.oldUnits.get(unit.id);
    if (!old) continue;
    const moved = old.pos.q !== unit.pos.q || old.pos.r !== unit.pos.r;
    const turned = old.facing !== unit.facing && old.facing !== null && unit.facing !== null;
    if (moved && turned && isTwoHexUnit(unit)) {
      const final = { ...unit.pos }, finalFacing = unit.facing as Direction;
      unit.pos = { ...old.pos }; unit.facing = old.facing as Direction; unit.turretFacing = old.turretFacing;
      animations.push({
        unit,
        kind: 'turn',
        fromQ: old.pos.q,
        fromR: old.pos.r,
        toQ: final.q,
        toR: final.r,
        t: 0,
        dur: Math.max(0.05, ctx.moveDuration),
        turnFrom: old.facing as Direction,
        turnTo: finalFacing,
      });
    } else if (moved) {
      const final = { q: unit.pos.q, r: unit.pos.r };
      unit.pos = { q: old.pos.q, r: old.pos.r };
      animations.push({
        unit,
        kind: 'move',
        fromQ: old.pos.q,
        fromR: old.pos.r,
        toQ: final.q,
        toR: final.r,
        t: 0,
        dur: Math.max(0.05, ctx.moveDuration),
      });
    } else if (turned) {
      const finalFacing = unit.facing as Direction;
      unit.facing = old.facing as Direction;
      unit.turretFacing = old.turretFacing;
      animations.push({
        unit,
        kind: 'turn',
        fromQ: unit.pos.q,
        fromR: unit.pos.r,
        toQ: unit.pos.q,
        toR: unit.pos.r,
        t: 0,
        dur: Math.max(0.05, ctx.moveDuration),
        turnFrom: old.facing as Direction,
        turnTo: finalFacing,
      });
    } else {
      const oldTurret = old.turretFacing ?? old.facing;
      const nextTurret = unit.turretFacing ?? unit.facing;
      if (oldTurret !== undefined && nextTurret !== undefined && oldTurret !== nextTurret && ctx.enemySupportsSplitTurret(unit)) {
        const from = (((oldTurret % 12) + 12) % 12) as FireDirection;
        const to = (((nextTurret % 12) + 12) % 12) as FireDirection;
        unit.previousTurretFacing = from;
        unit.turretFacing = from;
        if (unit === ctx.sherman) {
          ctx.setShermanTurretFacing(from);
        } else {
          ctx.setEnemyTurretFacing(unit.id, from);
        }
        if (!ctx.hasTurretAimAnim()) {
          ctx.beginTurretAimAnim({
            unit,
            from,
            to,
            t: 0,
            dur: Math.max(0.01, turretTraverseAnimationDuration(from, to, ctx.turretTraverseSpeedFor(unit))),
            onDone: () => {},
          });
        }
      }
    }
  }
  return animations;
}

export function factionForPvpUnit(unit: PvpBattleUnitSnapshot): Faction {
  if (unit.ownerFactionId === 'japan') return 'japanese';
  if (unit.ownerFactionId === 'germany') return 'german';
  return 'german';
}

export function unitFromPvpSnapshot(src: PvpBattleUnitSnapshot, faction: Faction, localSide: boolean): Unit {
  const stats = { ...getUnitStats(src.kind, src.ownerFactionId === 'japan' ? 'pacific' : 'europe') };
  stats.faction = faction;
  const facing = src.facing == null ? null : (((src.facing % 6) + 6) % 6) as Direction;
  const turretFacing = src.turretFacing == null
    ? (facing ?? undefined)
    : (((src.turretFacing % 12) + 12) % 12) as FireDirection;
  const previousTurretFacing = src.previousTurretFacing == null
    ? (facing ?? undefined)
    : (((src.previousTurretFacing % 12) + 12) % 12) as FireDirection;
  const diagonalGunnerSidePreference = src.diagonalGunnerSidePreference == null
    ? undefined
    : (((src.diagonalGunnerSidePreference % 12) + 12) % 12) as FireDirection;
  const turretVisualTarget = src.turretVisualTarget == null
    ? undefined
    : { q: Number(src.turretVisualTarget.q), r: Number(src.turretVisualTarget.r) };
  return {
    id: src.id,
    kind: src.kind,
    faction,
    sideId: localSide ? 'player' : 'enemy',
    controller: src.role === 'protagonist'
      ? (localSide ? 'local_player' : 'remote_player')
      : 'ai',
    pos: { q: Number(src.pos?.q ?? 0), r: Number(src.pos?.r ?? 0) },
    facing,
    turretFacing,
    previousTurretFacing,
    diagonalGunnerSidePreference,
    turretVisualTarget,
    stats,
    damaged: !!src.damaged,
    destroyed: !!src.destroyed,
    fireLevel: Math.max(0, Number(src.fireLevel ?? 0)),
    turretDamaged: !!src.turretDamaged,
    paralyzed: !!src.paralyzed,
    trackDamage: src.trackDamage ? { ...src.trackDamage } : undefined,
    hidden: !!src.hidden,
    smoked: !!src.smoked,
    loaded: !!src.loaded,
    loadedShell: src.loadedShell ?? (src.loaded ? 'ap' : null),
    reloadProgress: src.reloadProgress,
    hatchOpen: !!src.hatchOpen,
    visionRange: Number.isFinite(Number(src.visionRange)) ? Number(src.visionRange) : stats.visionRange,
    gunnerVisionRange: Number.isFinite(Number(src.gunnerVisionRange)) ? Number(src.gunnerVisionRange) : stats.gunnerVisionRange,
    interiorVisionRange: Number.isFinite(Number(src.interiorVisionRange)) ? Number(src.interiorVisionRange) : stats.interiorVisionRange,
    radioDamaged: !!src.radioDamaged,
    crew: src.role === 'protagonist'
      ? createTankCrew(stats, src.crew)
      : undefined,
    crewLevels: src.role === 'protagonist' ? normalizePlayerCrewLevels(src.crewLevels) : undefined,
    crewSkills: src.crewSkills ? Object.fromEntries(
      Object.entries(src.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
    ) : undefined,
    ambushAttackedSinceTurnEnd: !!src.ambushAttackedSinceTurnEnd,
    ambushReadyThisTurn: !!src.ambushReadyThisTurn,
    ambushEnteredOrder: src.ambushEnteredOrder,
    lockedFireTargetId: typeof src.lockedFireTargetId === 'string' ? src.lockedFireTargetId : undefined,
    mountedOnUnitId: typeof src.mountedOnUnitId === 'string' ? src.mountedOnUnitId : undefined,
    mountedDoubleSide: src.mountedDoubleSide === 'left' || src.mountedDoubleSide === 'right' ? src.mountedDoubleSide : undefined,
    ambushActedThisTurn: !!src.ambushActedThisTurn,
    unitLevel: src.role === 'support' && !isAntiTankGunKind(src.kind) ? normalizeUnitLevel(src.unitLevel) : undefined,
    atGunCrewLevel: isAntiTankGunKind(src.kind) ? normalizeUnitLevel(src.atGunCrewLevel ?? src.unitLevel) : undefined,
  };
}

export function snapshotUnitFromPvpUnit(
  unit: Unit,
  ownerParity: 'odd' | 'even',
  ownerFactionId: string,
  role: 'protagonist' | 'support',
): PvpBattleUnitSnapshot {
  return {
    id: unit.id,
    ownerParity,
    ownerFactionId: ownerFactionId as any,
    role,
    kind: unit.kind,
    pos: { q: unit.pos.q, r: unit.pos.r },
    facing: unit.facing,
    turretFacing: unit.turretFacing,
    previousTurretFacing: unit.previousTurretFacing,
    diagonalGunnerSidePreference: unit.diagonalGunnerSidePreference,
    turretVisualTarget: unit.turretVisualTarget ? { ...unit.turretVisualTarget } : undefined,
    destroyed: !!unit.destroyed,
    damaged: !!unit.damaged,
    loaded: !!unit.loaded,
    loadedShell: unit.loadedShell ?? (unit.loaded ? 'ap' : null),
    reloadProgress: unit.reloadProgress,
    hatchOpen: !!unit.hatchOpen,
    fireLevel: unit.fireLevel ?? 0,
    turretDamaged: !!unit.turretDamaged,
    paralyzed: !!unit.paralyzed,
    trackDamage: unit.trackDamage ? { ...unit.trackDamage } : undefined,
    hidden: !!unit.hidden,
    smoked: !!unit.smoked,
    radioDamaged: !!unit.radioDamaged,
    visionRange: unit.visionRange ?? unit.stats.visionRange,
    gunnerVisionRange: unit.gunnerVisionRange ?? unit.stats.gunnerVisionRange,
    interiorVisionRange: unit.interiorVisionRange ?? unit.stats.interiorVisionRange,
    crew: unit.crew,
    crewLevels: role === 'protagonist' ? normalizePlayerCrewLevels(unit.crewLevels) : undefined,
    crewSkills: unit.crewSkills ? Object.fromEntries(
      Object.entries(unit.crewSkills).map(([slot, skills]) => [slot, skills?.slice()]),
    ) : undefined,
    ambushAttackedSinceTurnEnd: unit.ambushAttackedSinceTurnEnd,
    ambushReadyThisTurn: unit.ambushReadyThisTurn,
    ambushEnteredOrder: unit.ambushEnteredOrder,
    lockedFireTargetId: unit.lockedFireTargetId,
    mountedOnUnitId: unit.mountedOnUnitId,
    mountedDoubleSide: unit.mountedDoubleSide,
    ambushActedThisTurn: unit.ambushActedThisTurn,
    unitLevel: role === 'support' && !isAntiTankGunUnit(unit) ? unitLevelOf(unit) : undefined,
    atGunCrewLevel: isAntiTankGunUnit(unit) ? unitLevelOf(unit) : undefined,
  };
}

export interface PlayPvpRemoteActionCueContext {
  action: unknown;
  allUnits: Unit[];
  sherman: Unit;
  turretAimAnim: TurretAimAnim | null;
  playAttackFireCue: (attacker: Unit, target: Unit, isPlayer: boolean, sound: string, report: AttackReport) => void;
  playHighExplosiveSuppressionCue: (attacker: Unit, target: Unit, report?: HighExplosiveReport) => void;
  playMachineGunFireCue: (attacker: Unit, target: Unit, hit: boolean, tankMachineGun?: TankMachineGun) => void;
  recordSettledBattleAttack: (
    attacker: Unit,
    target: Unit,
    kind: 'main' | 'he' | 'mg',
    reports: Array<{ hit: boolean }>,
  ) => void;
  setInfantryVisualFacing: (attacker: Unit, targetPos: { q: number; r: number }) => void;
  redraw: () => void;
  spawnFloater: (q: number, r: number, text: string, color: Color, opts: { size: number; dur: number; rise: number }) => void;
  spawnRepairIndicator: (q: number, r: number, unit: Unit | null) => void;
  playCommanderHatch: (open: boolean) => void;
}

export function playPvpRemoteActionCueHelper(ctx: PlayPvpRemoteActionCueContext) {
  if (!ctx.action) return;
  const envelope = ctx.action as { details?: unknown };
  const details = (envelope.details ?? ctx.action) as {
    type?: string;
    attackerId?: string;
    actorId?: string;
    targetId?: string;
    report?: AttackReport;
    reports?: AttackReport[];
    tankMachineGun?: TankMachineGun;
    heReport?: HighExplosiveReport;
    attackSound?: string;
    unitId?: string;
    q?: number;
    r?: number;
    repairTarget?: RepairableComponentId;
    open?: boolean;
    hit?: boolean;
    effect?: { hit?: boolean; effect?: string };
  };
  const byId = (id?: string) => id ? (ctx.allUnits.find(unit => unit.id === id) ?? null) : null;
  const unit = byId(details.unitId ?? details.attackerId ?? details.actorId);
  const atUnit = (fallback?: Unit | null) => fallback ?? unit ?? ctx.sherman;
  const atQr = (fallback?: Unit | null) => ({
    q: Number.isFinite(Number(details.q)) ? Number(details.q) : atUnit(fallback).pos.q,
    r: Number.isFinite(Number(details.r)) ? Number(details.r) : atUnit(fallback).pos.r,
  });
  switch (details.type) {
    case 'main_gun': {
      if (!details.attackerId || !details.targetId || !details.report) return;
      const attacker = byId(details.attackerId);
      const target = byId(details.targetId);
      if (!attacker || !target) return;
      const playCue = () => ctx.playAttackFireCue(attacker, target, false, details.attackSound ?? attacker.stats.attackSound ?? '', details.report!);
      ctx.recordSettledBattleAttack(attacker, target, 'main', [details.report]);
      if (ctx.turretAimAnim?.unit === attacker) {
        const prev = ctx.turretAimAnim.onDone;
        ctx.turretAimAnim.onDone = () => {
          prev();
          playCue();
        };
        return;
      }
      playCue();
      return;
    }
    case 'main_gun_he': {
      if (!details.attackerId || !details.targetId) return;
      const attacker = byId(details.attackerId);
      const target = byId(details.targetId);
      if (!attacker || !target) return;
      const playCue = () => ctx.playHighExplosiveSuppressionCue(attacker, target, details.heReport);
      if (details.heReport) ctx.recordSettledBattleAttack(attacker, target, 'he', [details.heReport]);
      if (ctx.turretAimAnim?.unit === attacker) {
        const prev = ctx.turretAimAnim.onDone;
        ctx.turretAimAnim.onDone = () => {
          prev();
          playCue();
        };
        return;
      }
      playCue();
      return;
    }
    case 'machine_gun': {
      if (!details.attackerId || !details.targetId) return;
      const attacker = byId(details.attackerId);
      const target = byId(details.targetId);
      if (!attacker || !target) return;
      const hit = details.hit === true || details.report?.hit === true;
      ctx.recordSettledBattleAttack(attacker, target, 'mg', details.reports ?? [details.report ?? { hit }]);
      if (!(isFootUnit(attacker) && attacker.kind !== 'officer' && isTankUnit(target))) {
        ctx.setInfantryVisualFacing(attacker, target.pos);
        ctx.redraw();
      }
      ctx.playMachineGunFireCue(attacker, target, hit, details.tankMachineGun);
      ctx.spawnFloater(target.pos.q, target.pos.r, hit ? t('floater.mgHit') : t('dice.panel.outcomeMiss'),
        hit ? new Color(255, 120, 120, 255) : new Color(220, 220, 220, 255),
        { size: 32, dur: hit ? 1.0 : 0.9, rise: hit ? 48 : 44 });
      return;
    }
    case 'ai_attack': {
      if (!details.actorId || !details.targetId) return;
      const attacker = byId(details.actorId);
      const target = byId(details.targetId);
      if (!attacker || !target) return;
      const hit = details.effect?.hit === true;
      ctx.recordSettledBattleAttack(attacker, target, 'main', [{ hit }]);
      if (!(isFootUnit(attacker) && attacker.kind !== 'officer' && isTankUnit(target))) {
        ctx.setInfantryVisualFacing(attacker, target.pos);
        ctx.redraw();
      }
      ctx.playMachineGunFireCue(attacker, target, hit);
      const effect = details.effect?.effect;
      const text = effect === 'destroyed'
        ? t('dmg.outcome.destroyed')
        : effect === 'damaged'
          ? t('dmg.outcome.damaged')
          : t('dice.panel.outcomeMiss');
      const color = effect === 'destroyed'
        ? new Color(255, 100, 100, 255)
        : effect === 'damaged'
          ? new Color(240, 200, 100, 255)
          : new Color(220, 220, 220, 255);
      ctx.spawnFloater(target.pos.q, target.pos.r, text, color,
        { size: effect === 'destroyed' ? 36 : 32, dur: hit ? 1.0 : 0.9, rise: hit ? 48 : 44 });
      return;
    }
    case 'smoke': {
      const p = atQr(unit);
      ctx.spawnFloater(p.q, p.r, t('floater.smokeDeployed'),
        new Color(200, 200, 220, 255), { size: 22, dur: 0.9, rise: 24 });
      return;
    }
    case 'conceal': {
      const p = atQr(unit);
      ctx.spawnFloater(p.q, p.r, t('floater.concealed'),
        new Color(160, 220, 180, 255), { size: 22, dur: 0.9, rise: 24 });
      return;
    }
    case 'repair': {
      const p = atQr(unit);
      const component = details.repairTarget ? repairableComponentById(details.repairTarget) : null;
      ctx.spawnRepairIndicator(p.q, p.r, unit);
      ctx.spawnFloater(p.q, p.r, t(component?.floaterKey ?? 'floater.repair'),
        new Color(180, 240, 160, 255), { size: 22, dur: 0.9, rise: 24 });
      return;
    }
    case 'fire_suppress': {
      const p = atQr(unit);
      ctx.spawnFloater(p.q, p.r, t('floater.fireReduced'),
        new Color(180, 240, 160, 255), { size: 22, dur: 0.9, rise: 24 });
      return;
    }
    case 'hatch_close': {
      const p = atQr(unit);
      ctx.playCommanderHatch(false);
      ctx.spawnFloater(p.q, p.r, t('floater.hatchClosedByDice'),
        new Color(200, 220, 240, 255), { size: 22, dur: 0.9, rise: 24 });
      return;
    }
    case 'hatch_toggle': {
      ctx.playCommanderHatch(details.open === true);
      return;
    }
    default:
      return;
  }
}

export function partitionPvpSnapshotUnits(
  snapshot: PvpBattleSnapshot,
  localParity: 'odd' | 'even',
): { sherman: Unit | null; allies: Unit[]; enemies: Unit[] } {
  const localMain = snapshot.units.find(u => u.ownerParity === localParity && u.role === 'protagonist');
  const sherman = localMain ? unitFromPvpSnapshot(localMain, 'usa', true) : null;
  const allies = snapshot.units
    .filter(u => u.ownerParity === localParity && u.role !== 'protagonist')
    .map(u => unitFromPvpSnapshot(u, 'usa', true));
  const enemies = snapshot.units
    .filter(u => u.ownerParity !== localParity)
    .map(u => unitFromPvpSnapshot(u, factionForPvpUnit(u), false));
  return { sherman, allies, enemies };
}
