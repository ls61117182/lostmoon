const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText, filename);
};
const storage = new Map();
global.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
};
const core = '../assets/scripts/core/';
const { GameSession } = require(core + 'GameSession.ts');
const { CAMPAIGNS, JUNCTION_ID, NORMANDY_ID, STANDARD_ID } = require(core + 'CampaignDB.ts');
const { buildStandard, stageResult } = require(core + 'StandardCampaign.ts');
const { enterCrewStage } = require(core + 'CampaignCrew.ts');
const { buildNormandy } = require(core + 'NormandyCampaign.ts');
const { buildJunctionCampaign, chooseRoute } = require(core + 'CampaignRoutes.ts');
const { stitchCampaignMissions } = require(core + 'CampaignRuntime.ts');
const { loadMission } = require(core + 'MissionLoader.ts');
const { RNG } = require(core + 'Dice.ts');
const { captureSave, applySave } = require(core + 'SaveLoad.ts');
const { backupLegacyMissionSave, writeActiveSaveRaw, readActiveSaveRaw, getActiveSaveKey } = require(core + 'SaveSlot.ts');
const { requiresHardcoreRestart } = require(core + 'GameMode.ts');
const { CustomMissionStore } = require(core + 'CustomMissionStore.ts');
const { readCampaignRun, writeCampaignRun } = require(core + 'CampaignRunStore.ts');
const { MenuProgress, getChapterLevels, getRandomMissionLevels } = require(core + 'LevelDB.ts');

