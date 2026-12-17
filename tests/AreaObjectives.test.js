const assert = require('node:assert/strict');
const { test } = require('node:test');
const scene = require('./helpers/BattleSceneMethods.cjs');
const core = name => scene.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { checkOutcome, isObjectiveMet } = core('Objective');
const { loadMission } = core('MissionLoader');
const { newAreaGoal, areaStars, canSettleArea } = core('AreaObjectives');
const { captureSave, applySave } = core('SaveLoad');
const { buildObjectiveHudLines } = core('MissionObjectiveHud');
const { offsetToAxial } = core('HexGrid');
const map = require('../assets/resources/missions/mission_01.json');

const goal = (kind = 'reach', col = 2, row = 4, deadline = 3) => ({
  ...newAreaGoal({col,row}), kind, deadline,
});
const bonus = (stars, ...args) => ({ ...goal(...args), stars });
function fixture(main = goal(), optional = [], options = {}) {
  const data = structuredClone(map);
  data.objective = { type: 'area', area: { main, optional, settlement: 'choice', ...options } };
  data.allies = [{ ...data.sherman, at: {col:3,row:5} }];
  data.enemyStartByDice = false;
  data.enemies = [{ ...data.enemies[0], at: {col:5,row:1} }];
  return loadMission(data);
}
const enter = (u, col=2, row=4) => { u.pos = offsetToAxial({col,row}); };
const save = (mission, turn) => JSON.parse(JSON.stringify(captureSave({mission,missionId:mission.data.id,
  gameMode:'hardcore',turn,phase:'player',movesLeft:1,attacksLeft:1,miscDone:false,playerStep:'attack',phaseDice:[]})));

test('reach, uncontested capture and consecutive hold have distinct timing on the same map', () => {
  for (const kind of ['reach','capture','hold']) {
    const m = fixture(goal(kind));
    enter(m.playerTank);
    assert.equal(checkOutcome(m,1), kind === 'reach' ? 'victory' : 'ongoing');
    assert.equal(checkOutcome(m,1,true), kind === 'hold' ? 'ongoing' : 'victory');
    assert.equal(checkOutcome(m,1,true), kind === 'hold' ? 'ongoing' : 'victory');
    assert.equal(m.areaProgress.goals[0].streak,1);
    assert.equal(checkOutcome(m,2,true),'victory');
    assert.equal(m.areaProgress.awarded,0);
  }
});

test('contested control resets hold, deadline includes its final round, earlier exit is impossible', () => {
  const m = fixture({...goal('hold',2,4,4),radius:1});
  assert.equal(checkOutcome(m,1,false,true),'ongoing');
  assert.equal(checkOutcome(m,1,true),'ongoing');
  assert.equal(m.areaProgress.goals[0].streak,1);
  enter(m.enemies[0]);
  assert.equal(checkOutcome(m,2,true),'ongoing');
  assert.equal(m.areaProgress.goals[0].streak,0);
  enter(m.enemies[0],5,1);
  assert.equal(checkOutcome(m,3,true),'ongoing');
  assert.equal(checkOutcome(m,4,true),'victory');
  const late = fixture();
  assert.equal(checkOutcome(late,3),'ongoing');
  assert.equal(checkOutcome(late,3,true),'defeat');
  enter(late.playerTank);
  assert.equal(checkOutcome(late,4),'defeat');
});

test('only eligible allied units contribute when enabled, never a carried rider', () => {
  const m = fixture(goal('reach',3,5));
  assert.equal(checkOutcome(m,1),'ongoing');
  m.data.objective.area.main.allowAllies = true;
  m.allies[0].mountedOnUnitId = 'ride';
  assert.equal(checkOutcome(m,1),'ongoing');
  delete m.allies[0].mountedOnUnitId;
  assert.equal(checkOutcome(m,1),'victory');
});

test('player, protected ally and casualty losses override simultaneous goals and voluntary settlement', () => {
  for (const lose of [m=>m.playerTank.destroyed=true, m=>m.allies[0].destroyed=true,
    m=>{ m.data.usCasualtyLimit=1; m.usCasualties=2; }, m=>m.truckEscapeDefeat=true]) {
    const m=fixture(goal(),[bonus(1,'reach',5,3)],{protectAlly:0});
    enter(m.playerTank);
    lose(m);
    assert.equal(checkOutcome(m,1,false,true),'defeat');
    assert.equal(m.areaProgress?.awarded,undefined);
  }
  const m=fixture(goal(),[bonus(1,'reach',5,3)],{protectAlly:0});
  enter(m.playerTank);
  assert.equal(checkOutcome(m,1),'ongoing');
  m.allies[0].destroyed = true;
  assert.equal(checkOutcome(m,1,false,true),'defeat');
  assert.equal(m.areaProgress.awarded,undefined);
});

test('immediate victory counts same-action bonuses and never depends on incomplete optional goals', () => {
  const m=fixture(goal(),[bonus(2),bonus(3,'reach',4,2)],{settlement:'immediate'});
  enter(m.playerTank);
  assert.equal(checkOutcome(m,1),'victory');
  assert.equal(m.areaProgress.awarded,2);
  assert.equal(canSettleArea(m),false);
  enter(m.playerTank,4,2);
  assert.equal(checkOutcome(m,1),'victory');
  assert.equal(m.areaProgress.awarded,2);
});

