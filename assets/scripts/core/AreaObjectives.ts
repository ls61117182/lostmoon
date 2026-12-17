import { LANG_DB } from './LangDB';
import { getAllUnitKinds } from './UnitDB';
import { axialToOffset, hexDistance, neighbor, offsetToAxial } from './HexGrid';
import type { LoadedMission } from './MissionLoader';
import type { MissionOutcome } from './Objective';
import { unitOccupiedHexes } from './UnitFootprint';
import { AreaBonus, AreaGoal, AreaPlan, Axial, isAbandonedATGun, isAbandonedTank, isAttachedATGunCrew, MissionData, MissionObjective, Offset, Unit } from './types';

export interface GoalProgress {
  streak: number;
  completed?: number;
  expired?: boolean;
  skipped?: boolean;
  current?: number;
  offer?: 'pending' | 'deferred' | 'accepted' | 'declined' | 'missed';
}

export interface AreaProgress {
  goals: GoalProgress[];
  lastRound: number;
  continued?: boolean;
  /** Immutable rating. Eligible campaigns derive camp income once at the next departure. */
  awarded?: number;
}

export function newAreaGoal(at: Offset): AreaGoal {
  return { kind: 'reach', at: { ...at }, radius: 0, rounds: 2, allowAllies: false };
}

function untilSettlement(g: AreaGoal) {
  return g.deadline == null && 'stars' in g && (g.kind === 'protect' || g.kind === 'loss_limit');
}

export function areaUsesDuration(g: AreaGoal) {
  return g.kind === 'hold' || (g.deadline == null && !untilSettlement(g)
    && (g.kind === 'survive' || g.kind === 'protect' || g.kind === 'loss_limit'));
}

export function mainCount(plan: AreaPlan): number { return plan.second ? 2 : 1; }

export function areaGoals(plan: AreaPlan): AreaGoal[] {
  return plan.second ? [plan.main, plan.second, ...plan.optional] : [plan.main, ...plan.optional];
}

export function areaMainComplete(plan: AreaPlan, p?: AreaProgress): boolean {
  const first = !!p?.goals[0]?.completed;
  const second = !!p?.goals[1]?.completed;
  return !plan.second ? first : plan.mode === 'any' ? first || second : first && second;
}

export function areaUsesCell(g: AreaGoal): boolean {
  return ['reach', 'capture', 'hold', 'escort', 'evac'].includes(g.kind);
}

export function areaUnitSide(g: AreaGoal) {
  return g.kind === 'protect' || g.kind === 'escort' ? 'ally' : g.kind === 'destroy_unit' ? 'enemy' : undefined;
}

export function areaUnit(m: LoadedMission, g: AreaGoal) {
  const side = areaUnitSide(g);
  if (!side) return undefined;
  return (side === 'ally' ? m.allies : m.enemies).find(u => u.id === side + '_' + g.unitIndex);
}

export function areaLocked(plan: AreaPlan, p: AreaProgress | undefined, slot: number): boolean {
  return !!plan.second && slot === 1 && plan.mode === 'then' && !p?.goals[0]?.completed;
}

export function areaModeText(plan: AreaPlan, en: boolean): string {
  return plan.mode === 'any' ? (en ? 'Either' : '任选其一') : plan.mode === 'then'
    ? (en ? 'In order' : '依次完成') : (en ? 'Both' : '全部完成');
}

/** Allow at least one full round for each required hold tick, including the invitation turn. */
export function lastOfferTurn(plan: AreaPlan, goal: AreaGoal): number {
  // The editor supports invitations on turns 2–99. This cap never expires a goal.
  const lastMain = Math.max(plan.main.deadline ?? 99, plan.second ? plan.second.deadline ?? 99 : 0);
  const latest = goal.deadline == null ? 99 : goal.deadline - (goal.kind === 'hold' ? goal.rounds - 1 : 0);
  return Math.min(lastMain, latest);
}

