import type { MissionData } from './types';
import type { TurnEndEventRow } from './TurnEndEventDB';
import { validateAreaPlan } from './AreaObjectives';
import { validateRoundEvents } from './RoundEvents';
import { loadMission } from './MissionLoader';
import { RNG } from './Dice';

export function parseEditorSeed(text: string): number | undefined {
  const value = text.trim();
  if (!value) return undefined;
  if (!/^[0-9]+$/.test(value) || Number(value) < 1 || Number(value) > 0xffffffff)
    throw Error('固定种子请填写 1 至 4294967295 的整数，或留空');
  return Number(value);
}

export function checkChallenge(m: MissionData) {
  const tank = m.playerTank ?? m.sherman;
  if (!tank) throw Error('缺少玩家坦克');
  if (m.fixedSeed !== undefined && (typeof m.fixedSeed !== 'number' || parseEditorSeed(String(m.fixedSeed)) !== m.fixedSeed))
    throw Error('fixedSeed 必须是正整数');
  if (tank.turretDamaged !== undefined && typeof tank.turretDamaged !== 'boolean') throw Error('炮塔受损必须是布尔值');
  if (tank.fireLevel !== undefined && (!Number.isInteger(tank.fireLevel) || tank.fireLevel < 0 || tank.fireLevel > 3))
    throw Error('初始着火等级应为 0 至 3');
  if (m.objective.type === 'area') validateAreaPlan(m);
  const errors = validateRoundEvents(m.roundEvents);
  if (errors.length) throw Error(errors[0]);
  loadMission(JSON.parse(JSON.stringify(m)), new RNG(m.fixedSeed ?? 1), { hardcore: true });
}

export function readChallengePackage(text: string, effects: readonly string[]) {
  let data: {mission: MissionData; turnEndEvents?: TurnEndEventRow[]};
  try { data = JSON.parse(text); } catch { throw Error('请粘贴完整的关卡包 JSON'); }
  const m = data?.mission;
  if (!m || !m.objective || !Array.isArray(m.enemies) || !Array.isArray(m.tiles)
      || !Number.isInteger(m.cols) || !Number.isInteger(m.rows) || m.rows < 1 || m.cols < 1
      || m.tiles.length !== m.rows || m.tiles.some(r => !Array.isArray(r) || r.length !== m.cols))
    throw Error('请检查 mission、目标、敌军及地图行列数');
  if (m.multiRegion) throw Error('挑战导入仅支持单区地图');
  if (!['destroy_all_enemies','destroy_kind','destroy_kind_evac','exit_from_edge','area'].includes(m.objective.type))
    throw Error('不支持的任务目标类型');
  if ([m.id,m.name,m.description].some(v => v != null && typeof v !== 'string')) throw Error('关卡编号、名称和说明应为文本');
  const events = data.turnEndEvents ?? [];
  if (!Array.isArray(events)) throw Error('回合随机事件应为数组');
  events.forEach((ev,i) => {
    if (!ev || !effects.includes(ev.effectType) || !Number.isInteger(ev.sumMin) || !Number.isInteger(ev.sumMax)
        || ev.sumMin < 2 || ev.sumMax > 12 || ev.sumMin > ev.sumMax)
      throw Error('请检查回合随机事件第 ' + (i+1) + ' 项');
  });
  checkChallenge(m);
  return {mission:m, turnEndEvents:events};
}
