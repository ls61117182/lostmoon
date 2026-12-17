const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');

const core = name => sceneMethods.loadProjectTs(`../../assets/scripts/core/${name}.ts`);
const { loadMission } = core('MissionLoader');
const { RNG } = core('Dice');
const { selectTankMachineGun } = core('Combat');
const { HexMap } = core('HexGrid');
const { reloadDifficulty } = core('types');
const missionData = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/resources/missions/mission_03.json'), 'utf8'));
const Scene = sceneMethods([
  'playerDieActionItems', 'dieStep', 'adjacentPartners', 'findDoublesPartner', 'consumeDoubles', 'usePhaseDice',
  'crewActionUnavailable', 'checkCrewAlive', 'turnActionUnavailable', 'driveActionUnavailable', 'visibleMoveBlockerReason', 'playerDrivePlan',
  'reloadActionUnavailable', 'gunActionUnavailable', 'precisionGunActionUnavailable', 'mgActionUnavailable',
  'smokeActionUnavailable', 'playerTurretCanRotate', 'hasSmokeAt',
  'campaignUpgradesEnabled', 'campaignUpgradeActive', 'campaignMovementDiceCanReverseDirection',
  'campaignReadyRackCanReloadShootingDice', 'miscDieCanDeploySmoke',
  'tryDriveSherman', 'tryDoublesDriverAdvance', 'tryReload', 'tryDoublesLoaderReload', 'selectPrecisionGunDie',
  'tryFireSuppress', 'tryRepair', 'trySmoke', 'tryConcealment', 'tryCloseHatchWithDoubles',
], {
  ...core('ActionDice'), ...core('CampaignUpgrade'), ...core('GameMode'), ...core('types'),
  ...core('HexGrid'), ...core('Objective'), ...core('RepairableComponents'), ...core('Ambush'), ...core('LockedFire'),
  GameSession: { gameMode: 'hardcore', isPvp: false },
  t: (key, params) => key === 'action.adjacentAdvance' ? `${params.a}+${params.b}`
    : params?.role ? `${key}:${params.role}` : key,
  Color: class {},
  PHASE_BTN_MOVE: 'move', PHASE_BTN_ATTACK: 'attack', PHASE_BTN_MISC: 'misc',
  DIE_ACTION_DOUBLES: 'pair', DIE_ACTION_UNAVAILABLE: 'unavailable',
  playCannonReload() {}, playCommanderHatch() {},
});

function battle(step = 'attack', upgrades = []) {
  const scene = new Scene();
  const mission = loadMission(missionData, new RNG(213), { hardcore: true });
  const tank = mission.sherman;
  mission.smokeHexes.clear();
  Object.assign(tank, {
    facing: 0, turretFacing: 0, loaded: false, loadedShell: null,
    reloadProgress: 0, smokeAmmoRemaining: 7, fireLevel: 0, hatchOpen: false,
    hidden: false, paralyzed: false, turretDamaged: false, radioDamaged: false,
  });
  const blocked = { terrain: false, unit: false, visible: true, friendly: false };
  const tile = { terrain: 'field' };
  const messages = [];
  // Keep terrain and blockers explicit while running the real action checks and spending code.
  mission.map.get = () => tile;
  mission.map.canUnitCrossEdge = () => !blocked.terrain;
  Object.assign(scene, {
    mission, playerStep: step, phaseDice: [], moveDuration: 0.3,
    turn: 1, phase: 'player', outcome: 'ongoing', isBusy: () => false,
    campaignRuntime: upgrades.length ? {} : null, campaignUpgradeIds: upgrades,
    isCampaignNextSegmentEntry: () => false, canMoveToBattleTile: () => true,
    findMoveBlocker: () => blocked.unit ? {} : null,
    isHexVisible: () => blocked.visible, isUnitVisible: () => blocked.visible,
    areUnitsOnSameSide: () => blocked.friendly,
    spawnFloater(_q, _r, text) { messages.push(text); }, showDieActionUnavailable() {},
    closeDiePopover() {}, refreshPhaseUI() {}, updateHUD() {}, redraw() {}, redrawFogOverlay() {},
    refreshStatusPanel() {}, spawnRepairIndicator() {}, completePhaseDiceAction() {},
    battleLog() {}, battleLogI18n() {}, sendPvpActionResult() {}, breakConcealment() {},
    clearGunSelection() { this.selectedGunDieIdx = this.selectedGunDoublesIdx = this.selectedMGDieIdx = -1; },
    mainGunLoadingLabel() { return ''; },
    deployUnitSmoke(unit) { mission.smokeHexes.add(HexMap.keyOf(unit.pos)); },
  });
  scene.clearGunSelection();
  return { scene, tank, tile, blocked, messages };
}

