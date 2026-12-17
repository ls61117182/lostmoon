import { combatLogFireResultText } from './BattleCombatLogFormat';
import type { CombatLogParams, CombatLogReplay } from './BattleSceneTypes';

/** Prepare a settled replay from the recorded result before binding it to scene nodes. */
export function prepareCombatLogReplay(replay: CombatLogReplay, t: (key: string, params?: CombatLogParams) => string) {
  switch (replay.kind) {
    case 'attack':
      return {
        kind: replay.kind,
        report: replay.report,
        attacker: t(`unit.name.${replay.attackerKind}`),
        target: t(`unit.name.${replay.targetKind}`),
        options: {
          mg: replay.mg, fireEffectPlayed: true, requireManualClose: true, showSettled: true,
          highExplosiveReport: replay.highExplosiveReport,
          highExplosiveCollateral: replay.highExplosiveCollateral,
          secondaryMGReport: replay.secondaryMGReport,
        },
      };
    case 'fire':
      return {
        kind: replay.kind,
        introText: t(replay.introKey, replay.introParams),
        state: {
          stage: 'hold' as const, t: 0, historyReplay: true,
          allDice: replay.dice, introKey: replay.introKey, introParams: replay.introParams, bodyText: replay.bodyText,
          resultText: combatLogFireResultText(replay, t), resultKey: replay.resultKey, resultParams: replay.resultParams,
          ruleModalRoot: null, apply: () => {},
        },
      };
    case 'casualty':
      return {
        kind: replay.kind,
        providerText: replay.providerText,
        providerLines: Math.max(1, replay.providerText.split('\n').length),
        resultText: replay.resultText,
        state: {
          stage: 'hold' as const, t: 0, historyReplay: true,
          dice: replay.dice, hits: replay.hits, limit: replay.limit, applied: true,
        },
      };
    case 'turnEnd':
      return {
        kind: replay.kind,
        state: {
          stage: 'hold' as const, t: 0, historyReplay: true,
          primaryDice: replay.dice, bodyKey: replay.bodyKey, bodyParams: replay.bodyParams,
          effectName: t(replay.effectKey), effectKey: replay.effectKey,
          effectType: 'none' as const, apply: () => {},
          extraPhases: replay.extraPhases, extraIdx: replay.extraPhases.length, effectApplied: true,
        },
      };
  }
}
