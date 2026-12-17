import { actionDicePool, classifyAttackDie, classifyMiscDie, classifyMoveDie } from './ActionDice';
import type { ActionDicePoolOpts } from './ActionDice';
import { campaignUpgradeDefinition, campaignUpgradeDiceBonus } from './CampaignUpgrade';
import type { CampaignUpgradeId } from './CampaignUpgrade';
import { canAttack } from './Combat';
import type { AttackReport, HighExplosiveReport } from './Combat';
import { computeUnitVisibleHexes } from './FogOfWar';
import type { HexMap } from './HexGrid';
import type { PlaytestRecorder, PlaytestMoment } from './PlaytestRecord';
import type { Unit, WeatherType } from './types';

type Recorder = Pick<PlaytestRecorder, 'upgrade'>;
type Id = CampaignUpgradeId;

// Face matches are potential choices, not a claim that a target or crew member was available.
export function observeUpgradePool(rec: Recorder, at: PlaytestMoment, ids: readonly Id[],
    options: ActionDicePoolOpts, pips: readonly number[], carried: boolean,
    enabled?: (id: Id, pip: number) => boolean): void {
  const phase = options.subPhase;
  const faces = (id: Id, matches: (pip: number) => boolean) => {
    if (!ids.includes(id)) return;
    const candidates = pips.filter(matches);
    if (!candidates.length) return;
    const available = enabled ? candidates.filter(p => enabled(id, p)).length : null;
    rec.upgrade(at, id, 'face', candidates.length, 0, '', false, available);
  };
  if (phase === 'attack') {
    faces('ready_rack', p => classifyAttackDie(p) === 'gun');
    if (carried && ids.includes('ammo_handling_optimization')) rec.upgrade(at, 'ammo_handling_optimization', 'carry', 0, 1);
  } else if (phase === 'movement') {
    faces('improved_transmission', p => ['drive', 'reverse'].includes(classifyMoveDie(p)));
  } else {
    faces('smoke_launcher', p => p === 2 || p === 4);
    faces('automatic_extinguisher', p => ['repair', 'smoke_or_repair'].includes(classifyMiscDie(p)));
  }
  for (const id of ['wide_tracks', 'intercom'] as const) {
    if (!ids.includes(id) || (id === 'intercom' && phase !== 'misc')) continue;
    const terrains = [options.terrain, ...(options.occupiedTerrains ?? [])];
    if (!terrains.some(t => campaignUpgradeDiceBonus([id], t, phase))) continue;
    const without = ids.filter(other => other !== id);
    const base = actionDicePool({ ...options, externalBonusForTerrain: t => campaignUpgradeDiceBonus(without, t, phase) });
    rec.upgrade(at, id, 'pool', 1, pips.length - Number(carried) - base, phase);
  }
}

// Compare a single snapshot, never AI search calls, UI refreshes or preview redraws.
export function observeUpgradeVision(rec: Recorder, at: PlaytestMoment, ids: readonly Id[],
    player: Unit, map: HexMap, weather: WeatherType, smokeHexes: ReadonlySet<string>): void {
  if (!ids.includes('commander_cupola') || player.hatchOpen || player.crew?.commander === false) return;
  const range = player.interiorVisionRange;
  if (range == null) return;
  const without = { ...player, interiorVisionRange: range - campaignUpgradeDefinition('commander_cupola').interiorVisionBonus };
  const base = computeUnitVisibleHexes(map, without, weather, smokeHexes);
  const visible = computeUnitVisibleHexes(map, player, weather, smokeHexes);
  const extra = [...visible].filter(k => !base.has(k)).length;
  rec.upgrade(at, 'commander_cupola', 'sight', 1, Number(extra > 0), String(extra));
}

