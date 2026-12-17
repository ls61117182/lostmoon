import type { CampaignDefinition } from './CampaignDB';
import { stitchCampaignMissions, type StitchedCampaignData } from './CampaignRuntime';
import { hideFutureSegments } from './CampaignRoutes';
import { newAreaGoal, type AreaProgress } from './AreaObjectives';
import type { MissionData, TileDef } from './types';
import { drawCampaignUpgradeCandidates, type CampaignUpgradeTrial } from './CampaignUpgrade';
import type { CampaignUpgradeId } from './CampaignUpgradeDB';
import { RNG } from './Dice';

export interface NormandyState {
  standard?: import('./StandardCampaign').StandardRun;
  seed: number;
  stars: number[];
  villageIntel: boolean;
  exitIntel: boolean;
  swapEarned: boolean;
  swappedSlot?: number;
}

const names = ['突破外围', '受困的友军', '最后的撤离'];
const titles = ['Breakthrough', 'Trapped Allies', 'Last Exit'];
export function normandyTitle(stage: number, en: boolean) {
  return (stage + 1) + ' · ' + (en ? titles : names)[stage];
}

export function normandyBrief(en: boolean) {
  return (en ? [
    'Breakthrough · Exit east. Scout B for village intel. First two stages grant 1 supply plus 1 per star.',
    'Trapped Allies · Reach the village square in time and keep the ally alive until withdrawal. Scout for intel or a new upgrade option.',
    'Last Exit · Reach the extraction point. Leave immediately or stay for more stars.',
  ] : [
    '突破外围 · 向东撤离。绕行 B 获取村庄情报。前两战通关各得 1 物资，每颗星另加 1。',
    '受困的友军 · 限时赶到村庄广场，保护友军至撤离。可绕行获取情报或一次更换强化候选的机会。',
    '最后的撤离 · 抵达接应点后可立即撤离，也可留下争取额外评价。',
  ]).join('\n');
}

export function normandyMissions(): MissionData[] {
  const terrain: Record<string, TileDef['t']> = {
    '.': 'f', '#': 'F', '~': 'm', '=': 'r', '+': 'ur', 'o': 'u', 'H': 'ui', 'h': 'ud',
  };
  const reach = (col: number, row: number) => newAreaGoal({ col, row });
  function map(id: string, stage: number, rows: string[], enemies: number[][]): MissionData {
    const cols = rows[0].length;
    const gate = { col: cols - 1, row: 2 };
    return {
      id, name: names[stage], description: normandyBrief(false).split('\n')[stage], theater: 'europe',
      season: 'summer', weather: 'clear', cols, rows: rows.length,
      tiles: rows.map(row => Array.from(row, code => code === '='
        ? { t: 'r' as const, rd: '100100' } : { t: terrain[code] })),
      sherman: { kind: 'sherman', faction: 'usa', facing: 0, at: { col: 0, row: 2 } },
      enemies: enemies.map(([col, row]) => ({ kind: 'german_infantry', at: { col, row }, facing: 3 })),
      roundEvents: [],
      objective: { type: 'area', evacAt: gate, evacExitDir: 0, area: {
        main: { ...newAreaGoal(gate), kind: 'evac', exitDir: 0 }, optional: [], settlement: 'immediate',
      } },
    };
  }
  const first = map('normandy_perimeter', 0, ['#...##', '.#...~', '======', '.~.#..', '#..#.#'], [[4, 1]]);
  first.objective.area!.optional = [{ ...reach(2, 0), stars: 1 }];

  const village = map('normandy_village', 1, ['#..+oH.', '.Ho+oh.', '==+++==', '.ho+oH.', '~.o+..#'], [[5, 2], [4, 4]]);
  village.weather = 'rain';
  village.allies = [{ kind: 'american_infantry', faction: 'usa', at: { col: 3, row: 1 }, facing: 0 }];
  village.roundEvents = [{ turns: [3], effectType: 'commander_extra' }];
  village.objective.area = {
    main: { ...reach(3, 2), deadline: 6 }, mode: 'then', second: village.objective.area!.main,
    protectAlly: 0, settlement: 'immediate',
    optional: [{ ...reach(2, 0), stars: 1 }, { ...reach(2, 4), stars: 1 }],
  };
  const end = map('normandy_exit', 2, ['..#..#.', '#.~..#.', '=======', '.#...~.', '#..#..#'], [[4, 1], [6, 4]]);
  end.weather = 'fog';
  end.objective = { type: 'area', area: {
    main: reach(5, 2), settlement: 'choice',
    optional: [{ ...reach(4, 0), stars: 1 }, { ...reach(4, 4), kind: 'hold', rounds: 2, stars: 2 }],
  } };
  return [first, village, end];
}