export function validateAreaPlan(data: MissionData): void {
  const plan = data.objective.area;
  const integer = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max;
  if (data.multiRegion) throw Error('区域目标仅支持单区任务');
  if (!plan?.main || !Array.isArray(plan.optional) || plan.optional.length > 2 ||
      !['immediate', 'choice'].includes(plan.settlement)) throw Error('请配置一个主目标和至多两个可选目标');
  if (plan.protectAlly != null && !integer(plan.protectAlly, 0, (data.allies?.length ?? 0) - 1)) {
    throw Error('需要保护的友军不存在');
  }
  if (typeof plan.main !== 'object' || 'offerTurn' in plan.main || plan.optional.filter(g => g?.offerTurn != null).length > 1) {
    throw Error('仅一个可选目标可设为中途邀请');
  }
  if (plan.second != null && (typeof plan.second !== 'object' || !['all','any','then'].includes(plan.mode ?? 'all') || 'offerTurn' in plan.second)) {
    throw Error('请检查第二个主条件和组合方式');
  }
  const goals = areaGoals(plan);
  if (goals.filter(g => g?.kind === 'evac').length > 1) throw Error('组合任务仅支持一个撤离出口');
  if (plan.second && plan.main.kind === 'evac' && plan.mode !== 'any') throw Error('请将撤离放在第二个主条件');
  for (const [i, goal] of goals.entries()) {
    const bonus = plan.optional[i - mainCount(plan)];
    const fail = (reason: string) => { throw Error((bonus ? '可选目标 ' + (i - mainCount(plan) + 1) : '主目标 ' + (i + 1)) + ' · ' + reason); };
    if (!goal || (goal.deadline != null && !integer(goal.deadline, 1, 99)) || (bonus && !integer(bonus.stars, 1, 3))) fail('请检查回合限制与评价星');
    if (areaUsesDuration(goal) && !integer(goal.rounds, 1, goal.deadline ?? 99)) fail('请检查目标持续回合数');
    if (areaUsesCell(goal)) {
      const at = goal.at;
      const tile = at && data.tiles[at.row]?.[at.col];
      if (!tile || tile.disp || !integer(at.col, 0, data.cols - 1) || !integer(at.row, 0, data.rows - 1)) fail('需要有效地图格');
      if (!integer(goal.radius, 0, 3) || typeof goal.allowAllies !== 'boolean') fail('请检查范围和友军贡献');
    }
    const side = areaUnitSide(goal);
    if (side && !integer(goal.unitIndex!, 0, ((side === 'ally' ? data.allies : data.enemies)?.length ?? 0) - 1)) fail('请重新指定单位');
    switch (goal.kind) {
      case 'reach': case 'capture': case 'hold': case 'protect': case 'escort': case 'survive':
      case 'destroy_all_enemies': case 'destroy_unit': break;
      case 'finish_by':
        if (!bonus) fail('限时完成主目标仅用于可选目标');
        break;
      case 'destroy_kind':
        if (!goal.unitKind || !getAllUnitKinds().includes(goal.unitKind) || (goal.count != null && !integer(goal.count, 1, 99))) fail('请选择类型和数量');
        break;
      case 'loss_limit':
        if (!integer(goal.count!, 0, 99)) fail('请设置友军损失上限');
        break;
      case 'destroy_train': case 'destroy_train_carriage': {
        const train = data.trains?.find(t => t.id === goal.trainId && t.sideId === 'enemy');
        if (!train || (goal.kind === 'destroy_train_carriage' && !train.carriages.some(c => c.id === goal.carriageId))) fail('请指定敌方列车或车厢');
        break;
      }
      case 'evac': {
        if (bonus && plan.settlement !== 'choice') fail('可选撤离需要允许继续');
        if (!integer(goal.exitDir!, 0, 5) || goal.radius !== 0) fail('请设置单格撤离点和方向');
        const parity = data.rowParityOffset ?? 0;
        const out = axialToOffset(neighbor(offsetToAxial(goal.at, parity), goal.exitDir!), parity);
        const tile = data.tiles[out.row]?.[out.col];
        if (tile) fail('撤离方向必须指向地图外');
        break;
      }
      default: fail('未知条件类型');
    }
    if (bonus?.offerTurn != null && !integer(bonus.offerTurn, 2, lastOfferTurn(plan, goal))) {
      throw Error('中途邀请最早在第 2 回合出现，须在主目标期限内且留足完成回合');
    }
  }
}

