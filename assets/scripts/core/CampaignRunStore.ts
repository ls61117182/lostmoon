import type { StitchedCampaignData } from './CampaignRuntime';
import { JUNCTION_ID, NORMANDY_ID, STANDARD_ID } from './CampaignDB';
import type { CustomMissionPackage } from './CustomMissionStore';
import type { CampaignUpgradeId } from './CampaignUpgradeDB';
import type { CampaignCheckpoint } from './CampaignCheckpointStore';
import type { SaveData } from './SaveLoad';
import type { MissionData } from './types';
import { getActiveSaveKey } from './SaveSlot';

/** One active campaign per account, independent of the standalone mission slot. */
export interface CampaignRunSave {
  version: 1;
  runtime: StitchedCampaignData;
  mission: MissionData;
  segmentIndex: number;
  save: SaveData;
  packages: CustomMissionPackage[] | null;
  upgradeIds: CampaignUpgradeId[];
  upgradeTrial?: import('./CampaignUpgrade').CampaignUpgradeTrial | null;
  adjacentMoveTrial?: 'off' | 'assigned' | 'pool'; // 2026.12.12.9
  chosenSegments: number[];
  checkpoint: CampaignCheckpoint | null;
  retainedAttackDiePip?: number | null;
  paralyzedProtectionAvailable?: boolean;
  commanderShieldAvailable?: boolean;
}

export function readCampaignRun(): CampaignRunSave | null {
  try {
    const raw = localStorage.getItem(`${getActiveSaveKey()}:campaign_run_v1`);
    if (!raw) return null;
    const run = JSON.parse(raw) as CampaignRunSave;
    if (run.version !== 1 || !run.runtime?.campaign?.id
      || !Array.isArray(run.runtime.segmentMissionData)
      || !Number.isInteger(run.segmentIndex) || run.segmentIndex < 0
      || run.segmentIndex >= run.runtime.segmentMissionData.length
      || !run.mission?.tiles || !run.save?.sherman
      || !Array.isArray(run.upgradeIds) || !Array.isArray(run.chosenSegments)) return null;
    if (run.runtime.campaign.id === STANDARD_ID) {
      const state = run.runtime.normandy, road = state?.standard, stage = run.segmentIndex;
      if (!state || !road || !Number.isInteger(state.seed) || stage > 4 || run.runtime.segmentMissionData.length !== 5
        || !Array.isArray(state.stars) || state.stars.length !== stage || !Array.isArray(road.stages) || road.stages.length !== stage
        || (stage >= 1 ? typeof road.hard !== 'boolean' : road.hard != null)
        || (stage >= 3 ? typeof road.special !== 'boolean' : road.special != null)
        || (road.pending && ((stage !== 0 && stage !== 2) || run.save.areaProgress?.awarded == null))
        || run.save.missionId !== run.mission.id || run.save.campaignCrew?.stage !== stage + 1) return null;
      const ids = ['contact', road.hard ? 'heights' : 'crossing', 'breach', road.special ? 'relay' : 'rescue', 'finale'];
      if (run.mission.id !== ids[stage] || run.runtime.segmentMissionData.some((m, i) => m.id !== ids[i])
        || road.stages.some((s, i) => s.id !== ids[i] || s.stars !== state.stars[i] || !Number.isInteger(s.turns) || s.turns < 1
          || !Array.isArray(s.goals) || !Array.isArray(s.effects) || !Array.isArray(s.crew))
        || state.stars.some((n, i) => !Number.isInteger(n) || n < 0 || n > (i === 0 || (i === 1 && !road.hard) ? 1 : 2))) return null;
      if (run.checkpoint && (run.checkpoint.routeSeed !== state.seed || run.checkpoint.segmentIndex !== stage
        || run.checkpoint.save?.missionId !== run.mission.id)) run.checkpoint = null;
    }
    if (run.runtime.campaign.id === NORMANDY_ID) {
      const state = run.runtime.normandy, stage = run.segmentIndex;
      if (!state || !Number.isInteger(state.seed) || !Array.isArray(state.stars) || state.stars.length !== stage
        || state.stars.some((n, i) => !Number.isInteger(n) || n < 0 || n > i + 1)
        || run.mission.id !== run.runtime.segmentMissionData[stage]?.id || run.save.missionId !== run.mission.id
        || (run.checkpoint && (run.checkpoint.routeSeed !== state.seed || run.checkpoint.segmentIndex !== stage
          || run.checkpoint.save.missionId !== run.mission.id))
        || (state.swappedSlot != null && (stage !== 2 || !state.swapEarned || ![0, 1, 2].includes(state.swappedSlot)))) return null;
    }
    if (run.runtime.campaign.id === JUNCTION_ID) {
      const { junction, segmentMissionData } = run.runtime;
      if (!junction || !Number.isInteger(junction.seed) || !Array.isArray(junction.routes) || !junction.routes.length
        || junction.routes.some(r => !['north', 'east'].includes(r.id) || !r.center || !r.marker)
        || (run.checkpoint && (run.checkpoint.routeSeed !== junction.seed || run.checkpoint.route !== junction.selected
          || run.checkpoint.segmentIndex !== run.segmentIndex || run.checkpoint.save.missionId !== run.mission.id))
        || run.mission.id !== segmentMissionData[run.segmentIndex]?.id || run.save.missionId !== run.mission.id
        || (run.segmentIndex > 0 && !junction.selected)
        || (junction.selected && (!junction.routes.some(r => r.id === junction.selected)
          || segmentMissionData[1]?.id !== 'junction_' + junction.selected))
        || (run.segmentIndex === 0 && !!run.mission.objective.evacAt !== !!junction.selected)) return null;
    }
    return run;
  } catch { return null; }
}

export function writeCampaignRun(run: CampaignRunSave): void {
  if (run.runtime?.normandy?.standard?.challenge) return;
  localStorage.setItem(`${getActiveSaveKey()}:campaign_run_v1`, JSON.stringify(run));
}

export function clearCompletedCampaignRun(campaignId: string): void {
  if (readCampaignRun()?.runtime.campaign.id !== campaignId) return;
  localStorage.removeItem(`${getActiveSaveKey()}:campaign_run_v1`);
}
