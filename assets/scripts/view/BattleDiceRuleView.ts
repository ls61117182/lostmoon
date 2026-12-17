import type { Color, Node } from 'cc';
import { t } from '../core/Lang';
import { getGameModeConfig } from '../core/GameMode';
import { GameSession } from '../core/GameSession';
import {
  effectivePenetrationBreakdown,
  hitBreakdown,
  type AttackReport,
  type CrewDeathResult,
  type DamageEffect,
  type HighExplosiveReport,
  type HitBreakdown,
  type HitThresholdModifierDetail,
  type InfantryHighExplosiveCoverSource,
} from '../core/Combat';
import type { DamageTableEffect, DamageTargetClass } from '../core/DamageTableDB';
import type { LoadedMission } from '../core/MissionLoader';
import type { Unit, UnitKind, WeatherType } from '../core/types';
import type { DiceRuleKind, DiceShow } from './BattleSceneTypes';

export interface DiceRuleModalSpec {
  title: string;
  w: number;
  h: number;
  rows: Array<[string, string]>;
  total?: [string, string];
  totals?: Array<[string, string]>;
  note?: string;
}

export interface DiceRuleSpecDeps {
  mission: LoadedMission | null;
  allUnits: () => Unit[];
  currentWeather: () => WeatherType;
  crewDeathText: (cc: CrewDeathResult) => string;
  tFn?: typeof t;
}

export interface DiceRulePenUiDeps {
  makeLabel: (
    parent: Node,
    text: string,
    x: number,
    y: number,
    w: number,
    h: number,
    fontSize: number,
    color: Color,
  ) => unknown;
  drawDivider: (parent: Node, panelW: number, y: number) => void;
  textColor: Color;
}

/** Shared by the pre-shot preview and the recorded hit roll. */
export function hitThresholdRows(
  base: HitBreakdown, threshold: number, modifiers: readonly HitThresholdModifierDetail[],
  shootingPort: boolean, tFn: typeof t = t,
): Array<[string, string]> {
  const rows: Array<[string, string]> = [];
  const values: Array<[string, number | undefined]> = [
    [shootingPort ? 'dice.rule.shootingPortValue' : 'dice.rule.targetSize', base.size],
    ['dice.rule.distance', base.distance], ['dice.rule.hedges', base.hedges],
    ['dice.rule.building', base.building], ['dice.rule.crater', base.crater],
    ['dice.rule.rockyCover', base.rocky], ['dice.rule.forestCover', base.forest],
    ['dice.rule.trenchCover', base.trench], ['dice.rule.smoke', base.smoke],
    ['dice.rule.concealed', base.concealed], ['dice.rule.trees', base.trees],
    ['dice.rule.rearArc', base.rearArc], ['dice.rule.frontArc', base.frontArc],
    ['dice.rule.uphill', base.elevation], ['dice.rule.weather', base.weather], ['dice.rule.unitRank', base.unitLevel],
    ...modifiers.map(({ labelKey, value }): [string, number] => [labelKey, value]),
  ];
  for (const [key, value] of values) {
    if (value !== undefined && value !== 0) rows.push([tFn(key), String(value)]);
  }
  const named = modifiers.reduce((sum, modifier) => sum + modifier.value, 0);
  const unlisted = threshold - (base.threshold - (base.actionModifier ?? 0)) - named;
  if (unlisted) rows.push([tFn('dice.rule.attackModifier'), String(unlisted)]);
  return rows;
}

export function highExplosiveCoverLabel(source: InfantryHighExplosiveCoverSource | undefined, tFn: typeof t = t): string {
  return tFn(source === 'building' ? 'dice.rule.building' : source === 'forest' ? 'terrain.forest'
    : source === 'trees' ? 'dice.rule.trees' : source === 'friendly_tank' ? 'dice.rule.heTankCover' : 'dice.rule.heCover');
}

export function formatArmorFaceText(face: AttackReport['armorFace'], tFn: typeof t = t): string {
  switch (face) {
    case 'front': return tFn('dice.rule.faceFront');
    case 'frontSide': return tFn('dice.rule.faceFrontSide');
    case 'rearSide': return tFn('dice.rule.faceRearSide');
    case 'rear': return tFn('dice.rule.faceRear');
    default: return tFn('dice.rule.faceTarget');
  }
}

export function formatDamageCheckTypeText(
  type: NonNullable<AttackReport['damageCheckType']>,
  tFn: typeof t = t,
): string {
  switch (type) {
    case 'front': return tFn('dice.rule.faceFront');
    case 'right': return tFn('dice.rule.faceRight');
    case 'left': return tFn('dice.rule.faceLeft');
    case 'rear': return tFn('dice.rule.faceRear');
  }
}

export function formatDamageTargetClassText(
  targetClass: DamageTargetClass,
  playerTankKind: UnitKind,
  unitDisplayNameFn: (kind: UnitKind) => string,
  tFn: typeof t = t,
): string {
  switch (targetClass) {
    case 'protagonist': return unitDisplayNameFn(playerTankKind);
    case 'german_tank': return tFn('dice.rule.germanTank');
    case 'us_tank': return tFn('dice.rule.usTank');
    case 'destroyed': return tFn('dice.rule.destroyedTarget');
  }
}

