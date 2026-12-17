import { actionDicePool } from '../core/ActionDice';
import { campaignUpgradeDiceBonus } from '../core/CampaignUpgrade';
import type { CampaignUpgradeId } from '../core/CampaignUpgradeDB';
import { effectiveAIFirepower } from '../core/EnemyAI';
import { isCliffEdge, tileHeight } from '../core/Elevation';
import { getGameModeConfig, type GameMode } from '../core/GameMode';
import { neighbor, neighbors, type HexMap } from '../core/HexGrid';
import { t } from '../core/Lang';
import { PLAYER_DICE_POOL, PLAYER_HARDCORE_DICE_POOL } from '../core/PlayerActionDB';
import { repairableComponentById } from '../core/RepairableComponents';
import { tankRiders } from '../core/TankRiding';
import { nonPlayerTankFirepowerBonus } from '../core/UnitLevel';
import { isTwoHexUnit, unitOccupiedHexes } from '../core/UnitFootprint';
import { effectiveDiceTerrain, effectiveTankCrew, isAntiTankGunUnit, isFootUnit, isHeavyArtilleryUnit, isTankUnit, tileHasBridge } from '../core/types';
import type { Direction, Faction, Tile, Unit } from '../core/types';

interface UnitInspectContext {
  units: readonly Unit[];
  isPlayer: boolean;
  gameMode: GameMode;
  hasSmoke: boolean;
}

interface TerrainInspectContext {
  map?: HexMap;
  gameMode: GameMode;
  units: readonly Unit[];
  hasBunker: boolean;
  hasSmoke: boolean;
  hasHedges: boolean;
  hasBreakwaters: boolean;
}

export function collectUnitInspectStatusLines(
  u: Unit,
  { units, isPlayer, gameMode, hasSmoke }: UnitInspectContext,
): string[] {
  const parts: string[] = [];
  if (isTwoHexUnit(u)) parts.push(t(u.stats.turretCell === 'rear' ? 'unit.twoHex.rearTurret' : 'unit.twoHex.frontTurret'));
  if (u.mountedOnUnitId) {
    const tank = units.find(unit => unit.id === u.mountedOnUnitId);
    if (tank) parts.push(t('tankRiding.status', { tank: t(`unit.name.${tank.kind}`) }));
  }
  if (isTankUnit(u) && tankRiders(u, units).length > 0) parts.push(t('tankRiding.carrying'));
  if (isPlayer) {
    if ((u.fireLevel ?? 0) > 0) {
      parts.push(t('tileInspect.status.shermanFire', { n: u.fireLevel ?? 0 }));
    }
    if (u.turretDamaged) parts.push(t('tileInspect.status.turretDamaged'));
    if (u.paralyzed) parts.push(t('tileInspect.status.paralyzed'));
    if (gameMode === 'hardcore') {
      const radio = repairableComponentById('radio');
      if (radio.isDamaged(u)) parts.push(t(radio.statusDamagedKey));
    }
  } else if (!isFootUnit(u)) {
    if (u.damaged) parts.push(t('tileInspect.status.enemyDamaged'));
    if ((u.fireLevel ?? 0) > 0) parts.push(t('tileInspect.status.shermanFire', { n: u.fireLevel ?? 0 }));
    if (u.turretDamaged) parts.push(t('tileInspect.status.turretDamaged'));
    if (u.paralyzed) parts.push(t('tileInspect.status.paralyzed'));
    if (u.radioDamaged) parts.push(t('tileInspect.status.radioDamaged'));
  }
  if (u.hidden) parts.push(t('tileInspect.status.hidden'));
  if (hasSmoke || u.smoked) parts.push(t('tileInspect.status.smoked'));
  return parts;
}