const die = (pip, type, used = false) => ({ pip, type, used });
const unused = scene => scene.phaseDice.map(slot => !slot.used);
const options = scene => new Map(scene.playerDieActionItems(0).map(item => [item.text, item]));
const names = scene => Array.from(scene.playerDieActionItems(0), item => item.text);
const reload = ['action.reloadAP', 'action.reloadHE', 'action.reloadSmoke'];

test('the design worksheet starts from the actual mixed hand and a single available pair', () => {
  const worksheet = require('../tools/upgradeSynergy.js');
  const { scene, tank } = battle();
  Object.assign(tank, { loaded:true, loadedShell:'ap', reloadProgress:reloadDifficulty(tank) });
  scene.phaseDice = worksheet.start().dice.map(d => die(d.pip,d.type==='move'?'movement':'attack'));
  assert.deepEqual(scene.phaseDice.map((_,i)=>scene.findDoublesPartner(i)),[-1,-1,3,2,-1,-1,-1,-1,-1,-1]);
  const menu = i => new Map(scene.playerDieActionItems(i).map(item=>[item.text,item]));
  const threes = menu(2);
  for (const action of ['action.fireMG','action.doublesGunnerFire','action.reloadHE']) {
    assert.equal(threes.get(action).unavailableReason, null, action);
  }
  assert.ok(!threes.has('action.precisionFire'));
  threes.get('action.reloadHE').onClick();
  assert.deepEqual(unused(scene), [true,true,false,false,true,true,true,true,true,true]);
  assert.equal(scene.findDoublesPartner(2), -1);
});

test('dispatch after spending the worksheet 5 keeps reverse and the attack pair intact', () => {
  const { scene } = battle('attack', ['adjacent_move']);
  scene.phaseDice = require('../tools/upgradeSynergy.js').start().dice
    .map(d => die(d.pip, d.type === 'move' ? 'movement' : 'attack'));
  scene.tryDriveSherman(9, 1);
  assert.ok(scene.phaseDice[9].used);
  scene.anim = null;
  const reports = [], effects = [];
  scene.turnReport = { observe() {}, upgrade: (...args) => reports.push(args) };
  scene.playtestMoment = () => ({ turn: 1 });
  scene.playtest = { add() {}, upgrade: (...args) => effects.push(args.slice(1)) };
  const menu = scene.playerDieActionItems(6);
  assert.deepEqual(Array.from(menu, m => m.text), ['action.reverse', '1+2']);
  assert.equal(scene.findDoublesPartner(6), -1);
  menu[1].onClick();
  menu[1].onClick();
  assert.equal(scene.anim.kind, 'move');
  assert.deepEqual(unused(scene), [true,true,true,true,true,true,false,false,true,false]);
  assert.equal(scene.findDoublesPartner(2), 3);
  assert.deepEqual(reports, [[1, 'adjacentMove', 1]]);
  assert.deepEqual(effects, [['adjacent_move', 'adjacent', 0, 1, '1+2']]);
});

