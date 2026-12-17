const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');

require.extensions['.ts'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, filename);
const { getGameModeConfig, isGameMode, normalizeSelectedGameMode } = require('../assets/scripts/core/GameMode.ts');
const { actionDicePool, rollActionDice, classifyMoveDie, classifyAttackDie, classifyMiscDie, canReserveDie } = require('../assets/scripts/core/ActionDice.ts');
const { effectiveTankCrew, resolvedLoadedShell } = require('../assets/scripts/core/types.ts');
const { loadMission } = require('../assets/scripts/core/MissionLoader.ts');
const { captureSave, applySave } = require('../assets/scripts/core/SaveLoad.ts');
const { RNG } = require('../assets/scripts/core/Dice.ts');
const { GAME_VERSION, GAME_BUILD } = require('../assets/scripts/core/BuildProfile.ts');
const { PlaytestRecorder, playtestMapSeed, readPlaytestRecords } = require('../assets/scripts/core/PlaytestRecord.ts');

// Execute the actual scene methods without loading the Cocos renderer.
const source = fs.readFileSync('assets/scripts/view/BattleScene.ts', 'utf8');
const ast = ts.createSourceFile('BattleScene.ts', source, ts.ScriptTarget.Latest, true);
const sceneClass = ast.statements.find(s => ts.isClassDeclaration(s) && s.name.text === 'BattleScene');
const names = ['enterPhase', 'enterPhaseIfChoose', 'endCurrentSubPhase', 'dieStep', 'findDoublesPartner', 'beginPlayerDiceSortAnim',
  'selectGunDie', 'selectGunDieDoubles', 'selectPrecisionGunDie', 'selectMGDie', 'tryReload',
  'tryTurnSherman', 'tryDriveSherman', 'autoEnterPhaseWhenReady', 'beginPlayerPhaseForNewTurn',
  'usePhaseDice', 'completePhaseDiceAction', 'autoEndPhaseIfDone', 'dieActionHint', 'playerDieFillColor', 'refreshDiceTray', 'canToggleHatch'];
const methods = names.map(name => sceneClass.members.find(m => m.name?.getText(ast) === name).getText(ast));
const session = { gameMode: 'hardcore', isPvp: false };
const context = vm.createContext({ ...require('../assets/scripts/core/TankRiding.ts'),
  ...require('../assets/scripts/core/UnitFootprint.ts'), ...require('../assets/scripts/core/CampaignUpgrade.ts'),
  GameSession: session, getGameModeConfig, actionDicePool, rollActionDice, canReserveDie,
  effectiveTankCrew, resolvedLoadedShell, effectiveDiceTerrain: tile => tile.terrain, DICE_ROLL_DUR: 1, playDiceRoll() {},
  clearLockedFire() {}, beginAmbushTurn() {}, classifyMoveDie, classifyAttackDie, classifyMiscDie, t: key => key,
  AI_ATTACK_DIE_FILL: 'attack-red', AI_MOVE_DIE_FILL: 'move-green', AI_MISC_DIE_FILL: 'misc',
  DIE_HINT_GREEN: 'green', DIE_HINT_RED: 'red', DIE_HINT_GREY: 'grey',
  visibleSizeInRootSpace: () => ({ width: 1280 }), UI_ROOT_SCALE: 1.5, ADVANCE_BTN_W: 160,
});
const code = `class BattleScene { static PLAYER_DICE_SORT_DUR = 1; static DICE_TRAY_SLOT = 72;
  static DICE_TRAY_GAP = 12; ${methods.join('\n')} }; globalThis.Scene = BattleScene;`;
vm.runInContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, context);
const plain = value => JSON.parse(JSON.stringify(value));
function harness(mode = 'hardcore') {
  session.gameMode = mode;
  const h = new context.Scene();
  const missionData = JSON.parse(fs.readFileSync('assets/resources/missions/mission_03.json', 'utf8'));
  h.mission = loadMission(missionData, undefined, { hardcore: mode !== 'classic' });
  h.allUnits = () => [h.mission.sherman, ...h.mission.allies, ...h.mission.enemies];
  Object.assign(h, { playerStep: 'choose', phase: 'player', outcome: 'ongoing', movementDone: false,
    attackDone: false, miscDone: false, phaseDice: [], rng: { d6: (() => { let n = 0; return () => ++n % 6 + 1; })() },
    campaignUpgradesEnabled: () => false, campaignUpgradeActive: () => false, isBusy: () => false,
    clearGunSelection() {}, closeDiePopover() {}, updateHUD() {}, redraw() {}, refreshPhaseUI() {}, battleLogI18n() {},
    playerDiceSlotX: i => i * 50, fadeTankTracksAtTurnEnd() {}, beginFireCheckPhase() {},
  });
  return h;
}

