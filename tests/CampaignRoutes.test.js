const assert = require('node:assert/strict');
const { test } = require('node:test');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { getCampaign, JUNCTION_ID } = core('CampaignDB');
const { buildJunctionCampaign, chooseRoute, validRoute } = core('CampaignRoutes');
const { readCampaignRun, writeCampaignRun } = core('CampaignRunStore');
const { loadMission } = core('MissionLoader');
const { checkOutcome } = core('Objective');
const { areaExit } = core('AreaObjectives');
const grid = core('HexGrid');
const fork = () => buildJunctionCampaign(getCampaign(JUNCTION_ID));

test('a stage checkpoint becomes the continue save even during terrain loading', () => {
  const store = new Map();
  global.localStorage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) };
  try {
    const CheckpointScene = scenes(['writeCampaignSegmentCheckpoint', 'persistCurrentSnapshot'], {
      ...core('CampaignCheckpointStore'), writeCampaignRun, GameSession: { isPvp: false, selectedCampaignPackages: null },
    });
    const initial = fork();
    const runtime = chooseRoute(initial, initial.junction.routes[1]);
    runtime.junction.stars = 1;
    const mission = loadMission(runtime.segmentMissionData[2]);
    const scene = Object.assign(new CheckpointScene(), {
      campaignRuntime: runtime, activeCampaignSegmentIndex: 2, mission,
      campaignUpgradeIds: ['wide_tracks'], campaignUpgradeChosenSegments: new Set([0, 1, 2]),
      captureBattleSnapshot: () => ({ missionId: mission.data.id, turn: 1, sherman: {} }),
      isBusy: () => true, rng: { getState: () => 471 }, battleLog: () => {},
    });
    scene.writeCampaignSegmentCheckpoint();
    const run = readCampaignRun();
    assert.equal(run.segmentIndex, 2);
    assert.equal(run.runtime.junction.stars, 1);
    assert.equal(run.checkpoint.route, 'east');
    assert.equal(run.save.rngState, 471);
    assert.deepEqual(run.save, run.checkpoint.save);
    assert.deepEqual(run.chosenSegments, [0, 1, 2]);
  } finally { delete global.localStorage; }
});

const Scene = scenes(['playerDrivePlan', 'lockRoute', 'tryDriveSherman', 'tryDoublesDriverAdvance'],
  { ...grid, ...core('ActionDice'), chooseRoute, GameSession: { isPvp: false }, t: x => x });

for (const i of [0, 1]) test(['north', 'east'][i] + ' preview, cancellation and failed save spend nothing', () => {
  const runtime = fork(), route = runtime.junction.routes[i];
  const b = Object.assign(new Scene(), { campaignRuntime: runtime, activeCampaignSegmentIndex: 0,
    mission: loadMission(runtime.data), phaseDice: [{ pip: 5, used: false }], phase: 'player', outcome: 'ongoing',
    isBusy: () => false, dieStep: () => 'movement', checkCrewAlive: () => true,
    routePanel: (choice, cb) => { assert.equal(choice, route); b.confirm = cb; },
    writeCurrentSave: () => false, flashBattleSettingsHint: () => {} });
  b.mission.sherman.pos = route.center;
  b.mission.sherman.facing = i ? 0 : 5;
  const before = JSON.stringify(runtime);
  assert.equal(b.playerDrivePlan(1, false).route, route);
  b.tryDriveSherman(0, 1);
  assert.equal(JSON.stringify(runtime), before);
  b.confirm();
  assert.equal(b.phaseDice[0].used, false);
  assert.equal(JSON.stringify(b.campaignRuntime), before);
  b.findDoublesPartner = () => 1;
  b.confirm = null;
  b.tryDoublesDriverAdvance(0);
  assert.ok(b.confirm);
  b.confirm();
  assert.equal(b.campaignRuntime.junction.selected, undefined);
  b.writeCurrentSave = () => true;
  assert.ok(b.lockRoute(route));
  assert.equal(b.campaignRuntime.junction.selected, route.id);
  assert.equal(b.lockRoute(route), false);
});

