const assert = require('node:assert/strict');
const { test } = require('node:test');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { checkOutcome } = core('Objective');
const { areaGoalText, areaInvitation, decideAreaInvitation, newAreaGoal, areaStars, lastOfferTurn } = core('AreaObjectives');
const { loadMission } = core('MissionLoader');
const { captureSave, applySave } = core('SaveLoad');
const { offsetToAxial } = core('HexGrid');
const { buildObjectiveHudLines } = core('MissionObjectiveHud');
const { analyze } = require('../tools/playtestAnalysis');
const base = require('../assets/resources/missions/mission_01.json');
const goal = (col,row) => ({...newAreaGoal({col,row}), deadline:6});
function data(changes={}) {
  const m = structuredClone(base);
  m.objective = { type:'area', area:{main:goal(2,4),settlement:'choice',
    optional:[{...goal(1,5),stars:1},{...goal(3,4),stars:2,offerTurn:2,...changes}]} };
  return m;
}
const setup = changes => loadMission(data(changes));
const status = m => areaInvitation(m).status;
const decide = (m,choice) => decideAreaInvitation(m,2,choice);
const move = (m,col,row) => { m.playerTank.pos=offsetToAxial({col,row}); };
const save = m => JSON.parse(JSON.stringify(captureSave({mission:m,missionId:m.data.id,turn:2,gameMode:'hardcore',
  phase:'player',movesLeft:1,attacksLeft:1,playerStep:'choose',phaseDice:[]})));

test('only one optional invitation is allowed and even a last-turn hold must be achievable',()=>{
  for(const change of [
    p=>p.main.offerTurn=2, p=>p.optional[0].offerTurn=3, p=>p.optional[1].offerTurn=1,
    p=>p.optional[1].offerTurn=2.2, p=>p.optional[1].offerTurn=7, p=>p.main.deadline=1,
    p=>Object.assign(p.optional[1],{kind:'hold',rounds:2,deadline:2}),
  ]) {
    const m=data(); change(m.objective.area);
    assert.throws(()=>loadMission(m),/邀请/);
  }
  const p=data({kind:'hold',deadline:3}).objective.area;
  assert.equal(lastOfferTurn(p,p.optional[1]),2);
});

test('announce without coordinates, pre-trigger visits pay nothing and early victory never waits',()=>{
  const m=setup();
  checkOutcome(m,1); // Collect the ordinary starting bonus, isolating the future invitation.
  move(m,3,4);
  checkOutcome(m,1);
  const {goal:g,status:s}=areaInvitation(m);
  assert.match(areaGoalText(g,false,s),/第2回合邀请/);
  assert.doesNotMatch(areaGoalText(g,true,s),/3,4/);
  assert.equal(status(m).completed,undefined);
  assert.equal(decideAreaInvitation(m,1,'accepted'),false);
  assert.equal(areaStars(m.data.objective.area,m.areaProgress,true),0);
  move(m,2,4);
  assert.equal(checkOutcome(m,1),'victory');
  assert.equal(m.areaProgress.awarded,1);
  assert.equal(decide(m,'accepted'),false);
});

test('postpone, reopen and refuse once without affecting other earned stars',()=>{
  const m=setup();
  checkOutcome(m,1); checkOutcome(m,2);
  assert.equal(status(m).offer,'pending');
  const pending = buildObjectiveHudLines(m);
  assert.equal(decide(m,'deferred'),true);
  assert.deepEqual(buildObjectiveHudLines(m),pending);
  assert.equal(checkOutcome(m,2),'ongoing');
  assert.equal(status(m).offer,'deferred');
  assert.equal(decide(m,'declined'),true);
  assert.equal(decide(m,'accepted'),false);
  assert.equal(buildObjectiveHudLines(m)[2].state,'locked');
  move(m,3,4); checkOutcome(m,2,true);
  move(m,2,4);
  assert.equal(checkOutcome(m,3),'victory');
  assert.equal(status(m).offer,'declined');
  assert.equal(m.areaProgress.awarded,1);
});

test('leaving a request unanswered closes it at the round boundary, with no penalty or extension',()=>{
  const m=setup();
  checkOutcome(m,2); decide(m,'deferred');
  assert.equal(checkOutcome(m,2,true),'ongoing');
  assert.equal(status(m).offer,'missed');
  assert.equal(decide(m,'accepted'),false);
  move(m,2,4); assert.equal(checkOutcome(m,3),'victory');
  assert.equal(m.areaProgress.awarded,1);
});

