const { test } = require('node:test');
const assert = require('node:assert/strict');
const methods = require('./helpers/BattleSceneMethods.cjs');
const { TurnWaitClock, PlaytestRecorder } = methods.loadProjectTs('../../assets/scripts/core/PlaytestRecord.ts');
const { summarizeWaits } = require('../tools/reportTurnWait.cjs');

test('serialized visual samples are repeatable, independent across actors, and do not roll combat dice', () => {
  const { seedSavedVisuals, savedVisualRandom } = methods.loadProjectTs('../../assets/scripts/core/SavedVisualRandom.ts');
  const { RNG } = methods.loadProjectTs('../../assets/scripts/core/Dice.ts');
  const dice = new RNG(7433);
  const trial = (turn, extra) => {
    const a = {id: 'a'}, b = {id: 'b'};
    seedSavedVisuals([a, b], dice.getState(), turn);
    const first = savedVisualRandom(a)();
    for (let i = 0; i < extra; i++) savedVisualRandom(b)();
    return [first, savedVisualRandom(a)()];
  };
  assert.deepEqual(trial(1, 0), trial(1, 10));
  assert.notDeepEqual(trial(1, 0), trial(2, 0));
  assert.equal(dice.getState(), 7433);
});

test('exclusive turn intervals subtract pauses and keep real time across speed changes', () => {
  let ms = 100;
  const clock = new TurnWaitClock(2, false, () => ms);
  ms += 2; clock.mark('decision');
  ms += 5; clock.mark('motion');
  ms += 20; clock.mark('motion');
  ms += 10; clock.mark('paused');
  ms += 5000; clock.mark('camera');
  ms += 100; clock.mark('confirm');
  ms += 250;
  const sample = clock.finish('ready');
  assert.equal(sample.elapsedMs, 387);
  assert.deepEqual(sample.spans.map(s => [s.part, s.endMs - s.startMs]), [
    ['other', 2], ['decision', 5], ['motion', 30], ['paused', 5000], ['camera', 100], ['confirm', 250],
  ]);
});

test('recorder measures until input is available, counts acknowledgements, and excludes interrupted waits', () => {
  const Scene = methods(['sampleTurnWait']);
  const scene = new Scene();
  const store = new Map();
  global.localStorage = {
    get length() { return store.size; }, key: i => [...store.keys()][i],
    getItem: k => store.get(k), setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k),
  };
  try {
    const rec = new PlaytestRecorder({ mission: { id: 'test' } });
    const at = { turn: 1, phase: 'enemy', rng: 345, step: 'choose' };
    Object.assign(scene, { playtest: rec, phase: 'enemy', projectileTraces: [], outcome: 'ongoing',
      isBusy: () => !!scene.turnTransition, playtestMoment: () => at });
    rec.beginWait(1, true);
    scene.diceShow = { stage: 'hold', mg: false };
    scene.combatLogReplayOpen = true;
    scene.sampleTurnWait();
    assert.equal(rec.wait.part, 'paused');
    scene.combatLogReplayOpen = false;
    scene.sampleTurnWait();
    assert.equal(rec.wait.part, 'confirm');
    rec.add('confirm_result', at);
    scene.diceShow = null;
    scene.phase = 'player';
    scene.turnTransition = {};
    scene.sampleTurnWait();
    assert.equal(rec.wait.part, 'transition');
    scene.turnTransition = null;
    scene.sampleTurnWait();
    assert.equal(rec.wait, null);
    rec.beginWait(2, true);
    rec.finish('exit', at);
    const record = JSON.parse([...store.values()][0]);
    assert.deepEqual(record.waits.map(w => [w.result, w.confirmations]), [['ready', 1], ['interrupted', 0]]);
    assert.equal(summarizeWaits([record])[0].count, 1);
  } finally { delete global.localStorage; }
});