test('only the open gate and direction allow withdrawal, never a region seam', () => {
  const runtime = fork(), route = runtime.junction.routes.shift();
  const b = Object.assign(new Scene(), { campaignRuntime: runtime, activeCampaignSegmentIndex: 0,
    mission: loadMission(runtime.data), canMoveToBattleTile: () => false });
  b.mission.sherman.pos = route.center;
  b.mission.sherman.facing = 5;
  assert.ok('reason' in b.playerDrivePlan(1, false));
  runtime.junction.routes.push(route);
  b.mission.sherman.facing = 2;
  assert.ok('reason' in b.playerDrivePlan(1, false));
  assert.equal(b.playerDrivePlan(-1, false).route, route);
  b.mission.map.has = () => true;
  assert.ok('reason' in b.playerDrivePlan(-1, false));
});

test('both exits align with the next spawn and lead to the same final mission', () => {
  const runtime = fork();
  assert.equal(runtime.junction.routes.length, 2);
  assert.ok(!runtime.campaign.autoEvacAfterDestroyAll);
  for (const route of runtime.junction.routes) {
    const path = chooseRoute(runtime, route);
    const stages = path.segmentMissionData.map(d => loadMission(d));
    assert.deepEqual(stages[0].sherman.pos, loadMission(runtime.data).sherman.pos);
    assert.deepEqual(stages[1].sherman.pos, route.marker);
    assert.equal(stages[2].data.id, 'junction_rendezvous');
    assert.equal(chooseRoute(path, runtime.junction.routes[1]), undefined);
    for (const i of [0, 1]) {
      const obj = stages[i].data.objective;
      const exit = grid.neighbor(grid.offsetToAxial(obj.evacAt), obj.evacExitDir);
      assert.deepEqual(exit, stages[i + 1].sherman.pos);
      assert.equal(stages[i].map.has(exit), false);
    }
    const { col, row } = path.data.objective.evacAt;
    path.data.tiles[row][col] = null;
    assert.equal(validRoute(path, route.id), undefined);
  }
});

test('rescue unlocks after survival, transit pays only on time, settlement is stable', () => {
  const runtime = fork();
  const stage = i => loadMission(chooseRoute(runtime, runtime.junction.routes[i]).segmentMissionData[1]);
  const lost = stage(0);
  lost.allies[0].destroyed = true;
  assert.equal(checkOutcome(lost, 1), 'defeat');
  for (const [i, turn, expected] of [[0, 4, 2], [1, 6, 1], [1, 7, 0]]) {
    const m = stage(i);
    if (!i) {
      assert.ok(!areaExit(m));
      assert.equal(checkOutcome(m, 3, true), 'ongoing');
    }
    assert.ok(areaExit(m));
    m.playerTankEvacuated = true;
    assert.equal(checkOutcome(m, turn), 'victory');
    assert.equal(checkOutcome(m, turn + 1), 'victory');
    assert.equal(m.areaProgress.awarded, expected);
  }
});

test('save distinguishes undecided, committed and entered', () => {
  const store = new Map();
  global.localStorage = { getItem: k => store.get(k), setItem: (k, v) => store.set(k, v) };
  try {
    const initial = fork();
    const roundtrip = (runtime, segmentIndex) => {
      const mission = runtime.segmentMissionData[segmentIndex];
      writeCampaignRun({ version: 1, runtime, mission, segmentIndex, save: { missionId: mission.id, sherman: {} },
        upgradeIds: [], chosenSegments: [] });
      return readCampaignRun();
    };
    assert.equal(roundtrip(initial, 0).runtime.junction.selected, undefined);
    assert.equal(roundtrip(initial, 1), null);
    for (const route of initial.junction.routes) {
      const pending = roundtrip(chooseRoute(initial, route), 0);
      assert.equal(pending.runtime.junction.selected, route.id);
      const entered = roundtrip(pending.runtime, 1);
      assert.equal(entered.runtime.junction.seed, initial.junction.seed);
      assert.equal(entered.mission.id, 'junction_' + route.id);
      assert.equal(chooseRoute(entered.runtime, entered.runtime.junction.routes[0]), undefined);
    }
  } finally { delete global.localStorage; }
});