export function observeUpgradeConcealment(rec: Recorder, at: PlaytestMoment, player: Unit,
    enemies: readonly Unit[], map: HexMap, weather: WeatherType, smokeHexes: ReadonlySet<string>): void {
  if (!player.hidden || !player.campaignHiddenLongRangeUntargetable) return;
  const without = { ...player, campaignHiddenLongRangeUntargetable: false };
  const blocked = enemies.filter(attacker => {
    if (attacker.destroyed) return false;
    const ctx = { attacker, map, weather, smokeHexes, requireOwnVision: true };
    return canAttack({ ...ctx, target: player }).reason === 'attack.reason.camouflageNet'
      && canAttack({ ...ctx, target: without }).ok;
  });
  rec.upgrade(at, 'camouflage_net', 'concealment', 1, Number(blocked.length > 0), String(blocked.length));
}

export function observeUpgradeAttack(rec: Recorder, at: PlaytestMoment, ids: readonly Id[],
    outgoing: boolean, incoming: boolean, report: Partial<AttackReport> | HighExplosiveReport): void {
  const r = report as Partial<AttackReport> & Partial<HighExplosiveReport>;
  if (outgoing) {
    if (ids.includes('improved_optics') && !r.automaticHit) {
      const applied = r.hitModifiers?.some(m => m.labelKey === 'campaignUpgrade.improvedOptics.name' && m.value !== 0);
      rec.upgrade(at, 'improved_optics', 'modifier', 1, Number(!!applied));
    }
    if (ids.includes('hvap') && r.penetrationBreakdown) {
      rec.upgrade(at, 'hvap', 'special', 1, Number(!!r.penetrationBreakdown.penetrationBonus));
    }
  }
  if (!incoming || !r.hit) return;
  if (ids.includes('commander_ballistic_shield') && (r.commanderShieldBlocked || r.commanderKilledByHitDoubles)) {
    rec.upgrade(at, 'commander_ballistic_shield', 'shield', 1, Number(!!r.commanderShieldBlocked), 'doubles', !!r.commanderShieldBlocked);
  }
  if (r.penThreshold == null || r.penDie == null) return;
  const compare = (id: 'side_skirts' | 'new_gun_mantlet', bonus: number) => {
    if (!ids.includes(id) || bonus <= 0) return;
    const changed = !r.penetrated && r.penDie! >= r.penThreshold! - bonus;
    rec.upgrade(at, id, 'margin', 1, Number(changed), r.armorFace, changed);
  };
  if (r.armorFace === 'frontSide' || r.armorFace === 'rearSide') {
    const def = campaignUpgradeDefinition('side_skirts');
    compare('side_skirts', r.armorFace === 'frontSide' ? def.armorFrontSideBonus : def.armorRearSideBonus);
  }
  if (r.gunMantletArmor) compare('new_gun_mantlet', campaignUpgradeDefinition('new_gun_mantlet').gunMantletArmorBonus);
  if (!r.penetrated) return;
  for (const id of ['wet_ammo_rack', 'spall_liner'] as const) {
    if (!ids.includes(id)) continue;
    const effect = id === 'wet_ammo_rack' ? 'destroyed' : 'crewCheck';
    const cancelled = !!r.upgradeSuppressedEffects?.includes(effect);
    rec.upgrade(at, id, 'cancel', 1, Number(cancelled), effect, cancelled);
  }
}

export function observeUpgradeEvent(rec: Recorder, at: PlaytestMoment, ids: readonly Id[], bodyKey: string): void {
  if (ids.includes('mine_roller') && /^turnEnd\.(mine|clearMine)\./.test(bodyKey)) {
    rec.upgrade(at, 'mine_roller', 'event', 1, Number(bodyKey.endsWith('.protected')), bodyKey);
  }
  if (ids.includes('reinforced_transmission') && bodyKey.startsWith('turnEnd.mechanical.')) {
    rec.upgrade(at, 'reinforced_transmission', 'event', 1, Number(bodyKey.endsWith('.protected')), bodyKey);
  }
  if (ids.includes('commander_ballistic_shield') && ['turnEnd.sniper.shielded','turnEnd.sniper.kia'].includes(bodyKey)) {
    const saved = bodyKey.endsWith('.shielded');
    rec.upgrade(at, 'commander_ballistic_shield', 'shield', 1, Number(saved), 'sniper', saved);
  }
}