test('Classic is recognized as a legacy rules profile, and live selections normalize to Hardcore', () => {
  assert.equal(isGameMode('classic'), true);
  assert.equal(isGameMode('hardcore'), true);
  assert.equal(isGameMode('test'), false);
  assert.equal(normalizeSelectedGameMode('test'), 'hardcore');
  assert.equal(normalizeSelectedGameMode('classic'), 'hardcore');
  assert.equal(getGameModeConfig('hardcore').precisionFire, true);
});

test('combined roll uses both hardcore pools from the same starting terrain and crew', () => {
  const h = harness();
  h.enterPhase('attack');
  const s = h.mission.sherman;
  const options = { terrain: h.mission.map.get(s.pos).terrain, crew: effectiveTankCrew(s),
    hatchOpen: !!s.hatchOpen, hardcore: true, commanderBonusWithoutOpenHatch: true,
    mobility: s.stats.mobility, firepower: s.stats.firepower };
  const attack = actionDicePool({ ...options, subPhase: 'attack' });
  const movement = actionDicePool({ ...options, subPhase: 'movement' });
  assert.equal(h.phaseDice.length, attack + movement);
  assert(h.phaseDice.slice(0, attack).every(d => d.type === 'attack'));
  assert(h.phaseDice.slice(attack).every(d => d.type === 'movement'));
  assert.equal(h.playerDiceRollAnim.finalPips.length, attack + movement);
  assert.equal(h.playerDiceRollAnim.logEntry.params.phaseKey, 'battleLog.phase.attackMovement');
});

test('campaign bonuses are calculated separately for attack and movement dice', () => {
  const baseline = harness(); baseline.enterPhase('attack');
  const h = harness();
  h.campaignUpgradesEnabled = () => true;
  h.campaignUpgradeIds = ['wide_tracks'];
  h.mission.map.get(h.mission.sherman.pos).terrain = 'mud';
  const withoutUpgrade = harness();
  withoutUpgrade.mission.map.get(withoutUpgrade.mission.sherman.pos).terrain = 'mud';
  withoutUpgrade.enterPhase('attack');
  h.enterPhase('attack');
  for (const type of ['attack', 'movement']) {
    assert.equal(h.phaseDice.filter(d => d.type === type).length,
      withoutUpgrade.phaseDice.filter(d => d.type === type).length + 1);
  }
});

function reserveBattle() {
  const h = harness();
  h.turn = 1;
  h.activeCampaignSegmentIndex = 0;
  h.campaignUpgradeActive = id => id === 'chosen_reserve';
  h.refreshReportStrip = () => {};
  h.enterPhase('attack');
  h.playerDiceRollAnim = null;
  return h;
}

test('a single chosen die enters its original column without another roll, even next to an identical new face', () => {
  for (const type of ['movement','attack']) {
    const h = reserveBattle();
    const slot = h.phaseDice.find(d => d.type === type);
    slot.pip = 4;
    const saved = { type, pip:4, rollId:slot.rollId };
    h.endCurrentSubPhase('player_ended',slot);
    assert.equal(slot.used,false);
    assert.deepEqual(plain(h.chosenReserve), saved);
    h.endCurrentSubPhase('player_ended',slot);
    assert.deepEqual(plain(h.chosenReserve), saved);
    h.enterPhase('misc');
    assert.equal(h.phaseDice.some(d => d.carried),false);
    assert.deepEqual(plain(h.chosenReserve), saved);
    h.turn++;
    h.playerStep = 'choose';
    h.movementDone = h.attackDone = false;
    let rolls = 0;
    h.rng = {d6() {rolls++; return 4;}};
    h.enterPhase('attack');
    assert.equal(h.phaseDice.length, rolls + 1);
    assert.equal(h.chosenReserve, undefined);
    h.playerDiceRollAnim = null;
    h.beginPlayerDiceSortAnim();
    const carried = h.phaseDice.find(d => d.carried);
    assert.deepEqual(plain(carried), {...saved, used:false, carried:true});
    assert.equal(h.phaseDice.filter(d => d.carried).length, 1);
    assert.equal(canReserveDie(carried),false);
    h.endCurrentSubPhase('player_ended',carried);
    assert.equal(h.playerStep,'attack');
    const fresh = h.phaseDice.find(d => d.type === type && canReserveDie(d));
    assert.notEqual(fresh.rollId, carried.rollId);
    assert.equal(fresh.pip,carried.pip);
    assert.equal(h.findDoublesPartner(h.phaseDice.indexOf(carried)) >= 0, true);
    h.endCurrentSubPhase('player_ended',fresh);
    assert.equal(h.chosenReserve.rollId,fresh.rollId);
  }
});