test('dispatch respects the cheapest single movement die for every pair, with and without transmission', () => {
  const { adjacentMovePartners } = core('CampaignUpgrade');
  for (const gear of [false, true]) for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) {
    const eligible = Math.abs(a-b) === 1 && Math.max(a,b) < 5 && (!gear || Math.min(a,b) > 1);
    const dice = [die(a,'movement'), die(b,'attack'), die(b,'movement',true), die(b,'movement')];
    assert.deepEqual(Array.from(adjacentMovePartners(dice, 0, gear)), eligible ? [3] : [], [a,b,gear].join('/'));
  }
  const { scene } = battle('attack', ['improved_transmission','adjacent_move']);
  scene.phaseDice = [1,2,3].map(n => die(n,'movement'));
  assert.deepEqual(names(scene), ['action.reverse','action.advance']);
  assert.deepEqual(Array.from(scene.adjacentPartners(1)), [2]);
});

test('dispatch lets the player pick either neighbor, deduplicates equal faces and resets next turn', () => {
  const { scene } = battle('attack', ['adjacent_move']);
  scene.phaseDice = [2,1,3,3,2].map(n => die(n,'movement'));
  assert.deepEqual(names(scene).filter(s => s.includes('+')), ['1+2','2+3']);
  const stale = scene.playerDieActionItems(4).find(m => m.text === '1+2');
  options(scene).get('2+3').onClick();
  assert.deepEqual(unused(scene), [false,true,false,true,true]);
  assert.equal(scene.adjacentMoveUsedTurn, 1);
  scene.anim = null;
  stale.onClick();
  assert.deepEqual(unused(scene), [false,true,false,true,true]);
  assert.equal(scene.adjacentPartners(4).length, 0);
  scene.turn++;
  scene.phaseDice = [2,3].map(n => die(n,'movement'));
  options(scene).get('2+3').onClick();
  assert.equal(scene.adjacentMoveUsedTurn, 2);
  assert.equal(scene.pendingAutoEndStep, 'attack');
});

test('dispatch checks blockers again at payment, preserves fog and never charges a failed move', () => {
  const { scene, tank, blocked, messages } = battle('attack', ['adjacent_move']);
  scene.phaseDice = [1,2].map(n => die(n,'movement'));
  const pay = options(scene).get('1+2').onClick;
  for (const [obj, key, value, reason] of [
    [tank.crew,'driver',false,'floater.roleUnavailable:crew.role.4'],
    [tank,'paralyzed',true,'floater.paralyzedBlocked'],
    [blocked,'terrain',true,'floater.blockedTerrain'],
    [blocked,'unit',true,'floater.occupied'],
  ]) {
    obj[key] = value;
    assert.equal(options(scene).get('1+2').unavailableReason, reason);
    pay();
    obj[key] = !value;
    assert.deepEqual(unused(scene), [true,true]);
  }
  blocked.unit = true;
  blocked.visible = false;
  assert.equal(options(scene).get('1+2').unavailableReason, null);
  pay();
  assert.equal(messages.at(-1), 'floater.moveUnavailable');
  blocked.unit = false;
  scene.phaseDice[1].used = true;
  pay();
  scene.phaseDice[1].used = false;
  scene.playerStep = 'misc';
  pay();
  scene.playerStep = 'attack';
  scene.campaignUpgradeIds = [];
  pay();
  assert.deepEqual(unused(scene), [true,true]);
  assert.deepEqual(names(scene), ['action.reverse']);
  assert.ok(!scene.adjacentMoveUsedTurn);
});