export function copyAreaProgress(value?: AreaProgress): AreaProgress | undefined {
  return value && { ...value, goals: value.goals.map(g => ({ ...g })) };
}

function present(u: Unit): boolean {
  return !u.destroyed && !u.mountedOnUnitId && !isAbandonedTank(u) && !isAbandonedATGun(u)
    && !isAttachedATGunCrew(u) && (!u.trainCar || u.trainCar.presence === 'present');
}

function satisfied(m: LoadedMission, goal: AreaGoal): boolean {
  const center = offsetToAxial(goal.at, m.data.rowParityOffset ?? 0);
  const inside = (u: Unit) => present(u) && unitOccupiedHexes(u).some(p => hexDistance(center, p) <= goal.radius);
  if (!inside(m.playerTank ?? m.sherman) && !(goal.allowAllies && m.allies.some(inside))) return false;
  return goal.kind === 'reach' || !m.enemies.some(inside);
}

export function areaInvitation(m: LoadedMission) {
  const plan = m.data.objective?.area;
  const i = plan?.optional.findIndex(g => g.offerTurn != null) ?? -1;
  if (!plan || i < 0) return undefined;
  const slot = i + mainCount(plan);
  return { slot, goal: plan.optional[i], status: m.areaProgress?.goals[slot] };
}

export function awaitingDecision(status?: GoalProgress): boolean {
  return status?.offer === 'pending' || status?.offer === 'deferred';
}

export function decideAreaInvitation(m: LoadedMission, turn: number, choice: 'accepted' | 'declined' | 'deferred'): boolean {
  const entry = areaInvitation(m);
  if (!entry?.status || entry.goal.offerTurn !== turn || !awaitingDecision(entry.status)
      || m.areaProgress?.awarded != null || entry.status.offer === choice) return false;
  entry.status.offer = choice;
  return true;
}

export function areaStars(plan: AreaPlan, progress: AreaProgress, remaining = false): number {
  return plan.optional.reduce((sum, goal, i) => {
    const status = progress.goals[i + mainCount(plan)];
    if (goal.offerTurn != null && status.offer !== 'accepted') return sum;
    // A surviving protection bonus is worth stars on withdrawal, not a reason to delay victory.
    const secured = !!status.completed || (untilSettlement(goal) && !status.expired && areaMainComplete(plan, progress));
    const include = remaining ? !secured && !status.expired && !untilSettlement(goal) : secured;
    return sum + (include ? goal.stars : 0);
  }, 0);
}

export function canSettleArea(m: LoadedMission): boolean {
  const p = m.areaProgress;
  const plan = m.data.objective.area;
  return !!p && p.awarded == null && plan?.settlement === 'choice' && areaMainComplete(plan, p);
}

/** Use the existing mission predicates for objectives whose rules already exist. */
type ObjectiveTest = (o: MissionObjective, m: LoadedMission) => boolean;
function checkCondition(m: LoadedMission, g: AreaGoal, state: GoalProgress, turn: number, tick: boolean, test: ObjectiveTest): boolean {
  const unit = areaUnit(m, g);
  const lost = (u: Unit) => u.destroyed || isAbandonedTank(u) || isAbandonedATGun(u);
  const survived = () => {
    if (!tick || untilSettlement(g)) return false;
    if (g.deadline != null) return turn === g.deadline;
    return ++state.streak >= g.rounds;
  };
  switch (g.kind) {
    case 'reach': return satisfied(m, g);
    case 'capture': return tick && satisfied(m, g);
    case 'hold':
      if (!tick) return false;
      state.streak = satisfied(m, g) ? state.streak + 1 : 0;
      return state.streak >= g.rounds;
    case 'protect': case 'escort':
      if (!unit || lost(unit)) { state.expired = true; return false; }
      if (g.kind === 'protect') return survived();
      return present(unit) && unitOccupiedHexes(unit).some(p => hexDistance(p, offsetToAxial(g.at, m.data.rowParityOffset ?? 0)) <= g.radius);
    case 'loss_limit':
      state.current = m.allies.filter(u => u.id.startsWith('ally_') && lost(u)).length;
      if (state.current > g.count!) { state.expired = true; return false; }
      return survived();
    case 'finish_by': return areaMainComplete(m.data.objective.area!, m.areaProgress);
    case 'survive': return survived();
    case 'destroy_unit': return !!unit && lost(unit);
    case 'destroy_all_enemies': return test({ type: g.kind }, m);
    case 'destroy_kind':
      if (g.count != null) state.current = m.enemies.filter(u => u.kind === g.unitKind && u.destroyed && !isAttachedATGunCrew(u)).length;
      return test({ type: g.kind, kind: g.unitKind, count: g.count }, m);
    case 'destroy_train': case 'destroy_train_carriage': {
      if (test({ type: g.kind, trainId: g.trainId, carriageId: g.carriageId }, m)) return true;
      const cars = m.trains?.find(t => t.id === g.trainId)?.carriages;
      if (cars?.some(c => !c.destroyed && c.trainCar.presence === 'exited' &&
          (g.kind === 'destroy_train' || c.id === g.carriageId))) state.expired = true;
      return false;
    }
    case 'evac': return !!(m.playerTankEvacuated || m.shermanEvacuated);
  }
}

