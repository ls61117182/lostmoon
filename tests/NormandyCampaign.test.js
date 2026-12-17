const assert = require('node:assert/strict');
const { test } = require('node:test');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { buildNormandy, settleNormandy, normandyOffer, normandyHints, normandySubtitle } = core('NormandyCampaign');
const { getCampaign, NORMANDY_ID } = core('CampaignDB');
const { loadMission } = core('MissionLoader');
const { checkOutcome } = core('Objective');
const { areaExit, canSettleArea } = core('AreaObjectives');
const { offsetToAxial, neighbor, neighbors } = core('HexGrid');
const { roundEventsForTurn } = core('RoundEvents');
const { readCampaignRun, writeCampaignRun } = core('CampaignRunStore');
const start = () => buildNormandy(getCampaign(NORMANDY_ID));
const enter = (run, i) => loadMission(run.segmentMissionData[i]);
function move(m, goal, turn = 1) {
  m.sherman.pos = offsetToAxial(goal.at);
  return checkOutcome(m, turn);
}
function leave(m, turn = 1) {
  const exit = areaExit(m);
  assert.ok(exit);
  m.sherman.pos = offsetToAxial(exit.evacAt);
  assert.equal(checkOutcome(m, turn), 'ongoing');
  m.playerTankEvacuated = true;
  assert.equal(checkOutcome(m, turn), 'victory');
}

test('fixed maps have reachable flags and exact exit/entry alignment', () => {
  const run = start();
  assert.equal(run.segmentMissionData.length, 3);
  for (const [index, data] of run.segmentMissionData.entries()) {
    const { map, sherman } = enter(run, index);
    const a = data.objective.area;
    const queue = [sherman.pos], seen = new Set();
    const key = p => p.q + ',' + p.r;
    for (const p of queue) {
      if (seen.has(key(p))) continue;
      seen.add(key(p));
      for (const n of neighbors(p)) if (map.has(n) && map.canUnitCrossEdge(p, n, sherman)) queue.push(n);
    }
    for (const goal of [a.main, a.second, ...a.optional].filter(Boolean)) assert.ok(seen.has(key(offsetToAxial(goal.at))));
    if (index === 2) continue;
    const next = neighbor(offsetToAxial(data.objective.evacAt), data.objective.evacExitDir);
    assert.ok(!map.has(next));
    assert.deepEqual(enter(run, index + 1).sherman.pos, next);
  }
});

test('early intel is earned once and never gates the normal event warning', () => {
  for (const scout of [false, true]) {
    const run = start(), m = enter(run, 0);
    if (scout) move(m, m.data.objective.area.optional[0]);
    leave(m);
    for (let i = 0; i < 2; i++) settleNormandy(run.normandy, 0, m.areaProgress);
    assert.deepEqual(run.normandy.stars, [+scout]);
    assert.equal(!!normandySubtitle(run.normandy, 1, false), scout);
    const v = enter(run, 1);
    assert.match(normandyHints(1, v.areaProgress, 1, false, false).join(''), /第 3 回合末/);
    assert.deepEqual([1, 2, 3, 4].map(t => roundEventsForTurn(v.data.roundEvents, t).length), [0, 0, 1, 0]);
  }
});

test('rescue requires the square by T6 and the named ally until exit', () => {
  const run = start(), late = enter(run, 1);
  assert.equal(areaExit(late), undefined);
  assert.equal(checkOutcome(late, 6, true), 'defeat');
  const m = enter(run, 1);
  assert.equal(move(m, m.data.objective.area.main, 6), 'ongoing');
  assert.ok(areaExit(m));
  m.allies[0].destroyed = true;
  assert.equal(checkOutcome(m, 7), 'defeat');
  settleNormandy(run.normandy, 1, m.areaProgress);
  assert.deepEqual(run.normandy.stars, []);
});