test('crew synergy refunds the original partner of the worksheet pair once, never a replacement die', () => {
  const { scene, tank } = battle('attack', ['paired_refund']);
  const effects = [], reports = [];
  scene.playtestMoment = () => ({turn:scene.turn});
  scene.playtest = { add() {}, upgrade: (_, id, metric, n, used) => effects.push([id,metric,n,used]) };
  scene.turnReport = { observe() {}, upgrade: (...args) => reports.push(args) };
  Object.assign(tank, { loaded:true, loadedShell:'ap', reloadProgress:reloadDifficulty(tank) });
  scene.phaseDice = require('../tools/upgradeSynergy.js').start().dice.map(d =>
    ({...die(d.pip, d.type === 'move' ? 'movement' : 'attack'), rollId:d.id}));
  const partner = scene.phaseDice[3];
  const menu = scene.playerDieActionItems(2);
  assert.ok(!menu.find(item => item.text === 'action.fireMG').nativePair);
  const action = menu.find(item => item.text === 'action.reloadHE');
  assert.ok(action.nativePair);
  assert.ok(!scene.pairedRefundUsedTurn);
  action.onClick();
  assert.equal(scene.phaseDice[3], partner);
  assert.deepEqual(partner, {...die(3,'attack'),rollId:'A4',returned:true});
  assert.equal(scene.phaseDice.filter(d=>!d.used).length,9);
  assert.equal(scene.pairedRefundUsedTurn,1);
  assert.deepEqual(Array.from(scene.playerDieActionItems(3), item=>item.text), ['action.fireMG']);
  scene.usePhaseDice([2,3]); // late duplicate settlement must leave the returned die intact
  assert.equal(partner.used,false);
  scene.usePhaseDice([3]);
  assert.equal(scene.phaseDice.filter(d=>!d.used).length,8);
  assert.deepEqual(effects, [['paired_refund','pairRefund',0,1],['paired_refund','refundSpent',1,0],
    ['paired_refund','refundSpent',0,1]]);
  assert.deepEqual(reports, [[1,'pairedRefund',3,'battleLog.phase.attack'],[1,'refundSpent',3,'battleLog.phase.attack']]);
});

test('crew synergy excludes returned dice from all pairs and spends the turn limit across phases', () => {
  const {scene, tank, blocked} = battle('attack',['paired_refund','adjacent_move']);
  scene.phaseDice = [2,2,2,3].map(p=>die(p,'movement'));
  blocked.terrain = true;
  scene.tryDoublesDriverAdvance(1);
  assert.deepEqual(unused(scene), [true,true,true,true]);
  assert.ok(!scene.pairedRefundUsedTurn);
  blocked.terrain = false;
  scene.tryDoublesDriverAdvance(1);
  assert.equal(scene.phaseDice[0].returned,true);
  assert.deepEqual(unused(scene), [true,false,true,true]);
  assert.equal(scene.findDoublesPartner(0),-1);
  assert.equal(scene.findDoublesPartner(2),-1);
  assert.equal(scene.adjacentPartners(0).length,0);
  assert.deepEqual(Array.from(scene.adjacentPartners(3)),[2]);
  scene.anim = null;
  scene.playerStep = 'misc';
  tank.hatchOpen = true;
  scene.phaseDice = [die(4),die(4)];
  scene.tryCloseHatchWithDoubles(0);
  assert.deepEqual(unused(scene),[false,false]);
  assert.equal(scene.pendingAutoEndStep,'misc');
  scene.pendingAutoEndStep = null;
  scene.turn++;
  scene.phaseDice = [die(4),die(4)];
  scene.tryConcealment(1);
  assert.deepEqual(unused(scene),[true,false]);
  assert.equal(scene.phaseDice[0].returned,true);
  assert.equal(scene.pendingAutoEndStep,null);
  scene.usePhaseDice([0]);
  assert.equal(scene.pendingAutoEndStep,'misc');
});

test('dispatch, single payments and cancelled targeting do not claim the native-pair refund', () => {
  const {scene,tank} = battle('attack',['paired_refund','adjacent_move']);
  scene.phaseDice = [die(1,'movement'),die(2,'movement'),die(5,'attack'),die(5,'attack')];
  options(scene).get('1+2').onClick();
  assert.deepEqual(unused(scene),[false,false,true,true]);
  assert.ok(!scene.pairedRefundUsedTurn);
  scene.anim = null;
  Object.assign(tank, { loaded:true, loadedShell:'ap', reloadProgress:reloadDifficulty(tank) });
  scene.selectPrecisionGunDie(2);
  assert.equal(scene.selectedGunDoublesIdx,3);
  scene.clearGunSelection();
  scene.usePhaseDice([2]);
  assert.deepEqual(unused(scene),[false,false,false,true]);
  assert.ok(!scene.pairedRefundUsedTurn);
  assert.ok(!scene.phaseDice.some(d => d.returned));
});

