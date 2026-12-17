const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const { prepareCombatLogReplay } = require('./helpers/BattleSceneMethods.cjs').combatLogReplay;
const { combatLogIsVisible, combatLogRichLine, formatCombatLogAttack, formatCombatLogSummary, localizeCombatLogEntry, truncateCombatLogRichLine } = require('./helpers/BattleSceneMethods.cjs').combatLogFormat;

const source = fs.readFileSync(
  path.join(__dirname, '..', 'assets', 'scripts', 'view', 'BattleScene.ts'),
  'utf8',
);

test('combat history scrolls to the newest entries and updates row visibility', () => {
  assert.match(source, /scroll\.scrollToBottom\(0\)/);
  assert.match(source, /refreshCombatLogEntryVisibility/);
});

test('only result entries and turn dividers are shown', () => {
  assert.equal(combatLogIsVisible('plain text'), false);
  assert.equal(combatLogIsVisible({ key: 'battleLog.turnEndResult' }), true);
  assert.equal(combatLogIsVisible({ key: 'battleLog.fireCheckResult' }), true);
  assert.equal(combatLogIsVisible({ key: 'battleLog.misc.fireSuppress' }), false);
});

test('a history click waits for the active action and reopens a read-only result', () => {
  assert.match(source, /pendingCombatLogReplay/);
  assert.match(source, /if \(!replay \|\| \(this\.isBusy\(!!this\.combatLogAIResume\) && !this\.isOutcomeBattlefieldReview\(\)\)\) return false/);
  assert.match(source, /if \(this\.pendingCombatLogReplay\)[\s\S]*?openPendingCombatLogReplayIfReady\(\)[\s\S]*?return/);
  const report = { hit: true };
  const secondary = { hit: false };
  const prepared = prepareCombatLogReplay({ kind: 'attack', report, secondaryMGReport: secondary,
    attackerKind: 'sherman', targetKind: 'tiger', mg: true }, key => key);
  assert.equal(prepared.report, report);
  assert.equal(prepared.target, 'unit.name.tiger');
  assert.equal(prepared.options.secondaryMGReport, secondary);
  assert.equal(prepared.options.showSettled, true);
  assert.equal(prepared.options.fireEffectPlayed, true);
  assert.equal(prepared.options.requireManualClose, true);
  assert.match(source, /if \(opts\.showSettled\) this\.revealSettledDiceShow\(show\);\s*else playDiceRoll\(\)/);
  assert.match(source, /private revealSettledDiceShow\(show: DiceShow\)[\s\S]*?show\.stage = 'hold'/);
  assert.doesNotMatch(source, /raiseCombatLogAboveModal/);
});

test('closing history resumes the exact AI boundary that was paused for the replay', () => {
  assert.match(source, /private pauseAIFlowForCombatLogReplay\(resume: \(\) => void\)/);
  assert.match(source, /private finishCombatLogReplay\(\)[\s\S]*?const resumeAI = this\.combatLogAIResume[\s\S]*?resumeAI\(\)/);
  assert.match(source, /private runNextEnemyStep\(\)[\s\S]*?pauseAIFlowForCombatLogReplay\(\(\) => this\.runNextEnemyStep\(\)\)/);
  assert.match(source, /private beginCurrentEnemyTurn\(\)[\s\S]*?pauseAIFlowForCombatLogReplay\(\(\) => this\.beginCurrentEnemyTurn\(\)\)/);
  assert.match(source, /private maybeBeginTurnEndEventOrEndEnemyPhase\(\)[\s\S]*?pauseAIFlowForCombatLogReplay\(\(\) => this\.maybeBeginTurnEndEventOrEndEnemyPhase\(\)\)/);
  assert.match(source, /private continueAfterTurnEndEvent\(\)[\s\S]*?pauseAIFlowForCombatLogReplay\(\(\) => this\.continueAfterTurnEndEvent\(\)\)/);
  assert.match(source, /if \(ui\.historyReplay\)[\s\S]*?this\.finishCombatLogReplay\(\)/);
});

