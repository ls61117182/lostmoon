const assert = require('node:assert/strict');
const { test } = require('node:test');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { checkOutcome, isObjectiveMet, isPlayerTankEvacDrive } = core('Objective');
const { newAreaGoal, areaInvitation, decideAreaInvitation, areaStars, areaTileHints,
  activeAreaFlags, visibleAreaUnits, areaGoalText, areaExit, canSettleArea } = core('AreaObjectives');
const { buildObjectiveHudLines } = core('MissionObjectiveHud');
const { loadMission } = core('MissionLoader');
const { offsetToAxial, neighbor } = core('HexGrid');
const { captureSave, applySave } = core('SaveLoad');
const base = require('../assets/resources/missions/mission_01.json');
const goal = (kind, props = {}) => ({ ...newAreaGoal({ col: 2, row: 4 }), kind, ...props });
const protect = (deadline = 2) => goal('protect', { unitIndex: 0, deadline });
const target = () => goal('destroy_unit', { unitIndex: 0 });
const reach = () => goal('reach');
function mission(main, second, mode = 'all', optional = [], extra = {}) {
  const data = structuredClone(base);
  data.enemyStartByDice = false;
  data.enemies = [5, 6].map(col => ({ ...data.enemies[0], at: { col, row: 1 } }));
  data.allies = [{ ...data.sherman, at: { col: 3, row: 5 } }];
  data.objective = { type: 'area', area: { main, second, mode, optional, settlement: 'choice', ...extra } };
  return loadMission(data);
}
function arrive(u) { u.pos = offsetToAxial({ col: 2, row: 4 }); }

test('AND binds the original enemy even if the runtime order changes and a similar unit is gone', () => {
  const m = mission(reach(), target());
  arrive(m.sherman);
  m.enemies.reverse();
  m.enemies[0].destroyed = true;
  assert.equal(checkOutcome(m, 1), 'ongoing');
  assert.equal(isObjectiveMet(m.data.objective, m), false);
  assert.equal(canSettleArea(m), false);
  m.enemies[1].destroyed = true;
  assert.equal(checkOutcome(m, 1), 'victory');
  assert.equal(isObjectiveMet(m.data.objective, m), true);
});

test('OR keeps alternatives until one succeeds, then skips the other even during bonus play', () => {
  const m = mission(protect(), reach(), 'any');
  m.allies[0].destroyed = true;
  assert.equal(checkOutcome(m, 1), 'ongoing');
  arrive(m.sherman);
  assert.equal(checkOutcome(m, 1), 'victory');
  const n = mission(target(), reach(), 'any', [{ ...protect(), stars: 2 }]);
  arrive(n.sherman);
  assert.equal(checkOutcome(n, 1), 'ongoing');
  assert.equal(n.areaProgress.goals[0].skipped, true);
  assert.equal(canSettleArea(n), true);
  assert.equal(checkOutcome(n, 2, true), 'victory');
  assert.equal(n.areaProgress.awarded, 2);
  const expired = mission(protect(1), goal('reach', { deadline: 1 }), 'any');
  expired.allies[0].destroyed = true;
  assert.equal(checkOutcome(expired, 1, true), 'defeat');
});

test('THEN keeps the second step inactive and does not double count the unlocking round end', () => {
  const m = mission(goal('survive', { deadline: 1 }), goal('hold', { rounds: 2 }), 'then');
  arrive(m.sherman);
  assert.equal(activeAreaFlags(m).length, 0);
  assert.equal(buildObjectiveHudLines(m)[1].state, 'locked');
  assert.equal(checkOutcome(m, 1, true), 'ongoing');
  assert.equal(activeAreaFlags(m)[0].slot, 1);
  assert.equal(checkOutcome(m, 1, true), 'ongoing');
  assert.equal(checkOutcome(m, 2, true), 'ongoing');
  assert.equal(m.areaProgress.goals[1].streak, 1);
  assert.equal(checkOutcome(m, 3, true), 'victory');
});