test('offline advance comparison agrees with the actual menu for each two-die hand, driver and transmission', () => {
  const { canAdvance } = require('../tools/diceRelief.js');
  for (const gear of [true,false]) for (const noDriver of [true,false]) {
    const {scene,tank} = battle('attack',gear ? ['improved_transmission'] : []);
    tank.crew.driver = !noDriver;
    for (let a=1;a<=6;a++) for (let b=1;b<=6;b++) {
      scene.phaseDice = [die(a,'movement'),die(b,'movement')];
      const enabled = [0,1].some(i=>scene.playerDieActionItems(i).some(item=>
        ['action.advance','action.doublesDriverAdvance'].includes(item.text) && !item.unavailableReason));
      assert.equal(canAdvance([a,b],{gear,noDriver}),enabled,JSON.stringify({a,b,gear,noDriver}));
    }
  }
});

test('all six faces use their own movement, attack or misc column', () => {
  const move = [['action.reverse'], ...Array.from({ length: 3 }, () => ['action.turnCCW', 'action.turnCW']),
    ['action.advance'], ['action.advance']];
  const attack = [reload, reload, ['action.fireMG'], ['action.fireMG'], ['action.rotateTurret'], ['action.rotateTurret']];
  const misc = [['action.fireSuppress'], ['action.repair'], ['action.smoke', 'action.repair'],
    ['action.fireMGCoDriver'], ['action.turnCCW', 'action.turnCW', 'action.advance'], [...reload, 'action.rotateTurret']];
  for (let pip = 1; pip <= 6; pip++) {
    const { scene } = battle();
    scene.phaseDice = [die(pip, 'movement'), die(pip, 'attack')];
    assert.deepEqual(names(scene), move[pip - 1], `movement ${pip}`);
    scene.phaseDice.reverse();
    assert.deepEqual(names(scene), attack[pip - 1], `attack ${pip}`);
    scene.playerStep = 'misc';
    scene.phaseDice = [die(pip)];
    assert.deepEqual(names(scene), misc[pip - 1], `misc ${pip}`);
  }
});

test('movement pairs respect roles, remove duplicated options and spend only a valid same-column pair', () => {
  const { scene, tank, blocked } = battle();
  scene.phaseDice = [die(3, 'movement'), die(3, 'attack'), die(3, 'movement', true), die(3, 'movement')];
  tank.crew.driver = false;
  tank.crew.coDriver = false;
  assert.deepEqual(names(scene), ['action.turnCCW', 'action.turnCW', 'action.doublesDriverAdvance']);
  assert.equal(options(scene).get('action.turnCW').unavailableReason, null, 'ordinary turn survives crew loss');
  assert.equal(options(scene).get('action.doublesDriverAdvance').unavailableReason, 'floater.roleUnavailable:crew.role.4');
  scene.tryDoublesDriverAdvance(0);
  assert.deepEqual(unused(scene), [true, true, false, true]);

  tank.crew.driver = true;
  for (const [field, reason] of [['terrain', 'floater.blockedTerrain'], ['unit', 'floater.occupied']]) {
    blocked[field] = true;
    assert.equal(options(scene).get('action.doublesDriverAdvance').unavailableReason, reason);
    scene.tryDoublesDriverAdvance(0);
    assert.deepEqual(unused(scene), [true, true, false, true]);
    blocked[field] = false;
  }
  tank.paralyzed = true;
  assert.equal(options(scene).get('action.turnCW').unavailableReason, 'floater.paralyzedBlocked');
  assert.equal(options(scene).get('action.doublesDriverAdvance').unavailableReason, 'floater.paralyzedBlocked');
  scene.tryDoublesDriverAdvance(0);
  assert.deepEqual(unused(scene), [true, true, false, true]);
  tank.paralyzed = false;
  options(scene).get('action.doublesDriverAdvance').onClick();
  assert.deepEqual(unused(scene), [false, true, false, false]);

  const upgraded = battle('attack', ['improved_transmission']);
  upgraded.scene.phaseDice = [die(1, 'movement'), die(1, 'movement')];
  assert.deepEqual(names(upgraded.scene), [
    'action.reverse', 'action.advance', 'action.doublesCoDriverTurnCCW', 'action.doublesCoDriverTurnCW',
  ]);
  upgraded.tank.crew.coDriver = false;
  assert.equal(options(upgraded.scene).get('action.advance').unavailableReason, null);
  assert.equal(options(upgraded.scene).get('action.doublesCoDriverTurnCW').unavailableReason,
    'floater.roleUnavailable:crew.role.5');
});