test('HE history keeps and displays every collateral infantry result', () => {
  assert.match(source, /highExplosiveCollateral\?: HighExplosiveCollateralResult\[\]/);
  const entry = { key: 'battleLog.combat.heResult', params: { resultKey: 'Primary hit' } };
  const replay = {
    kind: 'attack', report: { hit: true }, highExplosiveReport: {},
    attackerKind: 'tank', targetKind: 'gun',
    highExplosiveCollateral: [
      { target: { kind: 'squad<A>' }, report: { hit: true } },
      { target: { kind: 'squad&B' }, report: { hit: false } },
    ],
  };
  const labels = {
    translate: key => key === 'battleLog.combat.resultMiss' ? 'MISS' : key,
    unitName: kind => kind,
    unitTone: () => 'enemy',
    highExplosive: report => {
      assert.equal(report.hit, true);
      return 'Suppressed';
    },
  };
  assert.equal(formatCombatLogAttack(entry, replay, labels, false),
    'tank → gun：Primary hit；squad<A>：Suppressed；squad&B：MISS');
  const rich = formatCombatLogAttack(entry, replay, labels, true);
  assert.match(rich, /<color=#ffb6cf>squad&lt;A&gt;<\/color>：<color=#[0-9a-f]+>Suppressed<\/color>/);
  assert.match(rich, /<color=#ffb6cf>squad&amp;B<\/color>：<color=#ff6b6b>MISS<\/color>/);
  assert.equal(prepareCombatLogReplay(replay, key => key).options.highExplosiveCollateral, replay.highExplosiveCollateral);
  assert.equal((source.match(/highExplosiveCollateral: collateralResults,/g) ?? []).length >= 4, true);
});

test('combat history uses compact summaries and a distinct turn divider', () => {
  const labels = {
    translate: (key, params) => ({
      'battleLog.turnDivider': `Turn ${params?.turn}`,
      'battleLog.turnEndResult': `Rolled ${params?.dice}: ${params?.result}`,
      'battleLog.usCasualtyDelta': `Casualties +${params?.hits}`,
      'evt.reinforcements': 'Reinforcements',
    })[key] ?? key,
  };
  assert.equal(formatCombatLogSummary({ key: 'battleLog.playerTurnStart', params: { turn: 3 } }, labels, true),
    '<color=#f1d77a><b>Turn 3</b></color>');
  assert.equal(formatCombatLogSummary({ key: 'battleLog.turnEndResult', regionId: 'A<1>', regionTurn: 3,
    replay: { kind: 'turnEnd', dice: [2, 4], effectKey: 'evt.reinforcements' } }, labels, true),
    '<color=#b8b092>[A&lt;1&gt; · 3]</color> <u>Rolled 6: Reinforcements</u>');
  assert.equal(formatCombatLogSummary({ key: 'battleLog.usCasualtyCheck',
    replay: { kind: 'casualty', hits: 2, resultText: 'discarded description' } }, labels), 'Casualties +2');
  assert.match(source, /const turnDivider = typeof entry !== 'string' && entry\.key === 'battleLog\.playerTurnStart'/);
});

test('combat history truncation keeps markup balanced', () => {
  assert.match(source, /private static readonly COMBAT_LOG_W0 = 390/);
  assert.deepEqual(truncateCombatLogRichLine('<u><color=#fff>&amp;击毁</color></u>', 22, 10), {
    richText: '<u><color=#fff>&amp;击</color></u>', visibleWidth: 21.2,
  });
});

test('combat history appends one row and updates visibility only while scrolling', () => {
  assert.match(source, /scrollN\.on\(ScrollView\.EventType\.SCROLLING, this\.refreshCombatLogEntryVisibility, this\)/);
  assert.match(source, /private pushCombatLogEntry[\s\S]*?createCombatLogEntryNode\(entry, this\.getCombatLogBodyWidth\(\)\)[\s\S]*?layoutCombatLogEntryNodes\(\)/);
  assert.doesNotMatch(source, /private pushCombatLogEntry[\s\S]*?this\.refreshCombatLogText\(\)[\s\S]*?private refreshCombatLogText/);
  assert.doesNotMatch(source, /update\(dt: number\) \{\s*this\.refreshCombatLogEntryVisibility\(\)/);
});

test('combat history has no obsolete fullscreen dimmer', () => {
  assert.doesNotMatch(source, /CombatLogDimmer|combatLogDimmer/);
});

test('fire-check history shows only its settled outcome while replay keeps dice', () => {
  const labels = { translate: (key, params) => ({
    'battleLog.fireCheckSummary': `Fire: ${params?.result}`,
    'fire.casualty': `${params?.role} KIA`,
    'crew.driver': 'Driver',
  })[key] ?? key };
  const replay = { kind: 'fire', dice: [2, 3], bodyText: 'hidden details',
    resultKey: 'fire.casualty', resultParams: { roleKey: 'crew.driver' } };
  assert.equal(formatCombatLogSummary({ key: 'battleLog.fireCheckResult', replay }, labels, true),
    '<u>Fire: Driver KIA</u>');
  assert.deepEqual(replay.dice, [2, 3]);
  assert.match(source, /private fireCheckFinalResultText\(step: FireCheckPreparedStep\)/);
  assert.match(source, /kind: 'fire', dice: \[\.\.\.ui\.allDice\][\s\S]*?resultKey: ui\.resultKey/);
  const prepared = prepareCombatLogReplay({ ...replay, introKey: 'intro', introParams: {} }, labels.translate);
  assert.equal(prepared.state.stage, 'hold');
  assert.equal(prepared.state.historyReplay, true);
  assert.equal(prepared.state.resultText, 'Driver KIA');
  assert.equal(prepared.state.allDice, replay.dice);
  assert.match(source, /state\.allDice\.forEach\(\(die, i\) => this\.setDieLabelFace/);
});

test('existing combat history is rendered from language-neutral replay data', () => {
  const sceneTypes = fs.readFileSync(path.join(__dirname, '../assets/scripts/view/BattleSceneTypes.ts'), 'utf8');
  assert.match(sceneTypes, /kind: 'attack'; report: AttackReport; attackerKind: UnitKind; targetKind: UnitKind/);
  const entry = { key: 'battleLog.combat.miss' };
  const replay = { kind: 'attack', attackerKind: 'tank', targetKind: 'gun', report: { hit: false } };
  assert.equal(formatCombatLogAttack(entry, replay, {
    unitName: kind => ({ tank: '坦克', gun: '火炮' })[kind],
    translate: () => '未命中',
  }, false), '坦克 → 火炮：未命中');
  assert.equal(formatCombatLogAttack(entry, replay, {
    unitName: kind => ({ tank: 'Tank', gun: 'Gun' })[kind],
    translate: () => 'MISS',
  }, false), 'Tank → Gun：MISS');
  assert.match(source, /attackerKind: sherman\.kind, targetKind: target\.kind/);
  assert.doesNotMatch(source, /attackerLabel: t\('actor\.player'\)/);
  assert.match(source, /refreshBattleStaticI18n\(\)[\s\S]*?refreshCombatLogText\(\)/);
});

test('combat history uses one localized miss label for every attack type', () => {
  const lang = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'scripts', 'core', 'LangDB.ts'),
    'utf8',
  );
  assert.match(lang, /'battleLog\.combat\.resultMiss': \{ zh: "未命中", en: "MISS" \}/);
  assert.match(lang, /'battleLog\.combatMg\.miss': \{ zh: "未命中", en: "MISS" \}/);
  const entry = { key: 'battleLog.combat.miss', params: { resultKey: 'unused' } };
  const replay = { kind: 'attack', attackerKind: 'tank', targetKind: 'gun', report: { hit: false } };
  const labels = {
    translate: key => key === 'battleLog.combat.resultMiss' ? 'MISS' : key,
    unitName: kind => kind,
  };
  for (const flags of [{}, { mg: true }, { highExplosiveReport: {} }]) {
    assert.equal(formatCombatLogAttack(entry, { ...replay, ...flags }, labels, false), 'tank → gun：MISS');
  }
});

test('combat history shows the settled crew casualty instead of the crew-check step', () => {
  assert.match(source, /function combatLogDamageOutcomeLabel\(report: AttackReport\)/);
  assert.match(source, /report\.crewCheck \?\? report\.stagedCrewCheck/);
  assert.match(source, /crew\.death\.kia/);
  assert.match(source, /crew\.death\.falseAlarm/);
});

test('a hit-doubles commander casualty is retained alongside a ricochet', () => {
  const lang = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'scripts', 'core', 'LangDB.ts'),
    'utf8',
  );
  assert.match(lang, /'battleLog\.combat\.commanderKia': \{ zh: "车长阵亡", en: "Commander KIA" \}/);
  const labels = { translate: key => key, unitName: kind => kind };
  const report = { hit: true, penetrated: false, commanderKilledByHitDoubles: true };
  const replay = { kind: 'attack', attackerKind: 'tank', targetKind: 'gun', report };
  const entry = { key: 'battleLog.combat.ricochet' };
  const plain = formatCombatLogAttack(entry, replay, labels, false);
  const rich = formatCombatLogAttack(entry, replay, labels, true);
  assert.equal(plain, 'tank → gun：dice.panel.outcomeRic；battleLog.combat.commanderKia');
  assert.equal(rich.replace(/<[^>]+>/g, ''), plain);
});