/** Only an unlocked exit can end the battle. A bonus exit requires a completed main objective. */
export function areaExit(m: LoadedMission): MissionObjective | undefined {
  const plan = m.data.objective.area;
  if (!plan) return;
  const progress = m.areaProgress;
  const goals = areaGoals(plan);
  const i = goals.findIndex(g => g.kind === 'evac');
  if (i < 0 || !areaFlagVisible(goals[i], progress?.goals[i]) || awaitingDecision(progress?.goals[i])) return;
  if (i >= mainCount(plan) ? !areaMainComplete(plan, progress)
    : i === 1 && plan.mode !== 'any' && !progress?.goals[0].completed) return;
  return { type: 'destroy_kind_evac', evacAt: goals[i].at, evacExitDir: goals[i].exitDir };
}

/** Called only after global defeat checks. Each end-of-round snapshot can count once. */
export function checkArea(m: LoadedMission, turn: number, roundEnd: boolean, withdraw: boolean, test: ObjectiveTest): MissionOutcome {
  const plan = m.data.objective.area!;
  if (plan.protectAlly != null) {
    const ally = m.allies.find(u => u.id === 'ally_' + plan.protectAlly);
    if (!ally || ally.destroyed || isAbandonedTank(ally) || isAbandonedATGun(ally)) return 'defeat';
  }
  const goals = areaGoals(plan);
  const progress: AreaProgress = m.areaProgress ?? (m.areaProgress = {
    goals: goals.map(() => ({ streak: 0 })), lastRound: 0,
  });
  if (progress.awarded != null) return 'victory';
  const tick = roundEnd && progress.lastRound < turn;
  const secondLocked = areaLocked(plan, progress, 1);
  for (const [index, goal] of goals.entries()) {
    const state = progress.goals[index];
    if (state.completed || state.expired || state.skipped) continue;
    const invitation = plan.optional[index - mainCount(plan)]?.offerTurn;
    if (invitation != null && state.offer !== 'accepted') {
      // Only the designated player turn can open an invitation. Never credit a prior visit.
      if (!state.offer && turn === invitation && !roundEnd) state.offer = 'pending';
      if (state.offer !== 'declined' && (turn > invitation || (turn === invitation && roundEnd))) state.offer = 'missed';
      continue;
    }
    if (!(index === 1 && secondLocked) && (goal.deadline == null || turn <= goal.deadline)
        && checkCondition(m, goal, state, turn, tick, test)) {
      if (!areaUsesDuration(goal)) state.streak = 1;
      state.completed = turn;
    }
    if (!state.completed && goal.deadline != null && (turn > goal.deadline || (tick && turn === goal.deadline))) state.expired = true;
  }
  if (tick) progress.lastRound = turn;
  const mains = progress.goals.slice(0, mainCount(plan));
  if (plan.mode === 'any' ? mains.every(s => s.expired) : mains.some(s => s.expired)) return 'defeat';
  if (!areaMainComplete(plan, progress)) return 'ongoing';
  if (plan.mode === 'any') for (const s of mains) if (!s.completed && !s.expired) s.skipped = true;
  if (plan.settlement === 'choice' && !withdraw && !m.playerTankEvacuated && !m.shermanEvacuated
      && areaStars(plan, progress, true)) return 'ongoing';
  plan.optional.forEach((goal, i) => {
    const state = progress.goals[mainCount(plan) + i];
    if (untilSettlement(goal) && !state.expired && (goal.offerTurn == null || state.offer === 'accepted')) state.completed = turn;
  });
  progress.awarded = areaStars(plan, progress);
  return 'victory';
}

