import { isTwoHexUnit, planUnitMove, unitFrontHex, unitMoveEntry, unitOccupiedHexes } from './UnitFootprint';
import { offsetToAxial, rotateDirection } from './HexGrid';
import { syncArmoredTrains } from './ArmoredTrain';
import { areaExit, areaMainComplete, checkArea } from './AreaObjectives';
import { LoadedMission } from './MissionLoader';
import { Axial, Direction, isAbandonedATGun, isAbandonedTank, isAttachedATGunCrew, MissionObjective, tileHasBridge, UnitKind } from './types';

export interface PlayerTankEvacDriveOptions {
  canExitTo?: (to: Axial) => boolean;
}

/** @deprecated Use PlayerTankEvacDriveOptions. */
export type ShermanEvacDriveOptions = PlayerTankEvacDriveOptions;

/** `destroy_kind_evac`：歼敌前置是否已满足（纯撤离无 kind/kinds 时恒为 true） */
export function destroyKindEvacPrereqMet(mission: LoadedMission, obj: MissionObjective): boolean {
  if (obj.type !== 'destroy_kind_evac') return false;
  if (obj.destroyAllEnemiesBeforeEvac) return liveEnemyCount(mission) === 0;
  const kinds = obj.kinds;
  if (kinds && kinds.length > 0) {
    return kinds.every((k) => allEnemiesOfKindDestroyed(mission, k));
  }
  if (obj.kind) return allEnemiesOfKindDestroyed(mission, obj.kind);
  return true;
}

export type MissionOutcome = 'ongoing' | 'victory' | 'defeat';

/** Describe an already settled defeat without evaluating goals or advancing their timers. */
export function campaignDefeatReason(m: LoadedMission, en: boolean): string {
  const player = m.playerTank ?? m.sherman;
  if (m.trainEscapeDefeat) return en ? 'Train escaped' : '目标列车已驶离';
  if (player.destroyed) return en ? 'Player vehicle lost' : '我方座车被摧毁';
  if (isAbandonedTank(player)) return en ? 'Crew unable to continue' : '车组已无法继续行动';
  if (m.truckEscapeDefeat) return en ? 'Truck escaped' : '目标卡车已驶离';
  const limit = m.data.usCasualtyLimit ?? 0;
  if (limit > 0 && (m.usCasualties ?? 0) > limit) return en ? 'Casualty limit exceeded' : '伤亡超过任务上限';
  const plan = m.data.objective.area;
  if (plan?.protectAlly != null) {
    const ally = m.allies.find(u => u.id === 'ally_' + plan.protectAlly);
    if (!ally || ally.destroyed || isAbandonedTank(ally) || isAbandonedATGun(ally))
      return en ? 'Protected ally lost' : '需要保护的友军已损失';
  }
  if (plan) {
    for (const [i, goal] of [plan.main, plan.second].entries()) {
      if (!goal || !m.areaProgress?.goals[i]?.expired) continue;
      if (goal.kind === 'loss_limit') return en ? 'Allied loss limit exceeded' : '友军损失超过上限';
      if (goal.kind === 'protect' || goal.kind === 'escort') {
        const ally = m.allies.find(u => u.id === 'ally_' + goal.unitIndex);
        if (!ally || ally.destroyed || isAbandonedTank(ally) || isAbandonedATGun(ally))
          return en ? 'Protected ally lost' : '任务指定的友军已损失';
      }
      if (goal.deadline != null) return en ? 'Missed turn ' + goal.deadline + ' deadline' : '截至第 ' + goal.deadline + ' 回合未完成目标';
    }
  }
  return en ? 'Objective no longer achievable' : '主目标已无法完成';
}

/** 判断当前任务状态：胜 / 负 / 进行中 */
export function checkOutcome(mission: LoadedMission, turn = 1, roundEnd = false, withdraw = false): MissionOutcome {
  syncArmoredTrains(mission);
  if (mission.trainEscapeDefeat) return 'defeat';
  // Keep hand-built legacy fixtures/extensions working while MissionLoader
  // guarantees playerTank for all real missions.
  const playerTank = mission.playerTank ?? mission.sherman;
  if (playerTank.destroyed || isAbandonedTank(playerTank)) return 'defeat';
  if (mission.truckEscapeDefeat) return 'defeat';
  const usLimit = mission.data.usCasualtyLimit ?? 0;
  if (usLimit > 0 && (mission.usCasualties ?? 0) > usLimit) return 'defeat';
  if (mission.data.objective.type === 'area') return checkArea(mission, turn, roundEnd, withdraw, isObjectiveMet);
  if (isObjectiveMet(mission.data.objective, mission)) return 'victory';
  return 'ongoing';
}

/** 指定种类的敌方单位是否已全部被摧毁 */
export function allEnemiesOfKindDestroyed(mission: LoadedMission, kind: UnitKind): boolean {
  const group = mission.enemies.filter(e => e.kind === kind && !isAttachedATGunCrew(e));
  return group.length > 0 && group.every(e => e.destroyed || isAbandonedATGun(e) || isAbandonedTank(e));
}