test('history attack rule details use the report snapshot without live unit objects', () => {
  const diceRuleViewSource = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'scripts', 'view', 'BattleDiceRuleView.ts'),
    'utf8',
  );
  assert.match(diceRuleViewSource, /const base = r\.hitBreakdown \?\? \(show\.attacker && show\.target && deps\.mission/);
  assert.match(diceRuleViewSource, /base \? hitThresholdRows\(base, r\.threshold, r\.hitModifiers/);
  assert.match(diceRuleViewSource, /function hitThresholdRows[\s\S]*?dice\.rule\.targetSize[\s\S]*?dice\.rule\.distance[\s\S]*?dice\.rule\.trees/);
  assert.match(diceRuleViewSource, /const hasEffectiveRangeDetails[\s\S]*?!!r\.penetrationBreakdown/);
  assert.match(diceRuleViewSource, /const penRowCount = \(hasEffectiveRangeDetails \? 8 : 3\)/);
  assert.match(diceRuleViewSource, /h: Math\.max\(250, 132 \+ penRowCount \* 36\)/);
  assert.match(diceRuleViewSource, /const showEffectivePen[\s\S]*?!!report\.penetrationBreakdown/);
  assert.match(diceRuleViewSource, /dice\.rule\.effectiveRange[\s\S]*?dice\.rule\.distance[\s\S]*?dice\.rule\.rangePenalty/);
});