test('protection and loss limit can fail independently of the global defeat rule', () => {
  const optional = [{ ...protect(), stars: 3 }, { ...goal('loss_limit', { count: 0 }), stars: 1 }];
  const m = mission(reach(), undefined, 'all', optional);
  m.allies[0].destroyed = true;
  arrive(m.sherman);
  assert.equal(checkOutcome(m, 1), 'victory');
  assert.equal(m.areaProgress.awarded, 0);
  assert.deepEqual(m.areaProgress.goals.slice(1).map(s => s.expired), [true, true]);
  const hard = mission(reach(), undefined, 'all', [], { protectAlly: 0 });
  hard.allies[0].destroyed = true;
  arrive(hard.sherman);
  assert.equal(checkOutcome(hard, 1), 'defeat');
});

test('escort checks the selected ally, not the player', () => {
  const m = mission(goal('escort', { unitIndex: 0 }));
  arrive(m.sherman);
  assert.equal(checkOutcome(m, 1), 'ongoing');
  arrive(m.allies[0]);
  assert.equal(checkOutcome(m, 1), 'victory');
});

test('bonus slots, accepted invitation, save, HUD, time bonus and rating remain consistent with two primaries', () => {
  const make = () => mission(reach(), target(), 'all', [
    { ...goal('finish_by', { deadline: 2 }), stars: 1 },
    { ...protect(2), stars: 2, offerTurn: 2 },
  ]);
  const m = make();
  arrive(m.sherman);
  checkOutcome(m, 1);
  assert.equal(areaInvitation(m).slot, 3);
  assert.equal(visibleAreaUnits(m, () => true).length, 1);
  checkOutcome(m, 2);
  assert.ok(decideAreaInvitation(m, 2, 'accepted'));
  const save = JSON.parse(JSON.stringify(captureSave({mission:m,missionId:m.data.id,turn:2,gameMode:'hardcore',
    phase:'player',movesLeft:1,attacksLeft:1,playerStep:'choose',phaseDice:[]})));
  const fresh = make();
  assert.equal(applySave(fresh, fresh.data.id, save).ok, true);
  assert.equal(buildObjectiveHudLines(fresh)[3].template.stars, 2);
  fresh.enemies[0].destroyed = true;
  assert.equal(checkOutcome(fresh, 2), 'ongoing');
  assert.equal(areaStars(fresh.data.objective.area, fresh.areaProgress), 1);
  assert.equal(checkOutcome(fresh, 2, true), 'victory');
  assert.equal(fresh.areaProgress.awarded, 3);
  assert.equal(checkOutcome(fresh, 3, true), 'victory');
  assert.equal(fresh.areaProgress.awarded, 3);
});