/** Keep original slots even when an earlier objective disappears. */
export function areaFlagLetter(slot: number): string {
  return 'ABCD'[slot];
}

export function areaFlagVisible(goal: AreaGoal, state?: GoalProgress): boolean {
  if (state?.completed || state?.expired || state?.skipped) return false;
  return !('offerTurn' in goal && goal.offerTurn != null) || awaitingDecision(state) || state?.offer === 'accepted';
}

function activeGoals(m: LoadedMission) {
  const plan = m.data.objective.type === 'area' && m.data.objective.area;
  if (!plan) return [];
  return areaGoals(plan).map((goal, slot) => ({
    slot, goal, bonus: slot >= mainCount(plan), status: m.areaProgress?.goals[slot],
  })).filter(({ slot, goal, status }) => !areaLocked(plan, m.areaProgress, slot) && areaFlagVisible(goal, status));
}

export function activeAreaFlags(m: LoadedMission) {
  return activeGoals(m).filter(({ goal }) => areaUsesCell(goal))
    .map(entry => {
      const center = offsetToAxial(entry.goal.at, m.data.rowParityOffset ?? 0);
      // The playable exit hex still owns the hint and movement check. Only its marker is off-map.
      const marker = entry.goal.kind === 'evac' ? neighbor(center, entry.goal.exitDir!) : center;
      return { ...entry, center, marker };
    });
}

/** No last-known position is cached. Hidden units must not produce a marker, inspect hint or camera target. */
export function visibleAreaUnits(m: LoadedMission, visible: (unit: Unit) => boolean) {
  const points = [];
  for (const entry of activeGoals(m)) {
    const g = entry.goal;
    const unit = g.kind === 'destroy_train' || g.kind === 'destroy_train_carriage'
      ? m.trains?.find(t => t.id === g.trainId)?.carriages.find(c => !c.destroyed && c.trainCar.presence === 'present'
        && (g.kind === 'destroy_train' || c.id === g.carriageId) && visible(c))
      : areaUnit(m, g);
    if (unit && present(unit) && visible(unit)) points.push({ ...entry, unit, center: unit.pos });
  }
  return points;
}

export function areaTileHints(m: LoadedMission, pos: Axial, en: boolean, visible?: (unit: Unit) => boolean) {
  const hints = activeAreaFlags(m).filter(({ center, goal }) => hexDistance(center, pos) <= goal.radius)
    .map(({ slot, goal, status, center, bonus }) => {
      const title = awaitingDecision(status) ? (en ? 'Invitation pending' : '待接受邀请')
        : bonus ? (en ? 'Bonus' : '可选目标') : (en ? 'Main' : '主目标');
      const location = !goal.radius ? '' : hexDistance(center, pos) === 0
        ? (en ? ' · Center' : ' · 区域中心') : (en ? ' · In range' : ' · 范围内');
      const who = goal.allowAllies ? (en ? 'You or an ally' : '主角或友军') : (en ? 'You' : '主角');
      const where = goal.radius ? (en ? 'the marked area' : '标记区域') : (en ? 'this hex' : '此格');
      const when = goal.kind === 'hold'
        ? (en ? 'at the end of ' + goal.rounds + ' consecutive rounds' : '连续 ' + goal.rounds + ' 个回合结束时')
        : (en ? 'at round end' : '回合结束时');
      const rule = goal.kind === 'escort' || goal.kind === 'evac' ? areaConditionHint(goal, en)
        : goal.kind === 'reach'
        ? (en ? who + ' must enter ' + where + '.' : '让' + who + '进入' + where + '即可完成。')
        : en ? who + ' must occupy ' + where + ' with no enemies present ' + when + '.'
          : when + '，' + who + '须在' + where + '内，且其中没有敌军。';
      return { slot, bonus, kind: goal.kind, title: title + location + ' · ' + areaGoalText(goal, en, status, slot),
        rule: (awaitingDecision(status) ? (en ? 'Accept first. ' : '须先接受邀请。') : '') + rule };
    });
  if (visible) for (const { slot, bonus, goal, status, unit } of visibleAreaUnits(m, visible)) {
    if (!unitOccupiedHexes(unit).some(p => hexDistance(p, pos) === 0) || hints.some(h => h.slot === slot)) continue;
    const prefix = awaitingDecision(status) ? (en ? 'Invitation pending' : '待接受邀请')
      : bonus ? (en ? 'Bonus' : '可选目标') : (en ? 'Main' : '主目标');
    hints.push({ slot, bonus, kind: goal.kind, title: prefix + ' · ' + areaGoalText(goal, en, status, slot),
      rule: areaConditionHint(goal, en) });
  }
  return hints;
}