export function formatDamageTableEffectText(
  effect: DamageTableEffect,
  crewRoleNameFn: (slot: number) => string,
  damageEffectTextFn: (effect: DamageEffect) => string,
  tFn: typeof t = t,
): string {
  if (effect.kind === 'crew') {
    const roles = (effect.crew ?? []).map(role => crewRoleNameFn({
      commander: 1,
      loader: 3,
      gunner: 2,
      driver: 4,
      coDriver: 5,
    }[role] ?? 1)).join('|');
    return tFn('dice.rule.crewEffect', { roles });
  }
  if (effect.kind === 'fire') return tFn('dmg.outcome.fire');
  return damageEffectTextFn(effect.kind as DamageEffect);
}

export function buildDiceRuleModalSpec(
  show: DiceShow,
  kind: DiceRuleKind,
  deps: DiceRuleSpecDeps,
  highExplosiveOverride?: HighExplosiveReport,
): DiceRuleModalSpec {
  const tFn = deps.tFn ?? t;
  const r = show.report;
  if (kind === 'he') {
    const he = highExplosiveOverride ?? show.highExplosiveReport;
    if (!he) {
      return { title: tFn('dice.rule.heTitle'), w: 460, h: 250, rows: [] };
    }
    if (he.effectDice === undefined
      && he.destroyThreshold === undefined
      && he.armor === undefined) {
      return {
        title: tFn('dice.rule.heTitle'),
        w: 460,
        h: 250,
        rows: [
          [tFn('dice.rule.heHitEffect'), tFn('dice.rule.heAutomaticDestroy')],
        ],
      };
    }
    const powerModifier = String(-he.highExplosivePower);
    if (he.armor !== undefined && he.paralyzeThreshold !== undefined) {
      return {
        title: tFn('dice.rule.heTitle'),
        w: 460,
        h: 470,
        rows: [
          [tFn('dice.rule.armorLine', { face: formatArmorFaceText(he.armorFace, tFn) }), String(he.armor)],
          [tFn('dice.rule.hePower'), powerModifier],
          [tFn('dice.rule.heDestroyModifier'), '+8'],
          [tFn('dice.rule.heFireModifier'), '+4'],
        ],
        totals: [
          [tFn('dice.rule.heDestroyNeed'), String(he.destroyThreshold ?? '-')],
          [tFn('dice.rule.heFireNeed'), String(he.fireThreshold ?? '-')],
          [tFn('dice.rule.heParalyzeNeed'), String(he.paralyzeThreshold)],
        ],
      };
    }
    if (he.armor !== undefined && he.fireThreshold !== undefined) {
      return {
        title: tFn('dice.rule.heTitle'),
        w: 460,
        h: 390,
        rows: [
          [tFn('dice.rule.armorLine', { face: formatArmorFaceText(he.armorFace, tFn) }), String(he.armor)],
          [tFn('dice.rule.hePower'), powerModifier],
          [tFn('dice.rule.heDestroyModifier'), '+2'],
          [tFn('dice.rule.heFireModifier'), '-2'],
        ],
        totals: [
          [tFn('dice.rule.heDestroyNeed'), String(he.destroyThreshold ?? '-')],
          [tFn('dice.rule.heFireNeed'), String(he.fireThreshold)],
        ],
      };
    }
    if (he.armor !== undefined) {
      return {
        title: tFn('dice.rule.heTitle'),
        w: 460,
        h: 300,
        rows: [
          [tFn('dice.rule.armorLine', { face: formatArmorFaceText(he.armorFace, tFn) }), String(he.armor)],
          [tFn('dice.rule.hePower'), powerModifier],
        ],
        total: [tFn('dice.rule.heParalyzeNeed'), String(he.effectThreshold ?? '-')],
      };
    }
    const rows: Array<[string, string]> = [[tFn('dice.rule.heBaseDestroy'), '12']];
    const totals: Array<[string, string]> = [
      [tFn('dice.rule.heDestroyNeed'), String(he.destroyThreshold ?? he.effectThreshold ?? '-')],
    ];
    if (he.suppressThreshold !== undefined) {
      rows.push([tFn('dice.rule.heBaseSuppress'), String(he.suppressBase ?? 6)]);
      totals.push([tFn('dice.rule.heSuppressNeed'), String(he.suppressThreshold)]);
    }
    const coverValue = he.infantryCoverValue ?? 0;
    if (coverValue !== 0) {
      rows.push([highExplosiveCoverLabel(he.infantryCoverSource, tFn), String(coverValue)]);
    }
    if (he.fortificationCoverValue) rows.push([tFn('dice.rule.heTrenchCover'), String(he.fortificationCoverValue)]);
    rows.push([tFn('dice.rule.hePower'), powerModifier]);
    return {
      title: tFn('dice.rule.heTitle'),
      w: 460,
      h: 216 + rows.length * 38 + Math.max(0, totals.length - 1) * 22,
      rows,
      totals,
    };
  }
  if (kind === 'hit') {
    const showOpenHatchCommanderHint = show.targetCommanderExposed;
    const base = r.hitBreakdown ?? (show.attacker && show.target && deps.mission
      ? hitBreakdown({
        attacker: show.attacker,
        target: show.target,
        map: deps.mission.map,
        theater: deps.mission.data.theater,
        units: deps.allUnits(),
        smokeHexes: deps.mission.smokeHexes,
        weather: deps.currentWeather(),
      })
      : null);
    const rows = base ? hitThresholdRows(base, r.threshold, r.hitModifiers ?? [], r.shootingPortHit !== undefined, tFn) : [];
    if (rows.length === 0) rows.push([tFn('dice.rule.hitNeedTitle'), String(r.threshold)]);
    return {
      title: tFn('dice.rule.hitNeedTitle'),
      w: 410,
      h: 150 + rows.length * 38 + (showOpenHatchCommanderHint ? 58 : 0),
      rows,
      total: [tFn('dice.rule.total'), String(r.threshold)],
      note: showOpenHatchCommanderHint ? tFn('dice.rule.hitDoublesCommanderKiaHint') : undefined,
    };
  }
  if (kind === 'pen') {
    const armor = r.armor ?? 0;
    const pen = r.penetration ?? 0;
    const need = r.penThreshold ?? armor - pen;
    const hasEffectiveRangeDetails = getGameModeConfig(GameSession.gameMode).effectiveRangePenetration
      && (!!r.penetrationBreakdown || (!!show.attacker && !!show.target));
    const penRowCount = (hasEffectiveRangeDetails ? 8 : 3) + ((r.gunMantletArmor ?? 0) > 0 ? 1 : 0);
    return {
      title: tFn('dice.rule.penNeedTitle'),
      w: 460,
      h: Math.max(250, 132 + penRowCount * 36),
      rows: [],
      total: [tFn('dice.rule.penNeed'), String(need)],
    };
  }
  if (kind === 'crew') {
    const cc = r.stagedCrewCheck ?? r.crewCheck;
    const result = cc ? deps.crewDeathText(cc) : tFn('dice.rule.none');
    return {
      title: tFn('dice.panel.crewTitle'),
      w: 410,
      h: 220,
      rows: [
        [tFn('dice.rule.die'), cc ? String(cc.die) : '-'],
        [tFn('dice.rule.result'), result],
      ],
    };
  }
  return { title: tFn('dice.panel.dmgTitle'), w: 460, h: 430, rows: [] };
}