test('unit hints and position follow visibility, without showing an obsolete location', () => {
  const m = mission(target(), protect());
  const u = m.enemies[0], old = u.pos;
  assert.equal(visibleAreaUnits(m, () => false).length, 0);
  assert.equal(areaTileHints(m, old, false, () => false).length, 0);
  assert.match(areaTileHints(m, old, false, () => true)[0].title, /敌军 A/);
  arrive(u);
  assert.equal(areaTileHints(m, old, false, () => true).length, 0);
  assert.equal(visibleAreaUnits(m, () => true)[0].center, u.pos);
  assert.match(areaGoalText(protect(), false, undefined, 'editor'), /#1/);
  assert.match(areaGoalText(protect(), true, undefined, 1), /ally B/);
});

test('existing destroy-kind quota and eliminate-all predicates are shared', () => {
  const m = mission(goal('destroy_kind', { unitKind: 'panzer4_f', count: 1 }), goal('destroy_all_enemies'));
  m.enemies[0].destroyed = true;
  assert.equal(checkOutcome(m, 1), 'ongoing');
  assert.equal(m.areaProgress.goals[0].current, 1);
  m.enemies[1].destroyed = true;
  assert.equal(checkOutcome(m, 1), 'victory');
});

test('exit movement unlocks after the first step and closes bonus play immediately', () => {
  const out = goal('evac', { at: { col: 7, row: 2 }, exitDir: 0 });
  const m = mission(target(), out, 'then', [{ ...protect(), stars: 2 }]);
  const pos = offsetToAxial(out.at);
  m.sherman.pos = pos;
  const canExit = () => isPlayerTankEvacDrive(m, pos, 0, 1, neighbor(pos, 0));
  assert.equal(canExit(), false);
  m.enemies[0].destroyed = true;
  assert.equal(checkOutcome(m, 1), 'ongoing');
  assert.equal(canExit(), true);
  m.playerTankEvacuated = true;
  assert.equal(checkOutcome(m, 1), 'victory');
  const n = mission(target(), undefined, 'all', [{ ...out, stars: 2 }]);
  assert.equal(areaExit(n), undefined);
  n.enemies[0].destroyed = true;
  assert.equal(checkOutcome(n, 1), 'ongoing');
  assert.equal(areaExit(n).evacExitDir, 0);
  n.playerTankEvacuated = true;
  assert.equal(checkOutcome(n, 1), 'victory');
  assert.equal(n.areaProgress.awarded, 2);
});

test('invalid references, combinations and impossible exits fail validation', () => {
  for (const g of [goal('destroy_unit', { unitIndex: 2 }), goal('protect', { unitIndex: -1 }),
    goal('destroy_train', { trainId: 'missing' }), goal('finish_by'), goal('evac', {exitDir:0}),
    goal('destroy_kind', {unitKind:'invalid'}), goal('unknown')]) assert.throws(() => mission(g), /目标/);
  assert.throws(() => mission(reach(), reach(), 'bad'), /组合方式/);
});


test('train and carriage goals evaluate by their configured ids and train escape only closes the relevant bonus', () => {
  const data = {
    id: 'combo-train', name: 'combo', description: '', cols: 16, rows: 9, theater: 'europe',
    tiles: Array.from({length:9}, (_, r) => Array.from({length:16}, () => r === 3 ? {t:'m', rl:'100100'} : {t:'f'})),
    sherman: {kind:'sherman', at:{col:0,row:8}, facing:0}, enemies:[],
    trainRoutes: [{id:'path', cells:Array.from({length:16},(_, col)=>({col,row:3})), entryDir:3,exitDir:0}],
    trains: [{id:'train', sideId:'enemy',routeId:'path',headIndex:5,
      carriages:[{id:'engine',kind:'train_locomotive'}, {id:'car',kind:'train_tender'}]}],
    objective: { type:'area', area:{main:goal('destroy_train',{trainId:'train'}),settlement:'choice',
      optional:[{...goal('destroy_train_carriage',{trainId:'train',carriageId:'car'}),stars:2}] } },
  };
  const m = loadMission(structuredClone(data));
  const [engine, car] = m.trains[0].carriages;
  assert.equal(checkOutcome(m,1),'ongoing');
  car.destroyed = true;
  assert.equal(checkOutcome(m,1),'ongoing');
  assert.equal(m.areaProgress.goals[1].completed,1);
  engine.destroyed = true;
  assert.equal(checkOutcome(m,1),'victory');
  assert.equal(m.areaProgress.awarded,2);
  data.objective.area.main=goal('survive',{deadline:1});
  const other=loadMission(data);
  other.trains[0].carriages[1].trainCar.presence='exited';
  assert.equal(checkOutcome(other,1,true),'victory');
  assert.equal(other.areaProgress.awarded,0);
});

test('review separates the second main from bonus slots and does not award stars for a loss', () => {
  const { analyze } = require('../tools/playtestAnalysis');
  const m=mission(reach(),target(),'any',[{...protect(),stars:2,offerTurn:2}]);
  const rec={schema:1,id:'r',runId:'run',attempt:1,initial:{mission:m.data,reason:'new'},end:{reason:'defeat'},
    events:[{turn:2,kind:'area_invitation',details:{slot:2,action:'accepted'}},
      {turn:2,kind:'objective_result',details:{slot:1,skipped:true}},
      {turn:2,kind:'objective_result',details:{slot:2,completed:2,offer:'accepted'}}]};
  const review=analyze({records:[rec],feedback:[]});
  assert.equal(review.invitations[0].decision,'accepted');
  assert.deepEqual(review.objectives.map(o=>[o.main,o.kind,o.earned]), [[true,'destroy_unit',0],[false,'protect',0]]);
});

test('open-ended main and bonus remain available past turn 99 and survive save/load', () => {
  const make = () => mission(reach(), undefined, 'all', [{ ...target(), stars: 2 }]);
  const m = make();
  assert.equal(m.data.objective.area.main.deadline, undefined);
  assert.equal(checkOutcome(m, 101, true), 'ongoing');
  arrive(m.sherman);
  assert.equal(checkOutcome(m, 102), 'ongoing');
  assert.ok(canSettleArea(m));
  const saved = JSON.parse(JSON.stringify(captureSave({ mission:m, missionId:m.data.id, turn:102,
    gameMode:'hardcore', phase:'player', movesLeft:1, attacksLeft:1, playerStep:'choose', phaseDice:[] })));
  const fresh = make();
  assert.ok(applySave(fresh, fresh.data.id, saved).ok);
  fresh.enemies[0].destroyed = true;
  assert.equal(checkOutcome(fresh, 103), 'victory');
  assert.equal(fresh.areaProgress.awarded, 2);
});

test('mixed limits retain fixed expirations, no-limit invitations can arrive late', () => {
  const m = mission(goal('reach', {deadline:3}), target(), 'any',
    [{ ...goal('hold'), stars:2, offerTurn:99 }, { ...goal('reach',{deadline:2}), stars:1 }]);
  assert.equal(checkOutcome(m, 4), 'ongoing');
  assert.deepEqual(m.areaProgress.goals.map(g => !!g.expired), [true,false,false,true]);
  checkOutcome(m, 99);
  assert.ok(decideAreaInvitation(m, 99, 'accepted'));
  arrive(m.sherman);
  checkOutcome(m, 102, true);
  checkOutcome(m, 103, true);
  assert.equal(m.areaProgress.goals[2].completed, 103);
  m.enemies[0].destroyed = true;
  assert.equal(checkOutcome(m, 104), 'victory');
  assert.equal(m.areaProgress.awarded, 2);
});

test('duration without a deadline counts active round ends only', () => {
  for (const condition of [goal('survive'), goal('protect',{unitIndex:0}), goal('loss_limit',{count:0})]) {
    const m = mission(reach(), condition, 'then');
    arrive(m.sherman);
    assert.equal(checkOutcome(m, 100, true), 'ongoing');
    assert.equal(checkOutcome(m, 101, true), 'ongoing');
    assert.equal(checkOutcome(m, 101, true), 'ongoing');
    assert.equal(checkOutcome(m, 102, true), 'victory');
    assert.doesNotMatch(areaGoalText(condition, false), /undefined|截至/);
  }
});

test('open protection bonuses run until actual settlement without forcing extra turns', () => {
  const bonus = { ...goal('protect',{unitIndex:0}), stars:2 };
  const m = mission(reach(), undefined, 'all', [bonus]);
  arrive(m.sherman);
  assert.equal(checkOutcome(m, 1), 'victory');
  assert.equal(m.areaProgress.awarded, 2);
  const n = mission(reach(), undefined, 'all', [bonus, { ...target(), stars:1 }]);
  arrive(n.sherman);
  assert.equal(checkOutcome(n, 1), 'ongoing');
  assert.equal(areaStars(n.data.objective.area, n.areaProgress), 2);
  assert.equal(areaStars(n.data.objective.area, n.areaProgress, true), 1);
  n.allies[0].destroyed = true;
  assert.equal(checkOutcome(n, 2, false, true), 'victory');
  assert.equal(n.areaProgress.awarded, 0);
});

test('exit marker is one step outside, only the playable hex has the hint, stopping there never wins', () => {
  const exit = goal('evac', {at:{col:7,row:2}, exitDir:0});
  const m = mission(exit);
  const { center, marker } = activeAreaFlags(m)[0];
  assert.deepEqual(marker, neighbor(center, 0));
  assert.ok(!m.map.has(marker));
  assert.match(areaTileHints(m, center, false)[0].rule, /驶出地图/);
  assert.equal(areaTileHints(m, marker, false).length, 0);
  assert.match(areaGoalText(exit, false), /朝 A 旗 驶出地图/);
  m.sherman.pos = center;
  assert.equal(checkOutcome(m, 120, true), 'ongoing');
  assert.equal(isPlayerTankEvacDrive(m, center, 0, 1, marker), true);
  m.playerTankEvacuated = true;
  assert.equal(checkOutcome(m, 121), 'victory');
  for (const parity of [0,1]) for (let dir=0;dir<6;dir++) {
    m.data.rowParityOffset = parity;
    exit.exitDir = dir;
    const flag = activeAreaFlags({...m, areaProgress:undefined})[0];
    assert.deepEqual(flag.marker, neighbor(offsetToAxial(exit.at, parity), dir));
  }
});
