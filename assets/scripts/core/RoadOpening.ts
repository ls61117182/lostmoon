import { completeCrewStage, copyCrewArchive, type CrewArchive } from './CampaignCrew';
import { RNG } from './Dice';
import { getActiveSaveKey } from './SaveSlot';

export const openings = [
  { id: 'regular', zh: '新编组', en: 'Recruits', cleared: 0,
    benefit: ['重点培养一人，存活通关一次即可晋升王牌', 'One trainee reaches Elite after one victory.'],
    cost: ['全员新兵出发，点击下方车长或驾驶员选择培养对象', 'All start as recruits. Select the commander or driver below.'] },
  { id: 'scout', zh: '经验车长', en: 'Veteran commander', cleared: 0,
    benefit: ['老兵车长自带协调，每战首回合杂项骰 +1', 'Veteran commander with Coordination · +1 misc die on turn one.'],
    cost: ['其余初始乘员晋升需要多存活一战', 'Other original crew need one extra victory to advance.'] },
  { id: 'driver', zh: '熟练驾驶组', en: 'Drivers', cleared: 0,
    benefit: ['老兵驾驶员自带灵活机动，移动骰 2 可前进', 'Veteran driver with Maneuver · advance on a movement roll of 2.'],
    cost: ['初始炮手晋升需要多存活一战', 'The original gunner needs one extra victory to advance.'] },
  { id: 'support', zh: '后勤组', en: 'Support', cleared: 1,
    benefit: ['首次进入训练营时额外获得 2 份物资', 'Gain 2 extra supplies at the first camp.'],
    cost: ['首战随机强化由三选一变为二选一', 'Choose from two random upgrades in the first battle.'] },
  { id: 'command', zh: '指挥组', en: 'Command', cleared: 3,
    benefit: ['无线电联络范围从 4 格扩大至 6 格', 'Radio contact range increases from 4 to 6 hexes.'],
    cost: ['仅原车长在岗时生效，仍需友军可见', 'Requires the original commander and a visible ally.'] },
  { id: 'veteran', zh: '老兵组', en: 'Veterans', cleared: 5,
    benefit: ['随机两名老兵，至少一人为车长或驾驶员', 'Two veterans, including the commander or driver.'],
    cost: ['每次补员额外消耗 1 份物资', 'Each replacement costs 1 additional supply.'] },
] as const;
export type OpeningId = typeof openings[number]['id'];

export function roadOpening(id?: string) {
  return openings.find(o => o.id === id) ?? openings[0];
}

// Preview a copy. Commit only once, without advancing battle or equipment RNG.
export type TrainingFocus = 1 | 4;
export function previewOpening(book: CrewArchive, id: OpeningId, seed: number, focus: TrainingFocus = 1, practice = false) {
  const draft = copyCrewArchive(book);
  if (draft.stage !== 1 || draft.background) return draft;
  draft.background = id;
  const team = draft.members.filter(m => m.assigned && m.alive);
  if (id === 'veteran') {
    const rng = new RNG(seed ^ 0x6b83a51d);
    const specialists = team.filter(m => m.slot === 1 || m.slot === 4);
    const first = rng.pick(specialists.length ? specialists : team);
    if (first) first.initialLevel = 'veteran';
    const remaining = team.filter(m => m !== first);
    if (remaining.length) rng.pick(remaining).initialLevel = 'veteran';
  }
  for (const m of team) {
    if (id === 'regular' && m.slot === focus) m.growth = 'fast';
    if (id === 'scout' && m.slot !== 1 || id === 'driver' && m.slot === 2) m.growth = 'slow';
    if (id === 'scout' && m.slot === 1 || id === 'driver' && m.slot === 4) {
      m.initialLevel = 'veteran';
      m.specialty = id === 'scout' ? 'coordination' : 'maneuver';
    }
  }
  if (practice) {
    // A single practice sortie starts at the second deployment for all backgrounds.
    completeCrewStage(draft, 0);
    draft.stage = draft.campaignLength = 2;
    for (const m of team) m.served.push(2);
  }
  return draft;
}

// Unlocks only gate the initial choice.
export function roadProgress(cleared = 0): number {
  try {
    const key = getActiveSaveKey() + ':western_road_clear_v1';
    const value = Number(localStorage.getItem(key));
    const best = Number.isInteger(value) && value >= 0 && value <= 5 ? value : 0;
    if (cleared <= best || cleared > 5 || !Number.isInteger(cleared)) return best;
    localStorage.setItem(key, String(cleared));
    return cleared;
  } catch { return 0; }
}
