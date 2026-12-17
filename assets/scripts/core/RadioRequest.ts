import type { LoadedMission } from './MissionLoader';
import { isAIActorUnit } from './EnemyAI';
import { hexDistance, neighbor } from './HexGrid';
import { isFootUnit, isTankUnit, type Axial, type Unit } from './types';
import { activeAreaFlags } from './AreaObjectives';

export type RadioIntent = 'advance' | 'hold' | 'support';
export interface RadioRequest {
  turn: number;
  recipient: string;
  intent: RadioIntent;
  goal: Axial;
}
export const RADIO_RANGE = 4;
export function radioRange(book?: import('./CampaignCrew').CrewArchive | null) {
  return book?.background === 'command' && book.members.some(m => m.slot === 1 && m.alive && m.assigned && book.initial.includes(m.id))
    ? 6 : RADIO_RANGE;
}
export function radioName(intent: RadioIntent, en: boolean) {
  return intent === 'advance' ? (en ? 'Advance' : '推进') : intent === 'hold' ? (en ? 'Hold' : '坚守') : (en ? 'Support me' : '支援我');
}

export function radioBlock(m: LoadedMission, ally: Unit, hardcore: boolean, en: boolean, range = RADIO_RANGE): string {
  const player = m.sherman;
  if (m.data.multiRegion || !m.allies.includes(ally)) return en ? 'Unavailable' : '不在当前战区';
  if (!player.crew?.commander) return en ? 'Commander absent' : '车长不在岗';
  if (!player.stats.hasRadio || player.radioDamaged) return en ? 'Radio unavailable' : '无线电不可用';
  if (ally.destroyed || !isAIActorUnit(ally, hardcore) || (!isTankUnit(ally) && !isFootUnit(ally))
    || ally.kind === 'officer') return en ? 'Cannot act independently' : '无法独立行动';
  if (ally.suppressed || ally.paralyzed || ally.radioDamaged) return en ? 'Suppressed, immobilized or radio damaged' : '受压制、无法移动或无线电损坏';
  if (hexDistance(player.pos, ally.pos) > range) return en ? 'Out of range' : '超出联络范围';
  return '';
}

// Only use public mission markers. Never inspect enemy locations for a preview.
export function radioGoal(m: LoadedMission, ally: Unit, intent: RadioIntent, en: boolean) {
  if (intent === 'hold') return { goal: { ...ally.pos }, hint: en ? 'Stay on this hex. Other actions remain available.' : '留在当前格，仍可执行其他行动。' };
  if (intent === 'support') return { goal: { ...m.sherman.pos }, hint: en ? 'Approach your current hex and stop nearby.' : '靠近你现在所在的格子，到达相邻格后停下。' };
  const flag = activeAreaFlags(m).find(f => !f.bonus);
  if (flag) return { goal: { ...flag.center }, hint: (en ? 'Approach flag ' : '向主目标旗帜推进 · ') + 'ABCD'[flag.slot] };
  let goal = ally.pos;
  for (let i = 0; i < RADIO_RANGE; i++) goal = neighbor(goal, m.sherman.facing ?? 0);
  return { goal, hint: en ? 'Advance along your current facing.' : '沿你的当前车头方向推进。' };
}

export function requestFor(request: RadioRequest | undefined, turn: number, actor: Unit) {
  return request && request.turn === turn && request.recipient === actor.id && !actor.destroyed
    && !actor.suppressed && !actor.paralyzed && !actor.mountedOnUnitId ? request : undefined;
}

export function radioAllowsStep(order: RadioRequest, from: Axial, to: Axial) {
  const distance = hexDistance(from, order.goal);
  return order.intent !== 'hold' && distance > (order.intent === 'support' ? 1 : 0) && hexDistance(to, order.goal) < distance;
}