test('manual reserve rejects stale, used, returned or misc dice and allows ending without a choice', () => {
  const h = reserveBattle();
  const first = h.phaseDice[0];
  for (const invalid of [{...first}, ...[{used:true},{returned:true},{type:undefined},{carried:true}].map(x=>({...first,...x}))]) {
    if (!canReserveDie(invalid)) h.phaseDice.push(invalid);
    h.endCurrentSubPhase('player_ended',invalid);
    assert.equal(h.playerStep,'attack');
    assert.equal(h.chosenReserve,undefined);
  }
  h.isBusy = () => true;
  h.endCurrentSubPhase('player_ended',first);
  assert.equal(h.playerStep,'attack');
  h.isBusy = () => false;
  h.endCurrentSubPhase();
  assert.equal(h.chosenReserve,undefined);
  assert.equal(h.retainedCampaignAttackDiePip,null);
  h.enterPhase('misc');
  h.endCurrentSubPhase('player_ended',h.phaseDice[0]);
  assert.equal(h.playerStep,'misc');
  assert.equal(h.chosenReserve,undefined);
});

test('returned dice never enter storage, and carried identities survive tray sorting', () => {
  const h = harness();
  h.turn = 2;
  h.campaignUpgradeActive = id => ['ammo_handling_optimization','paired_refund'].includes(id);
  h.playerStep = 'attack';
  h.refreshReportStrip = () => {};
  h.phaseDice = [{pip:1,type:'attack',returned:true}, {pip:4,type:'attack',rollId:'prior-roll'}];
  h.endCurrentSubPhase();
  assert.equal(h.retainedCampaignAttackDiePip, 4);
  h.turn++;
  h.movementDone = h.attackDone = false;
  h.enterPhase('attack');
  h.playerDiceRollAnim = null;
  h.beginPlayerDiceSortAnim();
  const carried = h.phaseDice.find(d => d.carried);
  assert.equal(carried.rollId, 'prior-roll');
  assert.equal(carried.pip, 4);
  assert.equal(new Set(h.phaseDice.map(d => d.rollId)).size, h.phaseDice.length);
  h.phaseDice = [{pip:2, type:'attack', returned:true}];
  h.endCurrentSubPhase();
  assert.equal(h.retainedCampaignAttackDiePip, null);
});

test('campaign retained dice stay attack dice and never retain unused movement dice', () => {
  const h = harness();
  h.campaignUpgradeActive = id => id === 'ammo_handling_optimization';
  h.retainedCampaignAttackDiePip = 4;
  h.enterPhase('attack');
  assert.deepEqual(plain(h.phaseDice.at(-1)), { pip: 4, used: false, type: 'attack' });
  assert.equal(h.retainedCampaignAttackDiePip, null);
  h.phaseDice = [{ pip: 1, type: 'movement' }, { pip: 5, type: 'attack' },
    { pip: 2, type: 'attack', used: true }];
  h.endCurrentSubPhase();
  assert.equal(h.retainedCampaignAttackDiePip, 5);
  h.playerStep = 'attack';
  h.phaseDice = [{ pip: 1, type: 'movement' }];
  h.endCurrentSubPhase();
  assert.equal(h.retainedCampaignAttackDiePip, null);
});

test('legacy test preferences and session selections resume as Hardcore', () => {
  const storage = new Map();
  global.localStorage = { getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value) };
  const { MenuProgress, MENU_STATE_KEY } = require('../assets/scripts/core/LevelDB.ts');
  const { GameSession } = require('../assets/scripts/core/GameSession.ts');
  storage.set(MENU_STATE_KEY, JSON.stringify({ gameMode: 'test' }));
  assert.equal(MenuProgress.load().gameMode, 'hardcore');
  GameSession.reset();
  GameSession.setGameMode('test');
  assert.equal(GameSession.gameMode, 'hardcore');
});