export function liveEnemyCount(mission: LoadedMission): number {
  return mission.enemies.filter(e => !e.trainCar && !e.destroyed
    && !isAbandonedATGun(e)
    && !isAbandonedTank(e)
    && !isAttachedATGunCrew(e)).length
    + (mission.trains ?? []).filter(t => t.carriages[0].sideId === 'enemy' && !t.destroyed).length;
}

/**
 * 玩家坦克是否满足「撤离移动」几何条件：已在撤离格、歼灭条件已达成、
 * 沿 `evacExitDir` 前进或后退的目标六角无地图格（可驶出地图外）。
 *
 * **桥梁约束（GDD §3.2）**：撤离格若叠加桥梁，`evacExitDir` 必须落在桥梁两端方向之一，
 * 否则视为越水阻挡（即便方向已指向地图外，仍按桥端规则拦截）。
 */
export function isPlayerTankEvacDrive(
  mission: LoadedMission,
  from: Axial,
  facing: Direction,
  dirSign: 1 | -1,
  to: Axial,
  options: PlayerTankEvacDriveOptions = {},
): boolean {
  const raw = mission.data.objective;
  const obj = raw.type === 'area' ? areaExit(mission) : raw;
  if (!obj) return false;
  const legacyTruckObjective = obj.type === 'destroy_truck';
  if (obj.type !== 'destroy_kind_evac' && !legacyTruckObjective) return false;
  const evacAt = obj.evacAt ?? (legacyTruckObjective ? { col: 7, row: 2 } : undefined);
  const evacExitDir = obj.evacExitDir ?? (legacyTruckObjective ? 0 : undefined);
  if (!evacAt || evacExitDir === undefined) return false;
  if (legacyTruckObjective) {
    if (!allEnemiesOfKindDestroyed(mission, 'truck')) return false;
  } else if (!destroyKindEvacPrereqMet(mission, obj)) return false;
  const ev = offsetToAxial(evacAt, mission.data.rowParityOffset === 1 ? 1 : 0);
  const unit = mission.playerTank ?? mission.sherman;
  const entry = isTwoHexUnit(unit) ? unitMoveEntry(unit, from, to) : { from, to };
  const atExit = entry.from.q === ev.q && entry.from.r === ev.r;
  const finishingExit = isTwoHexUnit(unit) && !mission.map.has(entry.from)
    && unitOccupiedHexes(unit).some(pos => pos.q === ev.q && pos.r === ev.r);
  if (!atExit && !finishingExit) return false;
  const driveDir = (dirSign === 1 ? facing : rotateDirection(facing, 3)) as number;
  if (driveDir !== evacExitDir) return false;
  // 撤离格若是桥梁，驶出方向须落在桥端两方向之一
  const fromTile = mission.map.get(entry.from);
  if (tileHasBridge(fromTile) && !fromTile!.bridgeEnds!.includes(driveDir as Direction)) return false;
  return !mission.map.has(entry.to) || options.canExitTo?.(entry.to) === true;
}

/** @deprecated Compatibility alias for older call sites and extensions. */
export const isShermanEvacDrive = isPlayerTankEvacDrive;

/** Two-cell turns travel forward through the exit along their final hull facing. */
export function isPlayerTankEvacTurn(
  mission: LoadedMission,
  sign: 1 | -1,
  options: PlayerTankEvacDriveOptions = {},
): boolean {
  const unit = mission.playerTank ?? mission.sherman;
  if (!isTwoHexUnit(unit) || unit.facing === null) return false;
  const plan = planUnitMove(unit, sign === 1 ? 'cw' : 'ccw');
  return isPlayerTankEvacDrive(mission, unitFrontHex(unit), plan.facing, 1, plan.pos, options);
}

export function isObjectiveMet(obj: MissionObjective, mission: LoadedMission): boolean {
  switch (obj.type) {
    case 'area':
      return !!obj.area && areaMainComplete(obj.area, mission.areaProgress);
    case 'destroy_train':
      return !!mission.trains?.find(t => t.id === obj.trainId)?.destroyed;
    case 'destroy_train_carriage':
      return !!mission.trains?.find(t => t.id === obj.trainId)?.carriages.find(c => c.id === obj.carriageId)?.destroyed;
    case 'destroy_all_enemies':
      return (mission.enemies.length > 0 || (mission.trains?.length ?? 0) > 0) && liveEnemyCount(mission) === 0;
    case 'destroy_kind': {
      if (obj.count != null) return mission.enemies.filter(unit =>
        unit.kind === obj.kind && unit.destroyed && !isAttachedATGunCrew(unit)).length >= obj.count;
      return !!obj.kind && allEnemiesOfKindDestroyed(mission, obj.kind);
    }
    case 'destroy_kind_evac': {
      if (!obj.evacAt || obj.evacExitDir === undefined) return false;
      if (!destroyKindEvacPrereqMet(mission, obj)) return false;
      return !!(mission.playerTankEvacuated || mission.shermanEvacuated);
    }
    case 'exit_from_edge':
      // MVP 未实现：按位置判定谢尔曼是否到达指定边
      return false;
    case 'destroy_truck':
      return allEnemiesOfKindDestroyed(mission, 'truck')
        && !!(mission.playerTankEvacuated || mission.shermanEvacuated);
    default:
      return false;
  }
}