/** 格子文字（不含最上行地形名——见左上角；不含单位——见下方面板） */
export function buildTileInspectTerrainText(
  tile: Tile,
  { map, gameMode, units, hasBunker, hasSmoke, hasHedges, hasBreakwaters }: TerrainInspectContext,
): string {
  const blocks: string[] = [];
  if (tile.railway) blocks.push(t('tileInspect.railway'));
  if (map && tile.pos) {
    const transitions = neighbors(tile.pos).map((pos, dir) => ({ adjacent: map.get(pos), dir }))
      .filter(({ adjacent }) => adjacent && tileHeight(adjacent) !== tileHeight(tile));
    if (tileHeight(tile) !== 0 || transitions.length) {
      blocks.push(t('tileInspect.elevation', { height: tileHeight(tile) }));
      if (transitions.some(({ adjacent, dir }) => isCliffEdge(tile, adjacent, dir))) blocks.push(t('tileInspect.cliff'));
      if (transitions.some(({ adjacent, dir }) => !isCliffEdge(tile, adjacent, dir))) blocks.push(t('tileInspect.slope'));
    }
  }
  if (tile.terrain === 'europe_beach') blocks.push(t(tile.crater ? 'tileInspect.crater' : 'tileInspect.europeBeach'));
  if (tile.terrain === 'rocky') blocks.push(t('tileInspect.rockyCover'));
  if (tile.terrain === 'forest') blocks.push(t('tileInspect.forestCover'));
  if (tile.fortification) blocks.push(t('tileInspect.trenchCover'));
  if (tile.fortification?.kind === 'gun_pit') blocks.push(t('tileInspect.gunPitRules'));
  if (tile.steelHedgehogs) blocks.push(t('tileInspect.steelHedgehogs'));
  const wireStates = Array.from({ length: 6 }, (_, dir) =>
    map?.barbedWireBetween(tile.pos, neighbor(tile.pos, dir as Direction)) || tile.barbedWire?.[dir] || 0);
  if (wireStates.includes(1)) blocks.push(t('tileInspect.wireIntact'));
  if (wireStates.includes(2)) blocks.push(t('tileInspect.wireDamaged'));
  if (tile.seawalls?.some(Boolean) || neighbors(tile.pos).some((pos, dir) => map?.get(pos)?.seawalls?.[(dir + 3) % 6])) {
    blocks.push(t('tileInspect.seawall'));
  }
  if (hasBunker) {
    const intact = units.some(unit => isHeavyArtilleryUnit(unit) && !unit.destroyed
      && unit.pos.q === tile.pos.q && unit.pos.r === tile.pos.r);
    blocks.push(t(intact ? 'tileInspect.bunkerIntact' : 'tileInspect.bunkerWreck'));
  }
  if (tile.hasBuilding && !hasBunker) {
    blocks.push(t('tileInspect.building'));
  }
  if (hasSmoke) {
    blocks.push(t('tileInspect.status.smoked'));
  }
  const infantryOnlyVisionBlocker = tile.terrain === 'forest' || tile.terrain === 'rocky';
  const factions: readonly Faction[] = ['usa', 'soviet', 'german', 'japanese', 'neutral'];
  const allUnitsImpassableNonVisionBlocker = !!map
    && factions.every(faction => !map.canUnitEnter(tile.pos, faction))
    && !map.lineOfSightBlockedByTile(tile);
  if (infantryOnlyVisionBlocker) {
    blocks.push(t('tileInspect.rules.infantryOnly'));
    blocks.push(t('tileInspect.rules.blocksVision'));
  } else if (allUnitsImpassableNonVisionBlocker) {
    blocks.push(t('tileInspect.rules.impassable'));
  }
  if (tileHasBridge(tile)) {
    blocks.push(t('tileInspect.rules.bridge', {
      a: tile.bridgeEnds![0],
      b: tile.bridgeEnds![1],
    }));
  }
  if (hasHedges) {
    blocks.push(t('tileInspect.hedges'));
  }
  if (hasBreakwaters) {
    blocks.push(t('tileInspect.breakwaters'));
  }
  if (tile.reinforceId != null) {
    blocks.push(t('tileInspect.markerRid', { n: tile.reinforceId }));
  }
  if (tile.enemyStartId != null) {
    blocks.push(t('tileInspect.markerEid', { n: tile.enemyStartId }));
  }

  // 不能供坦克使用的格子没有可实际使用的地形骰，只显示对应的通行与视野规则。
  if (!infantryOnlyVisionBlocker && !allUnitsImpassableNonVisionBlocker) {
    // 桥梁叠加（GDD §3.2）：水域+桥梁的骰子基数读取按公路；这里 tile 面板与实际掷骰一致。
    const hardcoreDicePool = gameMode === 'hardcore';
    const pool = hardcoreDicePool ? PLAYER_HARDCORE_DICE_POOL : PLAYER_DICE_POOL;
    const b = pool.baseByPhaseTerrain;
    const eff = effectiveDiceTerrain(tile);
    const mv = b.movement[eff];
    const at = b.attack[eff];
    const ms = b.misc[eff];
    if (hardcoreDicePool) {
      if (mv !== 0) blocks.push(t('tileInspect.modifier.mobility', { n: mv > 0 ? `+${mv}` : mv }));
      if (at !== 0) blocks.push(t('tileInspect.modifier.firepower', { n: at > 0 ? `+${at}` : at }));
      if (ms !== 0) blocks.push(t('tileInspect.modifier.misc', { n: ms > 0 ? `+${ms}` : ms }));
    } else {
      blocks.push(t('tileInspect.diceRow.move', {
        n: mv,
        md: pool.moveMods.driver,
        mc: pool.moveMods.codriver,
        mh: pool.moveMods.hatch,
      }));
      blocks.push(t('tileInspect.diceRow.attack', {
        n: at,
        ag: pool.attackMods.gunner,
        al: pool.attackMods.loader,
        ah: pool.attackMods.hatch,
      }));
      blocks.push(t('tileInspect.diceRow.misc', {
        n: ms,
        xc: pool.miscMods.hatch,
      }));
    }
  }

  return blocks.join('\n\n');
}