export function populateDiceRulePenView(
  panel: Node,
  show: DiceShow,
  startY: number,
  panelW: number,
  deps: DiceRulePenUiDeps,
): number {
  const report = show.report;
  const armor = report.armor ?? 0;
  const gunMantletArmor = Math.max(0, report.gunMantletArmor ?? 0);
  const baseArmor = armor - gunMantletArmor;
  const actualPen = report.penetration ?? show.attacker?.stats.penetration ?? 0;
  const need = report.penThreshold ?? armor - actualPen;
  const labelX = -panelW * 0.24;
  const valueX = panelW * 0.28;
  const labelW = panelW * 0.46;
  const valueW = panelW * 0.26;
  let y = startY;
  const addRow = (label: string, value: string | number, fontSize = 21) => {
    deps.makeLabel(panel, label, labelX, y, labelW, 28, fontSize, deps.textColor);
    deps.makeLabel(panel, String(value), valueX, y, valueW, 28, fontSize, deps.textColor);
    y -= 36;
  };

  const showEffectivePen = getGameModeConfig(GameSession.gameMode).effectiveRangePenetration
    && (!!report.penetrationBreakdown || (!!show.attacker && !!show.target));
  if (showEffectivePen) {
    const breakdown = report.penetrationBreakdown
      ?? effectivePenetrationBreakdown(show.attacker!, show.target!, true);
    const penetrationBonus = breakdown.penetrationBonus ?? 0;
    addRow(
      t(penetrationBonus !== 0 ? 'dice.rule.hvapPen' : 'dice.rule.basePen'),
      breakdown.basePenetration + penetrationBonus,
    );
    addRow(t('dice.rule.effectiveRange'), breakdown.effectiveRange + (breakdown.effectiveRangeBonus ?? 0));
    addRow(t('dice.rule.distance'), breakdown.distance);
    addRow(t('dice.rule.rangePenalty'), -breakdown.rangePenalty);
    deps.drawDivider(panel, panelW, y + 16);
    y -= 10;
    addRow(t('dice.rule.actualPen'), actualPen);
    y -= 20;
  }

  addRow(t('dice.rule.armorLine', { face: formatArmorFaceText(report.armorFace) }), baseArmor);
  if (gunMantletArmor > 0) {
    addRow(t('dice.rule.gunMantletArmor'), gunMantletArmor);
  }
  addRow(t('dice.rule.actualPen'), actualPen);
  deps.drawDivider(panel, panelW, y + 16);
  y -= 18;
  addRow(t('dice.rule.penNeed'), need, 22);
  return y;
}