export const areaKindNames: Record<AreaGoal['kind'], [string, string]> = {
  reach: ['抵达', 'Reach'], capture: ['占领', 'Capture'], hold: ['坚守', 'Hold'],
  protect: ['保护友军', 'Protect ally'], escort: ['护送友军', 'Escort ally'], survive: ['生存', 'Survive'],
  loss_limit: ['友军损失', 'Allies lost'], destroy_unit: ['消灭敌军', 'Eliminate enemy'],
  destroy_kind: ['消灭指定类型', 'Eliminate by type'], destroy_all_enemies: ['消灭全部敌军', 'Eliminate all enemies'],
  destroy_train: ['摧毁列车', 'Destroy train'], destroy_train_carriage: ['摧毁车厢', 'Destroy carriage'],
  evac: ['撤离', 'Exit'], finish_by: ['限时完成主目标', 'Finish main objective'],
};

export function areaConditionHint(goal: AreaGoal, en: boolean): string {
  if (untilSettlement(goal)) return goal.kind === 'protect'
    ? (en ? 'Keep this ally alive until victory.' : '保护该友军直到胜利结算，弃车也算失败。')
    : (en ? 'Stay within the loss limit until victory.' : '直到胜利结算，初始友军损失不得超过上限。');
  if (areaUsesDuration(goal) && goal.kind !== 'hold') {
    const action = goal.kind === 'protect' ? (en ? 'Protect this ally' : '保护该友军')
      : goal.kind === 'loss_limit' ? (en ? 'Stay within the loss limit' : '保持损失不超限') : (en ? 'Survive' : '主角存活');
    return action + (en ? ' for ' + goal.rounds + ' rounds after activation.' : '满 ' + goal.rounds + ' 回合，从任务生效时算起。');
  }
  if (goal.kind === 'finish_by' && goal.deadline == null) return en ? 'Complete the main objective.' : '完成主目标即可获星，不限回合。';
  switch (goal.kind) {
    case 'reach': return en ? 'Enter the marked area.' : '进入标记区域即可，已在范围内也算达成。';
    case 'capture': return en ? 'Control the area at round end.' : '回合末控制标记区域，区内须无敌军。';
    case 'hold': return en ? 'Hold at consecutive round ends.' : '连续在回合末控制区域，中断会重置进度。';
    case 'protect': return en ? 'Keep the designated ally until the indicated round ends.' : '指定友军须存活至所示回合结束，弃车也算失败。';
    case 'escort': return en ? 'The designated ally must enter the area.' : '指定友军进入标记区域即达成，主角不能代替。';
    case 'finish_by': return en ? 'Complete the main objective by the deadline.' : '在截止回合结束前满足主目标即可获星。';
    case 'survive': return en ? 'Survive through the indicated round.' : '主角存活至所示回合结束即可。';
    case 'loss_limit': return en ? 'Losses among starting allies only.' : '到指定回合末，初始友军损失不得超过上限。';
    case 'destroy_unit': return en ? 'Only the marked enemy counts.' : '仅指定敌军有效，同类单位不能代替。';
    case 'destroy_kind': return en ? 'Counts the entire battle.' : '按整场战斗累计，友军贡献也计入。';
    case 'destroy_all_enemies': return en ? 'Includes reinforcements already present.' : '包含已经入场的增援。';
    case 'destroy_train': case 'destroy_train_carriage': return en ? 'Complete before the target exits.' : '须在指定目标离场前完成。';
    case 'evac': return en ? 'Drive off the map toward the flag. Stopping on this hex does not count.' : '从此格沿箭头驶出地图才算撤离，停在此格不能完成。';
  }
}

