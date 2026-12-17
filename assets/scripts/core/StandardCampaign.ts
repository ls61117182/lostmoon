import type { CampaignDefinition } from './CampaignDB';
import type { CrewArchive } from './CampaignCrew';
import type { LoadedMission } from './MissionLoader';
import type { ReportEntry } from './TurnReport';
import type { CampaignUpgradeId } from './CampaignUpgradeDB';
import { stitchCampaignMissions } from './CampaignRuntime';
import { hideFutureSegments } from './CampaignRoutes';
import { normandyMissions, type NormandyState } from './NormandyCampaign';
import { newAreaGoal, areaGoals, mainCount } from './AreaObjectives';
import type { MissionData } from './types';
import { getActiveSaveKey } from './SaveSlot';

export const roadChallenges = {
  rescue: { seed: 2401, zh: '雨中救援', en: 'Rain rescue',
    task: ['6 回合内抵达 A，保护友军并向东撤离', 'Reach A by turn 6 and keep the ally alive and exit east.'] },
  breakout: { seed: 2402, zh: '受损突围', en: 'Damaged turret',
    task: ['炮塔受损，5 回合内抵达 A，再向东撤离', 'Damaged turret. Reach A by turn 5, then exit east.'] },
} as const;
export type RoadChallenge = keyof typeof roadChallenges;

export interface StandardRun {
  challenge?: RoadChallenge;
  opening?: string;
  completed?: boolean;
  hard?: boolean;
  special?: boolean;
  pending?: boolean;
  stages: StageResult[];
  retries: number;
  pauses: number;
  resumes: number;
}

/** Per-account counts. An unexpected process exit is not an intentional abandonment. */
export function roadEvent(run: StandardRun, event: 'pauses' | 'resumes' | 'retries' | 'abandoned' | 'completed') {
  if (run.completed) return;
  if (event === 'completed') run.completed = true;
  else if (event !== 'abandoned') run[event]++;
  try {
    const key = getActiveSaveKey() + ':western_road_events_v1';
    const counts = JSON.parse(localStorage.getItem(key) ?? '{}');
    const stage = String(run.stages.length + 1);
    const bucket = counts[stage] ??= {};
    bucket[event] = (bucket[event] ?? 0) + 1;
    localStorage.setItem(key, JSON.stringify(counts));
  } catch { /* Local metrics must never block a transition. */ }
}
export interface StageResult {
  id: string;
  turns: number;
  stars: number;
  extraDice: number;
  goals: { kind: string; turn?: number; bonus: boolean }[];
  continued?: boolean;
  personal: number;
  allied: number;
  protectedAlly?: boolean;
  upgrade?: CampaignUpgradeId;
  effects: string[];
  crew: { name: { zh: string; en: string }; change: string }[];
  camp?: string;
  supplies?: number;
}

const roads = {
  contact: ['林间接触', 'First contact', '向东撤离，可绕行侦察 B', 'Exit east. Scout B for a star.'],
  crossing: ['河岸公路', 'River road', '普通 · 晴天 · 向东撤离 · 最多 1★', 'Normal · Clear · Exit east · Up to 1★'],
  heights: ['雨中高地', 'Rainy ridge', '困难 · 雨天 · 5 回合内抵达 A 再撤离 · 最多 2★', 'Hard · Rain · Reach A by turn 5 then exit · Up to 2★'],
  breach: ['穿越封锁', 'Breakthrough', '雾天 · 坚守 A 两回合再撤离 · 第 3 回合末额外指挥', 'Fog · Hold A twice then exit · Commander bonus after turn 3'],
  rescue: ['村庄救援', 'Village rescue', '救援 · 雨天 · 6 回合内抵达 A，保护友军至撤离 · 最多 2★', 'Rescue · Rain · Reach A by turn 6, protect ally until exit · Up to 2★'],
  relay: ['林地联络站', 'Woodland relay', '特殊 · 雾天 · 7 回合内坚守 A 两回合再撤离 · 最多 2★', 'Special · Fog · Hold A twice by turn 7 then exit · Up to 2★'],
  finale: ['最后的会战', 'Final engagement', '抵达 A，立即撤离或留下争取额外评价', 'Reach A, withdraw or stay for bonus stars.'],
};
export function roadText(id: string, en: boolean, brief = false) {
  return roads[id as keyof typeof roads]?.[(brief ? 2 : 0) + Number(en)] ?? id;
}
export function standardBrief(en: boolean) {
  return en ? 'Five stages · First contact → River road / Rainy ridge → Breakthrough → Rescue / Relay → Final engagement.\nChoose after stages 1 and 3. Preview maps show the first option. Each victory before the finale pays 1 supply plus 1 per star. Practice runs are separate and unsaved.'
    : '五战路线 · 林间接触 → 河岸公路或雨中高地 → 穿越封锁 → 村庄救援或林地联络站 → 最后的会战。\n第一、三战撤离后选路。预览展示普通及救援路线。前四战每战通关获得 1 物资，每星另加 1。固定挑战与残局为独立练习，不覆盖存档。';
}
export function standardMissions(run: Pick<StandardRun, 'hard' | 'special'> = {}) {
  const [contact, rescue, finale] = normandyMissions();
  const [road, breach] = normandyMissions();
  const reach = (col: number, row: number) => newAreaGoal({ col, row });
  const name = (m: MissionData, id: keyof typeof roads) => {
    m.id = id; m.name = roadText(id, false); m.description = roadText(id, false, true);
    return m;
  };
  // Keep entry and exit aligned across both alternatives. Each choice has its own terrain and goals.
  road.tiles.reverse();
  road.enemies[0].at = { col: 4, row: 3 };
  road.objective.area!.optional = [{ ...reach(3, 4), stars: 1 }];
  if (run.hard) {
    road.weather = 'rain';
    road.enemies.push({ ...road.enemies[0], at: { col: 4, row: 0 } });
    const plan = road.objective.area!;
    plan.second = plan.main; plan.mode = 'then';
    plan.main = { ...reach(2, 1), deadline: 5 };
    plan.optional.push({ ...reach(1, 0), stars: 1 });
  }
  const hold = (m: MissionData, deadline?: number) => {
    m.weather = 'fog'; m.allies = []; m.roundEvents = [];
    const plan = m.objective.area!;
    delete plan.protectAlly;
    plan.main = { ...reach(3, 2), kind: 'hold', rounds: 2, deadline };
    plan.optional = [{ ...reach(1, 0), stars: 1 }, { ...reach(5, 4), stars: 1 }];
  };
  hold(breach);
  breach.roundEvents = [{ turns: [3], effectType: 'commander_extra' }];
  if (run.special) {
    hold(rescue, 7);
    rescue.tiles = finale.tiles.map(row => row.map(tile => tile && { ...tile }));
    rescue.objective.area!.main.at = { col: 3, row: 1 };
    rescue.enemies[0].at = { col: 5, row: 3 };
  }
  finale.weather = 'clear';
  finale.enemies.push({ ...finale.enemies[0], at: { col: 5, row: 0 } });
  finale.allies = [{ kind: 'american_infantry', faction: 'usa', at: { col: 1, row: 3 }, facing: 0 }];
  return [name(contact, 'contact'), name(road, run.hard ? 'heights' : 'crossing'), name(breach, 'breach'),
    name(rescue, run.special ? 'relay' : 'rescue'), name(finale, 'finale')];
}