function runFor(campaign) {
  GameSession.reset();
  GameSession.setGameMode('classic');
  assert.equal(GameSession.selectCampaign(campaign.levelId, campaign.id), true);
  const packages = GameSession.selectedCampaignPackages;
  const fork = campaign.id === JUNCTION_ID ? buildJunctionCampaign(campaign) : null;
  const demo = campaign.id === STANDARD_ID ? buildStandard(campaign) : campaign.id === NORMANDY_ID ? buildNormandy(campaign) : null;
  if (demo?.normandy.standard) {
    demo.normandy.standard.hard = false;
    demo.normandy.standard.stages.push(stageResult(loadMission(demo.data), 4, null, [], 'wide_tracks', true));
  }
  if (demo) demo.normandy.stars.push(0);
  const missions = fork || demo ? [] : packages ? packages.map(pkg => pkg.mission) : campaign.segments.map(segment =>
    JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/resources', segment.missionPath + '.json'), 'utf8').replace(/^\uFEFF/, '')));
  const runtime = demo ?? (fork ? chooseRoute(fork, fork.junction.routes[0]) : stitchCampaignMissions(GameSession.selectedCampaign, missions));
  const data = runtime.segmentMissionData[1];
  const mission = loadMission(data, new RNG(72));
  mission.sherman.fireLevel = 1;
  const save = captureSave({
    gameMode: 'hardcore', missionId: data.id, mission, turn: 7, phase: 'player',
    movesLeft: 0, attacksLeft: 1, miscDone: true, playerStep: 'attack',
    hatchChangedThisTurn: true, phaseDice: [{ pip: 4, used: true }, { pip: 6, used: false }],
  });
  if (runtime.normandy?.standard) save.campaignCrew = enterCrewStage(mission.sherman, 2, 72);
  return {
    version: 1, runtime, mission: data, segmentIndex: 1, save, packages,
    upgradeIds: ['wide_tracks', 'commander_ballistic_shield'], chosenSegments: [0, 1],
    checkpoint: { campaignId: campaign.id, segmentIndex: 1, save, route: runtime.junction?.selected, routeSeed: (runtime.junction ?? runtime.normandy)?.seed },
    commanderShieldAvailable: false, paralyzedProtectionAvailable: false, retainedAttackDiePip: 5,
  };
}

test('campaign and standalone entry both use hardcore with an old classic preference', () => {
  MenuProgress.setGameMode('classic');
  for (const campaign of CAMPAIGNS) {
    GameSession.reset();
    GameSession.setGameMode('classic');
    GameSession.selectCampaign(campaign.levelId, campaign.id);
    assert.equal(GameSession.gameMode, 'hardcore');
    GameSession.setGameMode('classic');
    assert.equal(GameSession.gameMode, 'hardcore');
    assert.equal(MenuProgress.load().gameMode, 'hardcore');
    GameSession.selectMission(1, 'missions/mission_01');
    GameSession.setGameMode(MenuProgress.load().gameMode);
    assert.equal(GameSession.gameMode, 'hardcore');
  }
});

test('classic Continue backs up the original and its map before offering a Hardcore restart', () => {
  const source = fs.readFileSync(path.join(__dirname, '../assets/scripts/view/MainMenuScene.ts'), 'utf8');
  const ast = ts.createSourceFile('MainMenuScene.ts', source, ts.ScriptTarget.Latest, true);
  const menu = ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'MainMenuScene');
  const method = menu.members.find(node => node.name?.getText(ast) === 'onClickContinue');
  const code = ts.transpileModule(`function continueSave() ${method.body.getText(ast)}`, {}).outputText;
  const continueSave = new Function(
    'readSaveSafe', 'getActiveSaveKey', 'readActiveSaveRaw', 'backupLegacyMissionSave', 'CustomMissionStore',
    'requiresHardcoreRestart', 'GameSession', 't', 'BTN_CONTINUE', 'BTN_LEVEL_COMPLETED', 'TEXT_SUBTITLE', 'TEXT_PRIMARY',
    `${code}; return continueSave;`,
  )(JSON.parse, getActiveSaveKey, readActiveSaveRaw, backupLegacyMissionSave, CustomMissionStore,
    requiresHardcoreRestart, GameSession, key => key);
  const mission = { id: 'legacy_random', name: 'Legacy map', tiles: [] };
  const packageId = CustomMissionStore.saveTransient('generated_random_legacy_test', {
    schemaVersion: 2, mission, turnEndEvents: [],
  });
  const original = { gameMode: 'classic', missionId: mission.id,
    missionSource: { type: 'custom', packageId }, sherman: { kind: 'sherman' }, turn: 4 };
  const raw = JSON.stringify(original);
  writeActiveSaveRaw(raw);
  const backupKey = `${getActiveSaveKey()}:legacy_rules_backups_v1`;
  let buttons = [];
  let launches = 0;
  let errors = 0;
  const scene = {
    openModal() {
      assert.equal(JSON.parse(storage.get(backupKey))[0].raw, raw);
      return { panel: {} };
    },
    closeModal() { buttons = []; },
    makeLabel() {},
    makeRectButton(_panel, _x, _y, _w, _h, _color, callback) {
      buttons.push(callback);
      return { node: {} };
    },
    loadBattleScene() { launches++; },
    showLegacyRestartError() { errors++; },
    showSaveUnavailable() { errors++; },
  };
  const saveItem = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('storage full'); };
  try {
    continueSave.call(scene);
    assert.equal(errors, 1);
    assert.equal(launches, 0);
    assert.equal(readActiveSaveRaw(), raw);
  } finally {
    localStorage.setItem = saveItem;
  }
  continueSave.call(scene);
  const [backup] = JSON.parse(storage.get(backupKey));
  assert.deepEqual(backup.missionPackage, CustomMissionStore.load(packageId));
  buttons[0]();
  assert.equal(launches, 0);
  assert.equal(readActiveSaveRaw(), raw);
  continueSave.call(scene);
  assert.equal(JSON.parse(storage.get(backupKey)).length, 1);
  buttons[1]();
  assert.equal(launches, 1);
  assert.equal(GameSession.gameMode, 'hardcore');
  assert.equal(GameSession.resumeFromSave, false);
  assert.deepEqual(GameSession.selectedMissionSource, original.missionSource);
  assert.equal(readActiveSaveRaw(), raw, 'the battle replaces the active save only when it saves');

  continueSave.call(scene);
  writeActiveSaveRaw(JSON.stringify({ ...original, turn: 5 }));
  buttons[1]();
  assert.equal(launches, 1);
  assert.equal(errors, 2);
  for (const gameMode of ['hardcore', 'test']) {
    writeActiveSaveRaw(JSON.stringify({ ...original, gameMode }));
    continueSave.call(scene);
    assert.equal(GameSession.resumeFromSave, true);
    assert.equal(GameSession.gameMode, 'hardcore');
  }
  assert.equal(launches, 3);
  assert.equal(JSON.parse(storage.get(backupKey)).length, 1);

  writeActiveSaveRaw(raw);
  CustomMissionStore.saveTransient(packageId, { schemaVersion: 2, mission: { ...mission, id: 'another_map' }, turnEndEvents: [] });
  continueSave.call(scene);
  assert.equal(errors, 3);
  assert.equal(launches, 3);
  assert.equal(readActiveSaveRaw(), raw);
});