interface UnitInspectStatsContext {
  map?: HexMap;
  gameMode: GameMode;
  isPlayer: boolean;
  campaignUpgrades?: readonly CampaignUpgradeId[];
}

function unitInspectFirepowerText(
  unit: Unit, tile: Tile, { map, gameMode, isPlayer, campaignUpgrades }: UnitInspectStatsContext,
): string | undefined {
  if (!isTankUnit(unit) && !isAntiTankGunUnit(unit) && !isHeavyArtilleryUnit(unit)) return undefined;

  const terrain = effectiveDiceTerrain(tile);
  const base = unit.stats.firepower ?? 2;
  const hardcore = gameMode === 'hardcore';
  const playerHardcore = isPlayer && hardcore;
  const terrainAt = (pos: Unit['pos']) => effectiveDiceTerrain(map?.get(pos));
  let value: number;
  if (playerHardcore) {
    value = actionDicePool({
      subPhase: 'attack', terrain, hatchOpen: !!unit.hatchOpen,
      occupiedTerrains: unitOccupiedHexes(unit).map(terrainAt),
      externalBonusForTerrain: occupiedTerrain => campaignUpgrades
        ? campaignUpgradeDiceBonus(campaignUpgrades, occupiedTerrain, 'attack') : 0,
      crew: effectiveTankCrew(unit), hardcore: true, firepower: base,
      commanderBonusWithoutOpenHatch: getGameModeConfig(gameMode).commanderBonusWithoutOpenHatch,
    });
  } else if (hardcore && isTankUnit(unit)) {
    value = Math.min(...unitOccupiedHexes(unit).map(pos => effectiveAIFirepower(unit, terrainAt(pos))));
  } else {
    const modifier = hardcore ? PLAYER_HARDCORE_DICE_POOL.baseByPhaseTerrain.attack[terrain] : 0;
    value = Math.max(0, base + modifier + nonPlayerTankFirepowerBonus(unit));
  }
  return t(playerHardcore ? 'tileInspect.playerFirepower' : 'tileInspect.firepower', { base, value });
}

export function buildUnitInspectStats(unit: Unit, tile: Tile, context: UnitInspectStatsContext) {
  const stats = unit.stats;
  const config = getGameModeConfig(context.gameMode);
  const firepower = unitInspectFirepowerText(unit, tile, context);
  const bunkerSlit = isHeavyArtilleryUnit(unit) && context.gameMode === 'hardcore'
    ? t('tileInspect.bunkerSlit', { n: stats.shootingPortHitThreshold ?? 10 }) : undefined;
  if (isFootUnit(unit)) {
    const effectiveRange = config.effectiveRangePenetration
      ? t('tileInspect.effectiveRange', { n: stats.effectiveRange }) : undefined;
    return { firepower, bunkerSlit, effectiveRange };
  }

  const heads = [t('tileInspect.colFront'), t('tileInspect.colFrontSide'), t('tileInspect.colRearSide'),
    t('tileInspect.colRear'), t('tileInspect.colPen')];
  const values = [stats.armorFront, stats.armorFrontSide, stats.armorRearSide, stats.armorRear, stats.penetration];
  if (config.gunMantletArmor && isTankUnit(unit)) {
    heads.push(t('tileInspect.colGunMantlet'));
    values.push(stats.gunMantletArmor ?? 0);
  }
  if (config.effectiveRangePenetration) {
    heads.push(t('tileInspect.colEffectiveRange'));
    values.push(stats.effectiveRange);
  }
  return { firepower, bunkerSlit, armor: { heads, values } };
}