test('sorting groups attack before movement and sorts pips inside each group', () => {
  const h = harness();
  h.phaseDice = [{ pip: 6, type: 'attack' }, { pip: 3, type: 'attack' },
    { pip: 5, type: 'movement' }, { pip: 1, type: 'movement' }];
  assert.equal(h.beginPlayerDiceSortAnim(), true);
  assert.deepEqual(plain(h.phaseDice), [{ pip: 3, type: 'attack' }, { pip: 6, type: 'attack' },
    { pip: 1, type: 'movement' }, { pip: 5, type: 'movement' }]);
  assert.deepEqual(plain(h.playerDiceSortAnim.fromX), [50, 0, 150, 100]);
});

test('matching dice cannot form a pair across action columns', () => {
  const h = harness(); h.playerStep = 'attack';
  h.phaseDice = [{ pip: 6, type: 'attack' }, { pip: 6, type: 'movement' }, { pip: 6, type: 'movement' }];
  assert.equal(h.findDoublesPartner(0), -1);
  assert.equal(h.findDoublesPartner(1), 2);
  h.phaseDice[2].used = true;
  assert.equal(h.findDoublesPartner(1), -1);
  assert.equal(h.dieStep(0), 'attack');
  assert.equal(h.dieStep(1), 'movement');
});

test('same-pip dice show their own column action and color', () => {
  const h = harness(); h.playerStep = 'attack'; h.campaignReadyRackCanReloadShootingDice = () => false;
  assert.equal(h.dieActionHint(1, 'attack').text, 'die.hint.reload');
  assert.equal(h.dieActionHint(1, 'movement').text, 'die.hint.reverse');
  assert.equal(h.dieActionHint(6, 'attack').text, 'die.hint.gun');
  assert.equal(h.dieActionHint(6, 'movement').text, 'die.hint.drive');
  assert.equal(h.playerDieFillColor('attack'), 'attack-red');
  assert.equal(h.playerDieFillColor('movement'), 'move-green');
});

test('large combined trays shrink inside the space reserved beside Next Phase', () => {
  const h = harness(); let scale;
  h.phaseDice = Array.from({ length: 20 }, () => ({ pip: 1 }));
  h.diceTrayRoot = { setScale: x => { scale = x; } };
  h.ensureDiceVisualCount = () => {}; h.diceVisuals = [];
  h.refreshDiceTray();
  assert(scale < 1 && scale > 0);
  assert(20 * 72 * scale + 19 * 12 * scale <= 1280 - 2 * (160 + 40));
  session.gameMode = 'classic'; h.refreshDiceTray(); assert.equal(scale, 1);
});

test('movement dice cannot be selected for gun, precision, MG, or loading actions', () => {
  const h = harness(); h.playerStep = 'attack';
  h.phaseDice = [1, 3, 5, 6].map(pip => ({ pip, used: false, type: 'movement' }));
  h.selectedGunDieIdx = -1; h.selectedMGDieIdx = -1;
  const before = plain(h.mission.sherman);
  for (let i = 0; i < h.phaseDice.length; i++) {
    h.selectGunDie(i); h.selectGunDieDoubles(i); h.selectPrecisionGunDie(i); h.selectMGDie(i); h.tryReload(i);
  }
  assert.equal(h.selectedGunDieIdx, -1);
  assert.equal(h.selectedMGDieIdx, -1);
  assert.deepEqual(plain(h.mission.sherman), before);
});

test('attack dice cannot drive or turn the tank', () => {
  const h = harness(); h.playerStep = 'attack';
  h.phaseDice = [1, 3, 5, 6].map(pip => ({ pip, used: false, type: 'attack' }));
  const before = plain(h.mission.sherman);
  for (let i = 0; i < h.phaseDice.length; i++) { h.tryDriveSherman(i, 1); h.tryTurnSherman(i, 1); }
  assert.deepEqual(plain(h.mission.sherman), before);
});

test('ending the combined phase marks both columns done and allows misc directly', () => {
  const h = harness(); h.playerStep = 'attack';
  h.endCurrentSubPhase();
  assert.equal(h.movementDone, true); assert.equal(h.attackDone, true);
  assert.equal(h.playerStep, 'choose');
  h.enterPhase('misc'); assert.equal(h.playerStep, 'misc');
  assert(h.phaseDice.every(d => d.type === undefined));
});

test('consuming the last movement die completes the combined phase only after its action', () => {
  const h = harness(); h.playerStep = 'attack';
  h.phaseDice = [{ pip: 6, used: true, type: 'attack' }, { pip: 5, used: false, type: 'movement' }];
  h.usePhaseDice([1]);
  assert.equal(h.playerStep, 'attack'); assert.equal(h.pendingAutoEndStep, 'attack');
  h.completePhaseDiceAction();
  assert.equal(h.movementDone, true); assert.equal(h.attackDone, true);
});