test('campaign saves survive process state reset with maps, stage, upgrades and used dice intact', () => {
  for (const campaign of CAMPAIGNS) {
    const run = runFor(campaign);
    writeActiveSaveRaw('standalone save stays untouched');
    writeCampaignRun(run);
    assert.equal(readActiveSaveRaw(), 'standalone save stays untouched');
    GameSession.reset();
    const stored = readCampaignRun();
    assert.deepEqual(stored, JSON.parse(JSON.stringify(run)));
    GameSession.resumeCampaign(stored);
    assert.equal(GameSession.gameMode, 'hardcore');
    assert.equal(GameSession.selectedCampaignId, campaign.id);
    assert.equal(GameSession.campaignResume.segmentIndex, 1);
    assert.deepEqual(GameSession.selectedCampaignPackages, stored.packages);
    const restored = loadMission(stored.mission, new RNG(321));
    const result = applySave(restored, stored.mission.id, stored.save);
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.turn, 7);
    assert.equal(result.playerStep, 'attack');
    assert.deepEqual(result.phaseDice, [{ pip: 4, used: true }, { pip: 6, used: false }]);
    assert.equal(restored.sherman.fireLevel, 1);
    GameSession.clearResumeFlag();
    assert.equal(GameSession.campaignResume, null);
  }
});

test('new standalone saves do not change the campaign save and account slots stay separate', () => {
  const original = readCampaignRun();
  writeActiveSaveRaw('new standalone');
  assert.deepEqual(readCampaignRun(), original);
  storage.set('lone_sherman_auth_session_v1', JSON.stringify({ mode: 'online', username: 'another-user' }));
  assert.equal(readCampaignRun(), null);
  assert.equal(readActiveSaveRaw(), null);
  storage.delete('lone_sherman_auth_session_v1');
  assert.deepEqual(readCampaignRun(), original);
});

test('invalid campaign saves are rejected without damaging the mission slot', () => {
  const key = `${getActiveSaveKey()}:campaign_run_v1`;
  for (const invalid of ['{', 'null', '{}', JSON.stringify({ version: 1, segmentIndex: -1 })]) {
    storage.set(key, invalid);
    assert.equal(readCampaignRun(), null);
    assert.equal(readActiveSaveRaw(), 'new standalone');
  }
});

test('mission catalog exposes fourteen European and twelve Pacific levels plus all seasonal random choices', () => {
  assert.equal(getChapterLevels('europe').length, 14);
  assert.equal(getChapterLevels('pacific').length, 12);
  const before = new Map(storage);
  const random = getRandomMissionLevels();
  assert.equal(random.filter(level => !level.randomMultiRegion).length, 6);
  assert.equal(random.filter(level => level.randomMultiRegion).length, 1);
  assert.deepEqual(storage, before);
});

test('battle exit returns to the matching selector only once', () => {
  GameSession.reset();
  GameSession.selectMission(1, 'missions/mission01');
  GameSession.setMissionMenuTab('pacific');
  GameSession.requestBattleMenuReturn();
  assert.deepEqual(GameSession.consumeBattleMenuReturn(), { kind: 'mission', tab: 'pacific' });
  assert.equal(GameSession.consumeBattleMenuReturn(), null);
  const campaign = CAMPAIGNS.find(c => !c.generator);
  GameSession.selectCampaign(campaign.levelId, campaign.id);
  GameSession.requestBattleMenuReturn();
  assert.equal(GameSession.consumeBattleMenuReturn().kind, 'campaign');
  GameSession.requestBattleMenuReturn();
  GameSession.reset();
  assert.equal(GameSession.consumeBattleMenuReturn(), null);
});