test('continue locks the main goal, withdraw pays once, reload and retry restore independent snapshots', () => {
  const setup = () => fixture(goal(),[bonus(1,'reach',1,5),bonus(2,'hold',2,4)]);
  const m = setup();
  const start = save(m,1);
  enter(m.playerTank,1,5);
  assert.equal(checkOutcome(m,1),'ongoing');
  enter(m.playerTank);
  assert.equal(checkOutcome(m,1,true),'ongoing');
  assert.equal(isObjectiveMet(m.data.objective,m),true);
  assert.equal(canSettleArea(m),true);
  assert.equal(areaStars(m.data.objective.area,m.areaProgress,true),2);
  m.areaProgress.continued=true;
  const saved=save(m,2);
  const rows=buildObjectiveHudLines(m);
  assert.equal(checkOutcome(m,2,true),'victory');
  assert.equal(m.areaProgress.awarded,3);
  assert.equal(rows[2].template.status.streak,1);
  const fresh=setup();
  assert.equal(applySave(fresh,fresh.data.id,saved).ok,true);
  assert.equal(fresh.areaProgress.continued,true);
  assert.equal(checkOutcome(fresh,1,true),'ongoing');
  enter(fresh.playerTank,1,5);
  assert.equal(checkOutcome(fresh,2,false,true),'victory');
  assert.equal(fresh.areaProgress.awarded,1);
  assert.equal(saved.areaProgress.awarded,undefined);
  const final=save(fresh,2);
  assert.equal(applySave(m,m.data.id,final).ok,true);
  assert.equal(checkOutcome(m,2,false,true),'victory');
  assert.equal(m.areaProgress.awarded,1);
  assert.equal(applySave(m,m.data.id,start).ok,true);
  assert.equal(m.areaProgress,undefined);
  assert.equal(checkOutcome(m,1),'ongoing');
  m.data.objective.area.optional[0].stars=3;
  assert.equal(applySave(m,m.data.id,saved).ok,false);
});

test('expired bonuses never block victory or pay late, optional expiry can end an extension', () => {
  const m=fixture(goal(),[bonus(3,'reach',4,2,1),bonus(1,'reach',3,4,2)]);
  assert.equal(checkOutcome(m,1,true),'ongoing');
  enter(m.playerTank,4,2);
  assert.equal(checkOutcome(m,2),'ongoing');
  assert.equal(buildObjectiveHudLines(m)[1].state,'locked');
  enter(m.playerTank);
  assert.equal(checkOutcome(m,2),'ongoing');
  assert.equal(checkOutcome(m,2,true),'victory');
  assert.equal(m.areaProgress.awarded,0);
});

test('reject invalid coordinates, dates, rewards, missing protected ally and multi-region combinations', () => {
  for (const change of [
    d=>d.multiRegion={}, d=>d.objective.area.main.at={col:0,row:0},
    d=>d.objective.area.main.deadline=0, d=>d.objective.area.main.rounds=4,
    d=>d.objective.area.optional[0].stars=4, d=>d.objective.area.protectAlly=1,
    d=>d.objective.area.optional.push(bonus(1),bonus(1)), d=>d.tiles[4][2].disp=1,
  ]) {
    const data = fixture(goal('hold'),[bonus(1)]).data;
    change(data);
    assert.throws(()=>loadMission(data),/目标|友军/);
  }
});

test('the battle ends on the last allowed round, before a new turn or player dice can start', () => {
  const Scene = scene(['endEnemyPhase'], { GameSession:{isPvp:false}, checkOutcome });
  for (const arrive of [true,false]) {
    const mission = fixture(goal('capture',2,4,3));
    if (arrive) enter(mission.playerTank);
    const battle = Object.assign(new Scene(), {
      mission, turn:3, phase:'enemy', outcome:'ongoing', pauseAIFlowForCombatLogReplay:()=>false,
      updateOutcomeOverlay(){this.displayed=this.outcome;}, updateHUD(){}, redraw(){},
    });
    battle.endEnemyPhase();
    assert.equal(battle.turn,3);
    assert.equal(battle.displayed,arrive?'victory':'defeat');
  }
});

test('optional objectives can complete during the extra round without extending a missed main deadline', () => {
  const m = fixture(goal('capture',2,4,1), [bonus(2,'hold',2,4,2)]);
  enter(m.playerTank);
  assert.equal(checkOutcome(m,1,true),'ongoing');
  assert.equal(checkOutcome(m,2),'ongoing');
  assert.equal(checkOutcome(m,2,true),'victory');
  assert.equal(m.areaProgress.awarded,2);
  const late = fixture(goal('capture',2,4,1), [bonus(2,'hold',2,4,2)]);
  assert.equal(checkOutcome(late,1,true),'defeat');
});

test('a legacy mission neither carries an area plan nor accepts progress from an area version', () => {
  const old=loadMission(structuredClone(map));
  const current=fixture();
  const original=save(old,1);
  assert.equal('areaPlan' in original,false);
  assert.equal(applySave(old,old.data.id,original).ok,true);
  assert.equal(applySave(current,current.data.id,original).ok,false);
  assert.equal(applySave(old,old.data.id,save(current,1)).ok,false);
});