export function buildNormandy(campaign: CampaignDefinition): StitchedCampaignData {
  const runtime = hideFutureSegments(stitchCampaignMissions(campaign, normandyMissions()));
  runtime.normandy = { seed: Date.now() >>> 0, villageIntel: false, exitIntel: false, swapEarned: false, stars: [] };
  return runtime;
}

export function settleNormandy(state: NormandyState, stage: number, progress: AreaProgress | undefined, trial?: CampaignUpgradeTrial | null) {
  if (progress?.awarded == null || stage !== state.stars.length || stage > 1) return;
  state.stars.push(progress.awarded);
  if (stage === 0) state.villageIntel = !!progress.goals[1].completed;
  else {
    state.exitIntel = !!progress.goals[2].completed;
    state.swapEarned = !!progress.goals[3].completed && trial?.mode !== 'pool';
  }
}

export function normandyOffer(state: NormandyState, stage: number, acquired: CampaignUpgradeId[], trial: CampaignUpgradeTrial | null) {
  // Draw a fourth distinct option only for the reward. Reconstruct the same hand after a reload.
  const slot = stage === 2 && state.swapEarned ? state.swappedSlot : undefined;
  const cards = drawCampaignUpgradeCandidates(new RNG(state.seed + stage), acquired, slot == null ? 3 : 4, trial);
  if (slot != null && cards.length === 4) cards[slot] = cards.pop()!;
  if (stage === 0 && !trial && state.standard?.opening === 'support') return cards.slice(0, 2);
  return cards;
}

export function normandySubtitle(state: NormandyState, stage: number, en: boolean) {
  if (stage === 1 && state.villageIntel) return en ? 'Intel · Rain. Reach A by turn 6. Commander bonus after turn 3.'
    : '侦察情报 · 村庄有雨，最迟第 6 回合抵达 A，第 3 回合末车长额外指挥';
  if (stage === 2 && state.exitIntel) return en ? 'Intel · Fog. Reach A, then withdraw or hold C for 2 rounds.'
    : '侦察情报 · 终点有雾，抵达 A 可撤离，南侧田野需坚守 2 回合';
  return '';
}

export function normandyHints(stage: number, progress: AreaProgress | undefined, turn: number, pool: boolean, en: boolean) {
  const done = (slot: number) => !!progress?.goals[slot]?.completed;
  if (stage === 0) return [done(1) ? (en ? 'Intel · Rain, rescue by T6' : '情报 · 下战有雨，救援限 6 回合')
    : (en ? 'B · Village intel +1 supply' : 'B · 村庄情报、物资 +1')];
  if (stage === 1) return [
    turn <= 3 ? (en ? 'End T3 · Commander bonus' : '第 3 回合末 · 车长额外指挥') : '',
    (done(2) ? (en ? 'C · Fog ahead' : 'C · 下战有雾') : (en ? 'C · Intel' : 'C · 情报')) +
    (pool ? (en ? '   D · Star + supply' : '   D · 加星和物资') : done(3) ? (en ? '   D · Swap earned' : '   D · 已获换牌') : (en ? '   D · Swap' : '   D · 下战换牌')),
  ].filter(Boolean);
  return [];
}