export function areaGoalText(goal: AreaGoal | AreaBonus, en: boolean, state?: GoalProgress, slot: number | 'editor' = 0): string {
  const verb = goal.kind === 'finish_by' && goal.deadline == null
    ? (en ? 'Complete main objective' : '完成主目标') : areaKindNames[goal.kind][en ? 1 : 0];
  if ('offerTurn' in goal && goal.offerTurn != null) {
    if (!state?.offer) return en ? 'T' + goal.offerTurn + ' invitation · ' + verb : '第' + goal.offerTurn + '回合邀请 · ' + verb;
    if (state.offer === 'declined') return en ? 'Declined · ' + verb : '已拒绝 · ' + verb;
    if (state.offer === 'missed') return en ? 'Missed · ' + verb : '已错过 · ' + verb;
  }
  const span = goal.radius ? (en ? ' r' + goal.radius : ' 半径' + goal.radius + '格') : '';
  const count = areaUsesDuration(goal) ? ' ' + (state?.streak ?? 0) + '/' + goal.rounds + (en ? ' rounds' : '回合') : '';
  const who = goal.allowAllies ? (en ? ' Allies OK' : ' 含友军') : '';
  const end = state?.completed ? ' ✓' : state?.skipped ? (en ? ' Skipped' : ' 已跳过') : state?.expired ? (en ? ' Failed' : ' 未达成')
    : untilSettlement(goal) ? (en ? ' until victory' : ' 至结算')
    : goal.deadline == null ? (slot === 'editor' ? (en ? ' · No deadline' : ' · 不限回合') : '')
    : ['protect', 'survive', 'loss_limit'].includes(goal.kind) ? (en ? ' through T' + goal.deadline : ' 至第' + goal.deadline + '回合末')
    : en ? ' by T' + goal.deadline : ' · 截至第' + goal.deadline + '回合';
  const target = slot === 'editor' ? (areaUsesCell(goal) ? '(' + goal.at.col + ',' + goal.at.row + ')' : '')
    : en ? 'Flag ' + areaFlagLetter(slot) : areaFlagLetter(slot) + ' 旗';
  const id = slot !== 'editor' ? areaFlagLetter(slot)
    : goal.unitIndex == null || goal.unitIndex < 0 ? '?' : '#' + (goal.unitIndex + 1);
  switch (goal.kind) {
    case 'protect': case 'destroy_unit': return verb + ' ' + id + count + end;
    case 'escort': return verb + ' ' + id + (en ? ' to ' : ' 至 ') + target + span + end;
    case 'evac': return slot === 'editor' ? (en ? 'Exit from ' : '从 ') + target + (en ? '' : ' 驶出') + end
      : (en ? 'Drive off map toward ' : '朝 ') + target + (en ? '' : ' 驶出地图') + end;
    case 'finish_by': case 'survive': case 'destroy_all_enemies': return verb + count + end;
    case 'loss_limit': return verb + ' ' + (state?.current ?? 0) + '/' + goal.count + (en ? ' max' : ' 上限') + count + end;
    case 'destroy_kind': {
      const name = LANG_DB['unit.name.' + goal.unitKind]?.[en ? 'en' : 'zh'] ?? goal.unitKind ?? '?';
      return (en ? 'Eliminate ' : '消灭') + (goal.count == null ? (en ? 'all ' : '全部') : '')
        + name + (goal.count == null ? '' : ' ' + (state?.current ?? 0) + '/' + goal.count) + end;
    }
    case 'destroy_train': return verb + ' ' + (goal.trainId ?? '?') + end;
    case 'destroy_train_carriage': return verb + ' ' + (goal.carriageId ?? '?') + end;
    default: return verb + ' ' + target + span + count + who + end;
  }
}