test('report separates map, build and speed and ignores mixed speed and legacy attempts', () => {
  const sample = (elapsedMs, speed = 'normal') => ({ turn: 3, speed, elapsedMs, confirmations: 2, result: 'ready',
    spans: [{ part: 'roll', startMs: 0, endMs: elapsedMs }, { part: 'paused', startMs: elapsedMs, endMs: 5000 }] });
  const record = { initial: { mission: {} }, build: 'a', waits: [sample(300), sample(100), sample(900, 'mixed'), sample(125, 'fast')] };
  const rows = summarizeWaits([record, { ...record, initial: { mission: { multiRegion: {} } } }, { ...record, build: 'b' }, {}]);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], {group: 'a/single/normal', count: 2, medianMs: 200, maxMs: 300, longestTurn: 3,
    mainPart: 'roll', mainPartMs: 300, confirmations: 4});
});

const GameSession = { isPvp: false };
const Scene = methods(['update', 'advanceTurnTransition'], {
  GameSession, UITransform: class {}, easeInOutCubic: t => t,
  dismountTankRiders: () => [], clearLockedFire() {}, endAmbushTurn() {}, unitOccupiedHexes: () => [],
});
function fixture(fastAI) {
  const s = new Scene();
  Object.assign(s, { fastAI, phase: 'enemy', mission: { data: {} }, enemyDiceTrayRoot: {},
    enemyIndex: 0, enemyOrder: [{}], allUnits: () => [], mainGunRecoils: new Map(),
    advanceTankWreckWater: () => false, openPendingCombatLogReplayIfReady: () => false });
  for (const name of ['floaters', 'repairIndicators', 'muzzleFlashes', 'muzzleSmokes', 'projectileTraces',
    'highExplosiveBlasts', 'machineGunBursts', 'infantryBulletVolleys', 'infantryRocketTraces', 'sniperBulletTraces']) s[name] = [];
  for (const name of ['syncTerrainLoadingOverlay', 'advanceFogVisionTransition', 'advanceEngineVibration',
    'advanceTankEngineExhaust', 'advanceStukaFlyover', 'advanceAirborneSupport', 'advanceUnitEffects',
    'advancePvpTurnTimer', 'redrawAnimatedUnits', 'refreshEnemyDiceTray', 'applyEnemyDiceSortLayout', 'redraw']) s[name] = () => {};
  return s;
}

test('two speeds preserve AI sort, idle hold and transition callbacks exactly once', () => {
  function run(fastAI) {
    const s = fixture(fastAI), calls = [];
    s.enemyDiceSortAnim = { t: 0, dur: 1, rollDur: .5 };
    s.runNextEnemyStep = () => { calls.push('rolled'); s.enemyDiceResultHold = { t: 0, dur: 1 }; };
    s.beginCurrentEnemyTurn = () => {
      calls.push('next');
      s.turnTransition = { t: 0, panel: { setPosition() {}, getComponent: () => ({ contentSize: { width: 100 } }) },
        root: {}, panelOpacity: {}, onDone: () => { calls.push('ready'); s.phase = 'player'; } };
    };
    let frames = 0;
    while (s.phase !== 'player' && frames < 300) { s.update(1 / 60); frames++; }
    s.update(1 / 60);
    assert.deepEqual(calls, ['rolled', 'next', 'ready']);
    assert.equal(s.enemyIndex, 1);
    return frames;
  }
  // Each of three clocks rounds up independently to the next frame.
  const normal = run(false), fast = run(true);
  assert.ok(Math.abs(normal - 3.45 * 60) <= 3, String(normal));
  assert.ok(Math.abs(fast - 3.45 * 30) <= 3, String(fast));
});

test('2x never speeds up the player, PVP, result dialogs, or a replay', () => {
  for (const [phase, pvp, replay, expected] of [['ally', false, false, .2], ['enemy', false, false, .2],
    ['enemy', true, false, .1], ['enemy', false, true, .1], ['player', false, false, .1]]) {
    GameSession.isPvp = pvp;
    const s = fixture(true);
    s.phase = phase;
    s.combatLogReplayOpen = replay;
    s.diceShow = {};
    s.advanceDiceShow = dt => assert.equal(dt, .1);
    s.turretAimAnim = { t: 0, dur: 1, unit: {} };
    s.update(.1);
    assert.equal(s.turretAimAnim.t, expected);
  }
});