test('Hardcore waits for the phase button and allows hatch switching before rolling', () => {
  const h = harness();
  h.ambushSightHighlightUntil = new Map();
  Object.assign(h, { clearAIMoveState() {}, clearActiveActingUnit() {}, destroyEnemyDiceTray() {},
    consumeLegacyUnitSmoke() {}, clearSmokeByOwner: () => [], computeOutcome: () => 'ongoing',
    updateOutcomeOverlay() {}, ensurePvpLocalTurnTimer() {}, battleLogI18n() {} });
  const scheduled = []; h.scheduleOnce = fn => scheduled.push(fn);
  h.beginPlayerPhaseForNewTurn();
  assert.equal(h.playerStep, 'choose'); assert.equal(h.phaseDice.length, 0);
  assert.equal(scheduled.length, 0);
  assert.equal(h.canToggleHatch(), null);
  h.enterPhaseIfChoose('attack');
  assert.equal(h.playerStep, 'attack'); assert(h.phaseDice.some(d => d.type === 'movement'));
  assert.equal(h.canToggleHatch(), 'floater.hatchLocked');
});

test('save and restore preserve mixed die types, order, pips and consumed flags', () => {
  const h = harness();
  const dice = [{ pip: 6, used: true, type: 'attack' }, { pip: 1, used: false, type: 'movement' }];
  const save = captureSave({ gameMode: 'hardcore', missionId: h.mission.data.id, mission: h.mission,
    turn: 2, phase: 'player', movesLeft: 2, attacksLeft: 1, miscDone: false,
    playerStep: 'attack', hatchChangedThisTurn: false, phaseDice: dice });
  const restored = applySave(h.mission, h.mission.data.id, JSON.parse(JSON.stringify(save)));
  assert.equal(restored.ok, true); assert.equal(save.gameMode, 'hardcore');
  assert.deepEqual(restored.phaseDice, dice); assert.equal(restored.playerStep, 'attack');
  save.gameMode = 'test';
  save.version = 11;
  const legacy = applySave(h.mission, h.mission.data.id, JSON.parse(JSON.stringify(save)));
  assert.equal(normalizeSelectedGameMode(save.gameMode), 'hardcore');
  assert.equal(legacy.ok, true);
  assert.deepEqual(legacy.phaseDice, dice);
  assert.equal(legacy.turn, 2);
  assert.equal(legacy.playerStep, 'attack');
});