test('movement tells the player about visible friendly blockers without exposing unseen units', () => {
  const { scene, blocked, messages } = battle();
  scene.phaseDice = [die(3, 'movement'), die(3, 'movement')];
  blocked.unit = true;
  blocked.friendly = true;
  assert.equal(options(scene).get('action.doublesDriverAdvance').unavailableReason, 'floater.friendlyBlock');
  scene.tryDoublesDriverAdvance(0);
  assert.equal(messages.at(-1), 'floater.friendlyBlock');
  blocked.visible = false;
  assert.equal(options(scene).get('action.doublesDriverAdvance').unavailableReason, null);
  scene.tryDoublesDriverAdvance(0);
  assert.equal(messages.at(-1), 'floater.moveUnavailable');
  assert.deepEqual(unused(scene), [true, true]);
});

test('credit only the extra movement direction and the successful extra single-die choice', () => {
  const { scene } = battle('attack', ['improved_transmission', 'ready_rack']);
  const actual = [];
  scene.playtestMoment = () => ({ turn:1 });
  scene.playtest = { add() {}, upgrade: (_, id) => actual.push(id) };
  scene.phaseDice = [die(1,'movement'), die(1,'movement'), die(6,'attack')];
  scene.tryDriveSherman(0,-1);
  assert.deepEqual(actual,[]);
  scene.tryDriveSherman(1,1);
  scene.tryReload(2,'ap');
  assert.deepEqual(actual,['improved_transmission','ready_rack']);
  assert.deepEqual(unused(scene),[false,false,false]);
});

test('ready rack removes same-shell duplicates while precision retains its own restrictions', () => {
  const { scene, tank } = battle('attack', ['ready_rack', 'hvap']);
  scene.phaseDice = [die(5, 'attack'), die(5, 'movement'), die(5, 'attack')];
  tank.crew.loader = false;
  tank.crew.gunner = false;
  tank.hvapAmmoRemaining = 0;
  tank.smokeAmmoRemaining = 0;
  assert.deepEqual(names(scene), [
    'action.rotateTurret', 'action.reloadAP', 'action.reloadHVAP', 'action.reloadHE', 'action.reloadSmoke',
    'action.precisionFire',
  ]);
  let menu = options(scene);
  assert.equal(menu.get('action.rotateTurret').unavailableReason, null);
  assert.equal(menu.get('action.reloadAP').unavailableReason, null, 'single rack loading survives loader loss');
  assert.equal(menu.get('action.reloadHVAP').unavailableReason, 'floater.noHvapAmmo');
  assert.equal(menu.get('action.reloadSmoke').unavailableReason, 'floater.noSmokeAmmo');
  assert.equal(menu.get('action.precisionFire').unavailableReason, 'floater.roleUnavailable:crew.role.2');
  scene.tryReload(0, 'hvap');
  assert.deepEqual(unused(scene), [true, true, true]);

  tank.crew.gunner = true;
  assert.equal(options(scene).get('action.precisionFire').unavailableReason, 'hud.unloaded');
  Object.assign(tank, { loaded: true, loadedShell: 'smoke', reloadProgress: reloadDifficulty(tank) });
  assert.equal(options(scene).has('action.precisionFire'), false);
  tank.loadedShell = 'ap';
  tank.turretDamaged = true;
  menu = options(scene);
  assert.equal(menu.get('action.fireHardcore').unavailableReason, 'dmg.effect.turret');
  assert.equal(menu.get('action.precisionFire').unavailableReason, 'dmg.effect.turret');
  assert.equal(menu.get('action.reloadAP').unavailableReason, 'floater.alreadyLoaded');
  assert.equal(menu.get('action.reloadHE').unavailableReason, null);

  tank.turretDamaged = false;
  scene.phaseDice[2].used = true;
  assert.equal(options(scene).has('action.precisionFire'), false, 'a used or cross-column die cannot unlock precision');
  scene.phaseDice[2].used = false;
  options(scene).get('action.precisionFire').onClick();
  assert.equal(scene.selectedGunDoublesIdx, 2);
  assert.equal(scene.selectedGunHitThresholdModifier, -2);
  assert.deepEqual(unused(scene), [true, true, true], 'aiming alone does not spend the pair');
  options(scene).get('action.reloadHE').onClick();
  assert.deepEqual(unused(scene), [false, true, true]);
});