test('combat history stays below modal masks and the turn banner', () => {
  assert.doesNotMatch(source, /raiseCombatLogAboveModal/);
  assert.match(source, /private showTurnTransition[\s\S]*?root\.active = true;\s*\/\/ 回合横幅始终高于普通 HUD[\s\S]*?root\.setSiblingIndex\(this\.node\.children\.length - 1\)/);
  assert.match(source, /const root = new Node\('DiceShow'\)[\s\S]*?this\.node\.addChild\(root\);\s*\n\s*\/\/ 背景遮罩/);
  assert.match(source, /const root = new Node\('FireCheckEventPanel'\)[\s\S]*?root\.setSiblingIndex\(this\.node\.children\.length - 1\);\s*\n\s*const \{ node: mask \}/);
});

test('AI unit attacks settle without automatically opening the dice detail panel', () => {
  assert.match(source, /autoResolveWithoutPanel\?: boolean/);
  assert.match(source, /if \(opts\.autoResolveWithoutPanel\)[\s\S]*?playAttackFireCue[\s\S]*?opts\.onHold\?\.\(\)[\s\S]*?scheduleOnce\(onDone, DICE_HIT_SHOW_DUR\)/);
  for (const [method, count] of Object.entries({
    resolveHardcoreATGunAttack: 1, tryEnemyAttack: 2, tryAIMGAttack: 1, beginAdjacentInfantryDiceChain: 1,
  })) {
    const start = source.indexOf('  private ' + method + '(');
    assert.ok(start >= 0, method);
    const body = source.slice(start, source.indexOf('\n  }', start));
    assert.equal((body.match(/autoResolveWithoutPanel: true/g) ?? []).length, count, method);
  }
  assert.match(source, /highExplosiveCollateral: collateralResults,[\s\S]*?autoResolveWithoutPanel: true/);
  assert.match(source, /keepTurnEndPanel: true,[\s\S]*?autoResolveWithoutPanel: true/);
});