export function buildStandard(campaign: CampaignDefinition, existing?: NormandyState, challenge?: RoadChallenge) {
  const state: NormandyState = existing ?? {
    seed: challenge ? roadChallenges[challenge].seed : Date.now() >>> 0, stars: [], villageIntel: false, exitIntel: false, swapEarned: false,
    standard: { challenge, stages: [], retries: 0, resumes: 0, pauses: 0 },
  };
  const mode = state.standard?.challenge;
  const maps = standardMissions(mode === 'breakout' ? { hard: true } : state.standard);
  const missions = mode ? [maps[mode === 'rescue' ? 3 : 1]] : maps;
  if (mode === 'breakout') missions[0].sherman!.turretDamaged = true;
  const selected = { ...campaign, missionId: mode ? missions[0].id : campaign.missionId, segments: missions.map((m, i) => ({
    ...campaign.segments[i], id: m.id, sourcePacificMissionId: m.id,
  })) };
  const runtime = hideFutureSegments(stitchCampaignMissions(selected, missions));
  runtime.normandy = state;
  return runtime;
}

export function stageResult(m: LoadedMission, turns: number, book: CrewArchive | null,
  entries: readonly ReportEntry[], upgrade: CampaignUpgradeId | undefined, won: boolean): StageResult {
  const plan = m.data.objective.area!, progress = m.areaProgress;
  const camp = book?.camps?.find(c => c.stage === book.stage);
  const changes: StageResult['crew'] = [];
  if (book) for (const member of book.members) for (const event of member.history) {
    if (event.stage !== book.stage || (event.kind === 'completed' && !event.promotion)) continue;
    changes.push({ name: { ...member.name }, change: event.kind === 'trained' && member.specialty
      ? member.specialty : event.promotion ?? event.kind });
  }
  return {
    id: m.data.id, turns, upgrade, crew: changes, camp: camp?.choice, supplies: camp?.remaining,
    stars: won ? progress?.awarded ?? 0 : 0,
    extraDice: entries.reduce((n, e) => n + (e.type === 'upgrade' && e.effect === 'bonusDice' ? e.value ?? 0 : 0), 0),
    goals: areaGoals(plan).map((goal, i) => ({
      kind: goal.kind, turn: progress?.goals[i]?.completed, bonus: i >= mainCount(plan),
    })),
    continued: progress?.continued,
    // Battle statistics accumulate across maps, whereas the turn report resets at deployment.
    personal: m.battleStatistics?.countedKillIds.filter(id => id.startsWith(m.data.id + ':')).length ?? 0,
    allied: entries.filter(e => e.type === 'ally').length,
    protectedAlly: plan.protectAlly == null ? undefined : won,
    effects: entries.flatMap(e => e.type === 'upgrade' && !['gain', 'reserve', 'bonusDice'].includes(e.effect) ? [e.effect] : []),
  };
}