test('MG does not depend on the bow gunner for selection and the paired loader follows actual crew assignments', () => {
  const { scene, tank } = battle();
  scene.phaseDice = [die(4, 'attack'), die(4, 'attack')];
  tank.crew.coDriver = false;
  tank.crew.loader = false;
  tank.smokeAmmoRemaining = 0;
  assert.equal(options(scene).get('action.fireMG').unavailableReason, null);
  assert.equal(options(scene).has('action.doublesGunnerRotate'), false, 'unloaded turret rotation is already offered by MG');
  assert.equal(selectTankMachineGun(tank, 0, true).weapon, 'coaxial');
  assert.equal(options(scene).get('action.reloadAP').unavailableReason, 'floater.roleUnavailable:crew.role.3');
  scene.tryDoublesLoaderReload(0, 'ap');
  assert.deepEqual(unused(scene), [true, true]);
  tank.stats = { ...tank.stats, crewRoleAssignments: { loader: [3, 6] } };
  tank.crew.secondLoader = true;
  assert.equal(options(scene).get('action.reloadAP').unavailableReason, null);
  assert.equal(options(scene).get('action.reloadSmoke').unavailableReason, 'floater.noSmokeAmmo');
  scene.tryDoublesLoaderReload(0, 'smoke');
  assert.deepEqual(unused(scene), [true, true]);
  options(scene).get('action.reloadAP').onClick();
  assert.deepEqual(unused(scene), [false, false]);
  assert.equal(tank.reloadProgress, 1, 'two dice purchase one loading step');
});

test('a position missing from the vehicle roster is distinguished from crew loss', () => {
  const { scene, tank } = battle('misc');
  scene.phaseDice = [die(5)];
  tank.stats = { ...tank.stats, crewRoleAssignments: { driver: [] } };
  assert.equal(options(scene).get('action.advance').unavailableReason, 'floater.roleUnassigned:crew.role.4');
});