test('village rewards can be earned independently and pool trials suppress the swap', () => {
  for (const mask of [0, 1, 2, 3, 7]) {
    const run = start(), first = enter(run, 0);
    leave(first);
    settleNormandy(run.normandy, 0, first.areaProgress);
    const m = enter(run, 1), a = m.data.objective.area;
    move(m, a.main);
    if (mask & 1) move(m, a.optional[0]);
    if (mask & 2) move(m, a.optional[1]);
    leave(m);
    settleNormandy(run.normandy, 1, m.areaProgress, mask & 4 ? { mode: 'pool', id: 'paired_refund' } : null);
    assert.equal(run.normandy.exitIntel, !!(mask & 1));
    assert.equal(run.normandy.swapEarned, !!(mask & 2) && !(mask & 4));
    assert.equal(run.normandy.stars[1], +(!!(mask & 1)) + +(!!(mask & 2)));
  }
});

test('one replacement survives reload, rejects a stale checkpoint and cannot be spent twice', () => {
  const run = start(), state = run.normandy, mission = enter(run, 2);
  Object.assign(state, { stars: [0, 1], swapEarned: true });
  const ids = ['wide_tracks', 'camouflage_net'];
  const hand = () => normandyOffer(state, 2, ids, null);
  const original = hand();
  const storage = new Map();
  global.localStorage = { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k, v) };
  try {
    const Scene = scenes(['swapNormandyCard'], { t: x => x });
    const b = Object.assign(new Scene(), { campaignRuntime: run, mission, activeCampaignSegmentIndex: 2,
      campaignUpgradeChoiceRoot: { destroy() {} }, campaignUpgradeSelectedIndex: 1,
      campaignUpgradeChosenSegments: new Set([0, 1]), campaignUpgradeCandidates: original,
      captureBattleSnapshot: () => ({ sherman: {}, missionId: mission.data.id }), rng: { getState: () => 9 },
      flashBattleSettingsHint() {}, persistCurrentSnapshot: () => false,
      openCampaignUpgradeChoiceForCurrentSegment() { this.campaignUpgradeChoiceRoot = {}; this.campaignUpgradeCandidates = hand(); },
      selectCampaignUpgradeCandidate() {} });
    b.swapNormandyCard();
    assert.equal(state.swappedSlot, undefined);
    b.persistCurrentSnapshot = save => {
      writeCampaignRun({ version: 1, runtime: run, mission: mission.data, segmentIndex: 2, save, upgradeIds: ids, chosenSegments: [0, 1] });
      return true;
    };
    b.swapNormandyCard();
    b.campaignUpgradeSelectedIndex = 2;
    b.swapNormandyCard();
    assert.equal(state.swappedSlot, 1);
    const restored = readCampaignRun();
    const changed = normandyOffer(restored.runtime.normandy, 2, ids, null);
    assert.deepEqual(changed, b.campaignUpgradeCandidates);
    assert.deepEqual(changed.map((id, i) => id !== original[i]), [false, true, false]);
    assert.ok(!original.includes(changed[1]) && !ids.includes(changed[1]));
    writeCampaignRun({ ...restored, checkpoint: { routeSeed: state.seed + 1, segmentIndex: 2, save: restored.save } });
    assert.equal(readCampaignRun(), null);
  } finally { delete global.localStorage; }
});

test('final extraction can settle immediately or continue for the two-turn bonus', () => {
  const run = start();
  for (const stay of [false, true]) {
    const m = enter(run, 2), a = m.data.objective.area;
    assert.equal(move(m, a.main), 'ongoing');
    assert.ok(canSettleArea(m));
    if (stay) {
      move(m, a.optional[0]);
      move(m, a.optional[1]);
      assert.equal(checkOutcome(m, 2, true), 'ongoing');
      assert.equal(checkOutcome(m, 2, true), 'ongoing');
      assert.equal(checkOutcome(m, 3, true), 'victory');
    } else assert.equal(checkOutcome(m, 1, false, true), 'victory');
    assert.equal(m.areaProgress.awarded, stay ? 3 : 0);
  }
});
