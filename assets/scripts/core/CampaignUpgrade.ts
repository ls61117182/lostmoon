import { classifyMoveDie } from './ActionDice';
import type { ActionDiceSubPhase } from './ActionDice';
import { BUILD_FEATURES, profileStorageKey } from './BuildProfile';
import {
  CAMPAIGN_UPGRADE_BY_ID,
  CAMPAIGN_UPGRADES,
  CampaignUpgradeDefinition,
  CampaignUpgradeId,
} from './CampaignUpgradeDB';
import type { RNG } from './Dice';
import { resolvedLoadedShell, mainGunReloadProgress, reloadDifficulty, isMainGunLoaded } from './types';
import type { ShellType, TerrainType, Unit } from './types';

export const HVAP_AMMO_CAPACITY = 2;

export type CampaignUpgradeTrial = { id: 'adjacent_move' | 'paired_refund' | 'chosen_reserve'; mode: 'assigned' | 'pool' };

/** One experiment per campaign. Older builds stored only the adjacent-move mode. */
export function savedUpgradeTrial(saved: { upgradeTrial?: CampaignUpgradeTrial | null; adjacentMoveTrial?: string }): CampaignUpgradeTrial | null {
  if (!BUILD_FEATURES.localPlaytest) return null;
  const trial = saved.upgradeTrial;
  if (trial === undefined && (saved.adjacentMoveTrial === 'assigned' || saved.adjacentMoveTrial === 'pool')) {
    return { id: 'adjacent_move', mode: saved.adjacentMoveTrial };
  }
  return (trial?.id === 'adjacent_move' || trial?.id === 'paired_refund' || trial?.id === 'chosen_reserve')
    && (trial.mode === 'assigned' || trial.mode === 'pool') ? trial : null;
}

export function campaignUpgradeTrial(value?: CampaignUpgradeTrial | null): CampaignUpgradeTrial | null {
  if (!BUILD_FEATURES.localPlaytest) return null;
  const key = profileStorageKey('sherman_upgrade_trial_v1');
  try {
    if (value !== undefined) localStorage.setItem(key, JSON.stringify(value));
    const saved = localStorage.getItem(key);
    return savedUpgradeTrial(saved == null
      ? { adjacentMoveTrial: localStorage.getItem(profileStorageKey('sherman_adjacent_move_trial_v1')) ?? undefined }
      : { upgradeTrial: JSON.parse(saved) });
  } catch { return null; }
}

type MovementSlot = import('./ActionDice').ActionDieSlot;
/** One payment per distinct adjacent face. Identical dice are interchangeable in tray order. */
export function adjacentMovePartners(dice: readonly MovementSlot[], index: number, transmission: boolean): number[] {
  const eligible = (d: MovementSlot | undefined) => {
    if (!d || d.type !== 'movement' || d.used || d.returned) return false;
    const action = classifyMoveDie(d.pip);
    return action === 'turn' || (action === 'reverse' && !transmission);
  };
  const first = dice[index];
  if (!eligible(first)) return [];
  const seen = new Set<number>();
  const partners: number[] = [];
  dice.forEach((d, i) => {
    if (eligible(d) && Math.abs(first.pip - d.pip) === 1 && !seen.has(d.pip)) {
      seen.add(d.pip);
      partners.push(i);
    }
  });
  return partners;
}

/** Advance loading; finite ammunition leaves reserve only when loading completes. */
export function loadCampaignShell(sherman: Unit, nextShell: ShellType): boolean {
  const currentShell = resolvedLoadedShell(sherman);
  const currentComplete = isMainGunLoaded(sherman, true);
  if (currentShell === nextShell && currentComplete) return true;
  const smokeReserve = sherman.smokeAmmoRemaining ?? (currentShell === 'smoke' && currentComplete ? 6 : 7);
  if (nextShell === 'smoke' && smokeReserve <= 0) return false;
  if (nextShell === 'hvap' && (sherman.hvapAmmoRemaining ?? 0) <= 0) return false;
  const progress = Math.min(reloadDifficulty(sherman),
    (currentShell === nextShell ? mainGunReloadProgress(sherman) : 0) + 1);
  const complete = progress === reloadDifficulty(sherman);
  // Only a completed, unfired round can be returned when changing ammunition.
  if (currentComplete && currentShell === 'hvap') {
    sherman.hvapAmmoRemaining = Math.min(HVAP_AMMO_CAPACITY, (sherman.hvapAmmoRemaining ?? 0) + 1);
  }
  if (currentComplete && currentShell === 'smoke') sherman.smokeAmmoRemaining = Math.min(7, smokeReserve + 1);
  if (complete && nextShell === 'hvap') sherman.hvapAmmoRemaining = (sherman.hvapAmmoRemaining ?? 0) - 1;
  if (complete && nextShell === 'smoke') sherman.smokeAmmoRemaining = smokeReserve - 1;
  sherman.reloadProgress = progress;
  sherman.loaded = complete;
  sherman.loadedShell = nextShell;
  return true;
}

export type { CampaignUpgradeDefinition, CampaignUpgradeId } from './CampaignUpgradeDB';

export function campaignUpgradeDefinition(id: CampaignUpgradeId): CampaignUpgradeDefinition {
  return CAMPAIGN_UPGRADE_BY_ID[id];
}

export function hasCampaignUpgrade(ids: readonly CampaignUpgradeId[], id: CampaignUpgradeId): boolean {
  return ids.includes(id);
}