test('misc upgrades compete for one die and cannot bypass smoke, fire or repair state', () => {
  const { scene, tank, tile } = battle('misc', ['smoke_launcher', 'automatic_extinguisher']);
  const recorded = [];
  scene.playtestMoment = () => ({ turn: 1 });
  scene.playtest = { add() {}, upgrade: (_, id) => recorded.push(id) };
  scene.phaseDice = [die(2), die(2)];
  tile.terrain = 'beach';
  assert.equal(options(scene).get('action.smoke').unavailableReason, 'floater.beachNoSmoke');
  assert.equal(options(scene).get('action.repair').unavailableReason, 'floater.noRepair');
  assert.equal(options(scene).get('action.fireSuppress').unavailableReason, 'floater.noFire');
  scene.trySmoke(0);
  scene.tryRepair(0, 'radio');
  scene.tryFireSuppress(0);
  assert.deepEqual(recorded, []);
  assert.deepEqual(unused(scene), [true, true]);

  tank.radioDamaged = true;
  assert.equal(options(scene).get('action.repairRadio').unavailableReason, null, 'beach blocks smoke but allows repair');
  tile.terrain = 'field';
  tank.fireLevel = 2;
  assert.equal(options(scene).get('action.repairRadio').unavailableReason, null);
  options(scene).get('action.fireSuppress').onClick();
  assert.equal(tank.fireLevel, 1);
  assert.equal(tank.radioDamaged, true);
  assert.deepEqual(unused(scene), [false, true]);
  assert.deepEqual(names(scene), []);

  scene.phaseDice = [die(4)];
  options(scene).get('action.smoke').onClick();
  assert.deepEqual(recorded, ['automatic_extinguisher','smoke_launcher']);
  assert.deepEqual(unused(scene), [false]);
  scene.phaseDice = [die(3)];
  assert.equal(options(scene).get('action.smoke').unavailableReason, 'floater.alreadySmoked');
  options(scene).get('action.repairRadio').onClick();
  assert.equal(tank.radioDamaged, false);
});

test('misc pairs reject blocked concealment and a dead commander without spending dice', () => {
  const { scene, tank, tile } = battle('misc');
  scene.phaseDice = [die(6), die(6), die(5)];
  tank.hatchOpen = true;
  tank.crew.commander = false;
  tile.terrain = 'road';
  assert.equal(options(scene).get('action.concealPair').unavailableReason, 'floater.terrainNoConceal');
  assert.equal(options(scene).get('action.closeHatchPair').unavailableReason, 'floater.hatchCommanderDead');
  scene.tryConcealment(0);
  scene.tryCloseHatchWithDoubles(0);
  assert.deepEqual(unused(scene), [true, true, true]);
  assert.equal(tank.hatchOpen, true);

  tile.terrain = 'field';
  tank.paralyzed = true;
  assert.equal(options(scene).get('action.concealPair').unavailableReason, 'floater.paralyzedNoConceal');
  tank.paralyzed = false;
  tank.crew.commander = true;
  options(scene).get('action.closeHatchPair').onClick();
  assert.deepEqual(unused(scene), [false, false, true]);
  assert.equal(tank.hatchOpen, false);
  assert.equal(tank.hidden, false);
});

test('misc requires the assigned driver and gunner, and only offers ambush with a suitable loaded shell', () => {
  const { scene, tank } = battle('misc');
  scene.phaseDice = [die(5)];
  tank.crew.driver = false;
  assert(names(scene).every(name => options(scene).get(name).unavailableReason === 'floater.roleUnavailable:crew.role.4'));
  scene.phaseDice = [die(6)];
  Object.assign(tank, { loaded: true, loadedShell: 'ap', reloadProgress: reloadDifficulty(tank) });
  tank.crew.gunner = false;
  tank.crew.loader = false;
  assert.equal(options(scene).get('action.fireHardcore').unavailableReason, 'floater.roleUnavailable:crew.role.2');
  assert.equal(options(scene).get('action.reloadHE').unavailableReason, 'floater.roleUnavailable:crew.role.3');
  scene.tryReload(0, 'he');
  assert.equal(tank.loadedShell, 'ap');
  assert.equal(options(scene).has('action.ambush'), false);
  tank.crew.gunner = true;
  assert.equal(options(scene).get('action.ambush').unavailableReason, null);
  for (const shell of ['hvap', 'smoke']) {
    tank.loadedShell = shell;
    assert.equal(options(scene).has('action.ambush'), false);
  }
  tank.loadedShell = 'he';
  tank.ambushReadyThisTurn = true;
  assert.equal(options(scene).has('action.ambush'), false);
  assert.deepEqual(unused(scene), [true]);
});