test('a local attempt can be found by build, map seed and input, then reproduce its recorded roll', () => {
  const storage = new Map();
  global.localStorage = {
    get length() { return storage.size; },
    key: index => [...storage.keys()][index] ?? null,
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
  const h = harness();
  h.turn = 1;
  h.rng = new RNG(7431);
  h.playerDieActionItems = () => [{ text: 'enabled' }, { text: 'locked', unavailableReason: 'blocked' }];
  h.playtestMoment = () => ({ turn: h.turn, phase: h.phase, step: h.playerStep, rng: h.rng.getState() >>> 0 });
  const mission = { ...h.mission.data, id: 'random_europe_94753' };
  const snapshot = captureSave({
    gameMode: 'hardcore', missionId: mission.id, mission: h.mission,
    turn: 1, phase: 'player', movesLeft: 2, attacksLeft: 1,
    miscDone: false, playerStep: 'choose', hatchChangedThisTurn: false, phaseDice: [],
  }, false);
  const initial = {
    reason: 'new', mission, mapSeed: playtestMapSeed(mission), setupSeed: 7431,
    rng: h.rng.getState(), language: 'zh', snapshot, turnEndEvents: [],
  };
  h.playtest = new PlaytestRecorder(initial);
  h.playtest.tick(0.15, 'player');
  h.playtest.tick(0.2, 'paused');
  h.playtest.tick(5, 'ai'); // Suspend gap is neither AI nor decision time.
  h.playtest.add('choose_phase', h.playtestMoment(), { choice: 'attack' });
  h.enterPhase('attack');
  h.endCurrentSubPhase();
  h.playtest.finish('exit', h.playtestMoment());
  h.playtest.add('history_review', h.playtestMoment());
  mission.name = 'live data changed after snapshot';
  const [stored] = readPlaytestRecords(`${GAME_VERSION} ${GAME_BUILD} 94753 choose_phase attack`);
  assert.ok(stored);
  assert.notEqual(stored.initial.mission.name, mission.name);
  assert.deepEqual(stored.timeMs, { player: 150, presentation: 0, ai: 0, paused: 200 });
  assert.deepEqual(stored.events.map(event => [event.sequence, event.kind]),
    [[1, 'choose_phase'], [2, 'phase_roll'], [3, 'phase_end']]);
  assert.equal(stored.events[2].details.reason, 'player_ended');
  assert.deepEqual(stored.events[2].pools.map(p => p.type), ['attack', 'movement']);
  for (const pool of stored.events[2].pools) {
    assert.equal(pool.rolled, stored.events[1].details[pool.type].length);
    assert.deepEqual(pool.available[0].actions, ['enabled']);
  }

  const replay = harness();
  replay.mission = loadMission(stored.initial.mission, new RNG(stored.initial.setupSeed), { hardcore: true });
  assert.equal(applySave(replay.mission, stored.initial.mission.id, stored.initial.snapshot).ok, true);
  replay.rng = new RNG(stored.initial.rng);
  replay.enterPhase(stored.events[0].details.choice);
  const rolled = stored.events[1];
  assert.deepEqual(Array.from(replay.phaseDice, die => die.pip), [...rolled.details.attack, ...rolled.details.movement]);
  assert.equal(replay.rng.getState() >>> 0, rolled.rng);

  const retry = new PlaytestRecorder({ ...initial, reason: 'retry' });
  retry.finish('defeat', h.playtestMoment());
  assert.equal(readPlaytestRecords().length, 2);
  assert.equal(readPlaytestRecords('choose_phase').length, 1);
  assert.equal(readPlaytestRecords('defeat')[0].initial.reason, 'retry');
  assert.equal(storage.size, 2);

  // Exercise the menu's actual filter and export callbacks against the stored attempts.
  const menuSource = fs.readFileSync('assets/scripts/view/MainMenuScene.ts', 'utf8');
  const menuAst = ts.createSourceFile('MainMenuScene.ts', menuSource, ts.ScriptTarget.Latest, true);
  const menuClass = menuAst.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'MainMenuScene');
  const openRecords = menuClass.members.find(member => member.name?.getText(menuAst) === 'openPlaytestRecords');
  const controlCallbacks = new Map();
  const searchField = { string: '' };
  let exported;
  const menuContext = vm.createContext({
    ...require('../assets/scripts/core/PlaytestRecord.ts'),
    BUILD_FEATURES: { localPlaytest: true }, t: key => key, readPlaytestRecords,
    Node: class {
      children = [];
      addChild(child) { this.children.push(child); }
    },
    Label: { Overflow: { SHRINK: 1 } }, HorizontalTextAlignment: { LEFT: 0 },
    TEXT_SUBTITLE: '', TEXT_TITLE: '', TEXT_PRIMARY: '', BTN_CONTINUE: '', BTN_LEVEL_COMPLETED: '',
    document: { createElement: () => ({ click() {}, remove() {} }), body: { appendChild() {} } },
    URL: { createObjectURL: blob => { exported = JSON.parse(blob.text); return 'blob:test'; }, revokeObjectURL() {} },
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    setTimeout: callback => callback(),
  });
  const code = `class Menu { ${openRecords.getText(menuAst)} }; globalThis.Menu = Menu;`;
  vm.runInContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText, menuContext);
  const menu = new menuContext.Menu();
  Object.assign(menu, {
    closeModal() {},
    openModal() { return { panel: { addChild() {} } }; },
    makeInputField() { return searchField; },
    makeRectButton(_parent, _x, _y, _width, _height, _color, callback) { return { node: { callback } }; },
    makeLabel(parent, text) {
      if (parent.callback) controlCallbacks.set(text, parent.callback);
      return { string: text };
    },
  });
  menu.openPlaytestRecords();
  searchField.string = '94753 choose_phase';
  controlCallbacks.get('playtest.search')();
  controlCallbacks.get('playtest.export')();
  assert.deepEqual(exported, stored);
  controlCallbacks.get('playtest.batch')();
  assert.deepEqual(exported, [stored]);
});

test('Classic keeps single-column rolling and sequential phase completion', () => {
  for (const mode of ['classic']) {
    const h = harness(mode); h.enterPhase('attack');
    assert(h.phaseDice.every(d => d.type === undefined));
    h.enterPhase = phase => { h.nextPhase = phase; };
    h.endCurrentSubPhase();
    assert.equal(h.attackDone, true); assert.equal(h.movementDone, false); assert.equal(h.nextPhase, 'movement');
  }
});