export function drawCampaignUpgradeCandidates(
  rng: RNG,
  acquired: readonly CampaignUpgradeId[],
  count = 3,
  trial: CampaignUpgradeTrial | null = null,
): CampaignUpgradeId[] {
  const acquiredSet = new Set(acquired);
  // The automatic and manual reserves compete for one slot. Only one can be acquired.
  const pool = CAMPAIGN_UPGRADES.map(def => def.id).filter(id => !acquiredSet.has(id)
    && !(id === 'ammo_handling_optimization' && acquiredSet.has('chosen_reserve')));
  const include = BUILD_FEATURES.localPlaytest && trial && !acquiredSet.has(trial.id)
    && !(trial.id === 'chosen_reserve' && acquiredSet.has('ammo_handling_optimization'));
  if (include && trial.mode === 'pool') pool.push(trial.id);
  const out: CampaignUpgradeId[] = [];
  while (pool.length > 0 && out.length < count) {
    const index = Math.floor(rng.next() * pool.length);
    out.push(pool.splice(index, 1)[0]);
  }
  // A fixed grant must consume the same draws as a baseline run.
  return include && trial.mode === 'assigned' && count > 0 ? [trial.id] : out;
}

export function campaignUpgradeDiceBonus(
  ids: readonly CampaignUpgradeId[],
  terrain: TerrainType,
  phase: ActionDiceSubPhase,
): number {
  let bonus = 0;
  for (const id of ids) {
    const def = campaignUpgradeDefinition(id);
    if (phase === 'misc') bonus += def.miscDiceBonus;
    if (terrain === 'mud') {
      if (phase === 'attack') bonus += def.mudAttackDiceBonus;
      else if (phase === 'movement') bonus += def.mudMovementDiceBonus;
      else bonus += def.mudMiscDiceBonus;
    } else if (terrain === 'beach') {
      if (phase === 'attack') bonus += def.beachAttackDiceBonus;
      else if (phase === 'movement') bonus += def.beachMovementDiceBonus;
      else bonus += def.beachMiscDiceBonus;
    }
  }
  return bonus;
}

/** Apply newly acquired persistent vehicle modifiers exactly once to this loaded Sherman instance. */
export function applyCampaignUpgradesToSherman(sherman: Unit, ids: readonly CampaignUpgradeId[]): void {
  const applied = new Set(sherman.campaignUpgradeIds ?? []);
  for (const id of ids) {
    if (applied.has(id)) continue;
    const def = campaignUpgradeDefinition(id);
    sherman.interiorVisionRange = (sherman.interiorVisionRange ?? sherman.stats.interiorVisionRange ?? 1)
      + def.interiorVisionBonus;
    sherman.gunnerVisionRange = (sherman.gunnerVisionRange ?? sherman.stats.gunnerVisionRange ?? 4)
      + def.gunnerVisionBonus;
    sherman.stats.armorFrontSide += def.armorFrontSideBonus;
    sherman.stats.armorRearSide += def.armorRearSideBonus;
    sherman.stats.gunMantletArmor = (sherman.stats.gunMantletArmor ?? 0) + def.gunMantletArmorBonus;
    if (def.ignoreDestroyed) sherman.ignoreDestroyedDamage = true;
    if (def.ignoreCrewCheck) sherman.ignoreCrewCheckDamage = true;
    if (def.mineDamageImmune) sherman.campaignMineDamageImmune = true;
    if (def.hiddenLongRangeUntargetable) sherman.campaignHiddenLongRangeUntargetable = true;
    if (def.mechanicalFailureImmune) sherman.campaignMechanicalFailureImmune = true;
    if (def.ignoreFirstAttackParalyzedPerSegment) sherman.campaignParalyzedProtectionAvailable = true;
    if (def.commanderShieldPerSegment) sherman.campaignCommanderShieldAvailable = true;
    if (id === 'hvap' && sherman.hvapAmmoRemaining === undefined) {
      const chamberedHvap = resolvedLoadedShell(sherman) === 'hvap' && isMainGunLoaded(sherman, true) ? 1 : 0;
      sherman.hvapAmmoRemaining = HVAP_AMMO_CAPACITY - chamberedHvap;
    }
    applied.add(id);
  }
  sherman.campaignUpgradeIds = Array.from(applied);
}

/** Restore per-segment charges when retrying from that segment's start checkpoint. */
export function resetCampaignUpgradeSegmentCharges(sherman: Unit, ids: readonly CampaignUpgradeId[]): void {
  if (ids.some(id => campaignUpgradeDefinition(id).ignoreFirstAttackParalyzedPerSegment)) {
    sherman.campaignParalyzedProtectionAvailable = true;
  }
  if (ids.some(id => campaignUpgradeDefinition(id).commanderShieldPerSegment)) {
    sherman.campaignCommanderShieldAvailable = true;
  }
}

export function campaignUpgradeHitThresholdModifier(ids: readonly CampaignUpgradeId[]): number {
  return ids.reduce((sum, id) => sum + campaignUpgradeDefinition(id).hitThresholdModifier, 0);
}

/** Revive the first dead crew member in the campaign's canonical 1..5 order. */
export function reviveFirstCampaignCrewMember(
  sherman: { crew?: Partial<NonNullable<Unit['crew']>>; stats?: Unit['stats'] },
): keyof NonNullable<Unit['crew']> | null {
  if (!sherman.crew) return null;
  const order: Array<keyof NonNullable<Unit['crew']>> = ['commander', 'gunner', 'loader', 'driver', 'coDriver', 'secondLoader'];
  const slot = order.find((candidate, index) => (!sherman.stats || sherman.stats.crewMembers.includes((index + 1) as 1 | 2 | 3 | 4 | 5 | 6)) && sherman.crew?.[candidate] === false);
  if (!slot) return null;
  sherman.crew[slot] = true;
  return slot;
}