test('the player result popup is controlled by an unchecked HUD checkbox', () => {
  const lang = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'scripts', 'core', 'LangDB.ts'),
    'utf8',
  );
  assert.match(lang, /'battle\.hud\.popupResults': \{ zh: "弹出结果", en: "Show Results" \}/);
  assert.match(source, /private popupPlayerAttackResults = false/);
  const hudBuilderSource = fs.readFileSync(
    path.join(__dirname, '..', 'assets', 'scripts', 'view', 'BattleHudBuilder.ts'),
    'utf8',
  );
  assert.match(hudBuilderSource, /new Node\('PopupResultsToggle'\)/);
  assert.match(source, /this\.popupPlayerAttackResults = !this\.popupPlayerAttackResults/);
  assert.equal((source.match(/autoResolveWithoutPanel: !this\.popupPlayerAttackResults/g) ?? []).length, 3);
});

test('a battlefield hex takes priority over combat-log scrolling during the player phase', () => {
  assert.match(source, /private shouldCombatLogTouchTargetMap\(event: EventTouch\)/);
  assert.match(source, /if \(this\.phase !== 'player' \|\| this\.outcome !== 'ongoing'\) return false/);
  assert.doesNotMatch(source, /shouldCombatLogTouchTargetMap\(event: EventTouch\)[\s\S]{0,240}selectedGunDieIdx/);
  assert.match(source, /outsideMapTurretAimDirection\(pos\) !== null\) return true;[\s\S]*?const tile = this\.mission\?\.map\.get\(pos\);[\s\S]*?return !!tile && !this\.isDeepShadowTile\(tile\)/);
  assert.match(source, /TOUCH_START[\s\S]*?shouldCombatLogTouchTargetMap\(event\)[\s\S]*?sv\.stopAutoScroll\(\)[\s\S]*?sv\.vertical = false/);
  assert.match(source, /TOUCH_END[\s\S]*?sv\.vertical = true[\s\S]*?this\.onTouchMap\(event\)/);
  assert.match(source, /if \(this\.combatLogTouchTargetsMap \|\| this\.shouldCombatLogTouchTargetMap\(event\)\) return/);
});

test('combat log highlights whole words and escapes user-facing text', () => {
  assert.equal(combatLogRichLine('[Player] undamaged miss', '[Player] undamaged miss <&>'),
    '[Player] undamaged <color=#ff6b6b>miss</color> &lt;&amp;&gt;');
});

test('console entries resolve nested localization keys and summary entries drop the log prefix', () => {
  const translate = (key, params) => ({
    'battleLog.hatch': `[Player] Hatch: ${params?.state}`,
    'action.open': 'open',
  })[key] ?? key;
  const entry = { key: 'battleLog.hatch', params: { stateKey: 'action.open' } };
  assert.equal(localizeCombatLogEntry(entry, translate), '[Player] Hatch: open');
  assert.equal(formatCombatLogSummary(entry, { translate }), 'Hatch: open');
  assert.equal(formatCombatLogSummary(entry, { translate }, true), 'Hatch: open');
});

test('event replay data begins on the settled screen with all extra rolls applied', () => {
  const extraPhases = [{ dice: [1, 6] }, { dice: [5] }];
  const bodyParams = { n: 2 };
  const replay = { kind: 'turnEnd', dice: [4, 6], extraPhases, bodyKey: 'body', bodyParams, effectKey: 'effect' };
  const prepared = prepareCombatLogReplay(replay, key => key === 'effect' ? 'Resolved' : key);
  assert.equal(prepared.state.stage, 'hold');
  assert.equal(prepared.state.historyReplay, true);
  assert.equal(prepared.state.effectApplied, true);
  assert.equal(prepared.state.effectType, 'none');
  assert.equal(prepared.state.effectName, 'Resolved');
  assert.equal(prepared.state.primaryDice, replay.dice);
  assert.equal(prepared.state.extraPhases, extraPhases);
  assert.equal(prepared.state.extraIdx, 2);
  assert.equal(prepared.state.bodyParams, bodyParams);
});

test('casualty replay keeps the recorded text and counts the provider lines', () => {
  const replay = { kind: 'casualty', dice: [6, 1], providerText: 'First\nSecond',
    resultText: 'One casualty', hits: 1, limit: 3 };
  const prepared = prepareCombatLogReplay(replay, key => key);
  assert.equal(prepared.providerLines, 2);
  assert.equal(prepared.providerText, 'First\nSecond');
  assert.equal(prepared.resultText, 'One casualty');
  assert.deepEqual(prepared.state, {
    stage: 'hold', t: 0, historyReplay: true, dice: [6, 1], hits: 1, limit: 3, applied: true,
  });
});