test('only a current visit counts on acceptance, with no retroactive completion',()=>{
  for(const present of [true,false]){
    const m=setup();
    move(m,3,4);checkOutcome(m,1);
    if(!present)move(m,1,5);
    checkOutcome(m,2);
    assert.equal(decide(m,'accepted'),true);
    checkOutcome(m,2);
    assert.equal(status(m).completed,present?2:undefined);
    assert.equal(decide(m,'declined'),false);
  }
});

test('count hold only after acceptance, tick once on last permitted round and pay once',()=>{
  const m=setup({kind:'hold',at:{col:1,row:5},deadline:3});
  checkOutcome(m,1,true); checkOutcome(m,2);
  assert.equal(status(m).streak,0);
  decide(m,'accepted');
  checkOutcome(m,2,true); checkOutcome(m,2,true);
  assert.equal(status(m).streak,1);
  checkOutcome(m,3,true);
  assert.equal(status(m).completed,3);
  move(m,2,4);
  for(let i=0;i<3;i++)assert.equal(checkOutcome(m,4),'victory');
  assert.equal(m.areaProgress.awarded,3);
});

test('after acceptance the player can withdraw, wait for expiry, or lose before settlement',()=>{
  for(const route of ['withdraw','expire','lose','tie','immediate']){
    const m=setup({deadline:2});
    if(route==='immediate')m.data.objective.area.settlement='immediate';
    checkOutcome(m,2); decide(m,'accepted');
    move(m,2,4);
    if(route==='tie')m.playerTank.destroyed=true;
    const first=checkOutcome(m,2);
    if(route==='tie'||route==='immediate'){
      assert.equal(first,route==='tie'?'defeat':'victory');
      assert.equal(m.areaProgress.awarded,route==='tie'?undefined:1);
      continue;
    }
    assert.equal(first,'ongoing');
    if(route==='lose')m.playerTank.destroyed=true;
    assert.equal(checkOutcome(m,2,route==='expire',route==='withdraw'),route==='lose'?'defeat':'victory');
    assert.equal(m.areaProgress.awarded,route==='lose'?undefined:1);
    assert.equal(!!status(m).expired,route==='expire');
  }
});

test('opening, deferring, accepting and declining are independent on save, load and retry',()=>{
  for(const choice of ['pending','deferred','accepted','declined']){
    const m=setup();checkOutcome(m,1);
    const start=save(m);
    checkOutcome(m,2);
    if(choice!=='pending')decide(m,choice);
    const snapshot=save(m), resumed=setup();
    assert.equal(applySave(resumed,resumed.data.id,snapshot).ok,true);
    checkOutcome(resumed,2);
    assert.equal(status(resumed).offer,choice);
    assert.equal(decide(resumed,'accepted'),['pending','deferred'].includes(choice));
    assert.equal(snapshot.areaProgress.goals[2].offer,choice);
    assert.equal(applySave(resumed,resumed.data.id,start).ok,true);
    assert.equal(status(resumed).offer,undefined);
  }
});

test('interview joins an attempt only once and distinguishes loaded decisions from new clicks',()=>{
  const rec={schema:1,id:'r1',runId:'run',attempt:1,initial:{mission:data(),reason:'new'},
    end:{reason:'load'},events:['view','deferred','view','accepted'].map(action=>({
      turn:2,kind:'area_invitation',details:{slot:2,action}}))};
  const resumed=structuredClone(rec);
  resumed.id='r2';resumed.attempt=2;resumed.initial.reason='load';
  resumed.initial.snapshot={areaProgress:{goals:[{},{},{offer:'accepted'}]}};
  resumed.events=[{turn:3,kind:'area_settlement',details:{action:'withdraw'}},
    {turn:3,kind:'area_result',details:{slot:2,offer:'accepted',awarded:1}}];
  resumed.end.reason='victory';
  const batch={records:[rec,rec,resumed],feedback:[{key:'r1:invitation:2',before:'old',after:'new',reason:'stars'}]};
  const rows=analyze(JSON.parse(JSON.stringify(batch))).invitations;
  assert.equal(rows.length,2);
  assert.deepEqual([rows[0].views,rows[0].decision,rows[0].reason,rows[0].awarded],[2,'accepted','stars',null]);
  assert.deepEqual([rows[1].inherited,rows[1].decision,rows[1].settlement,rows[1].awarded],['accepted',null,['withdraw'],1]);
});
