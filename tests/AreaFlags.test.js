const assert = require('node:assert/strict');
const { test } = require('node:test');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const { newAreaGoal, activeAreaFlags, visibleAreaUnits, areaGoalText, areaTileHints, awaitingDecision } = core('AreaObjectives');
const { offsetToAxial } = core('HexGrid');

function mission() {
  const main = newAreaGoal({ col: 4, row: 1 });
  const bonus = { ...main, stars: 1, offerTurn: 2 };
  const hold = { ...main, kind: 'hold', stars: 2, radius: 1, allowAllies: true };
  return {
    data: { rowParityOffset: 1, objective: { type: 'area', area: { main, optional: [bonus, hold] } } },
    areaProgress: { goals: [{ streak: 0 }, { streak: 0 }, { streak: 1 }] },
  };
}

test('player text uses fixed flag letters in both languages, editor retains coordinates', () => {
  const { main, optional } = mission().data.objective.area;
  assert.match(areaGoalText(main, false), /抵达 A 旗/);
  assert.match(areaGoalText(main, true), /Reach Flag A/);
  assert.match(areaGoalText(optional[1], false, { streak: 1 }, 2), /C 旗 半径1格 1\/2/);
  assert.doesNotMatch(areaGoalText(main, false), /4,1/);
  assert.match(areaGoalText(main, false, undefined, 'editor'), /\(4,1\)/);
});

test('shared centers keep their letters and use row parity even when other flags disappear', () => {
  const m = mission();
  const pos = offsetToAxial({ col: 4, row: 1 }, 1);
  assert.deepEqual(activeAreaFlags(m).map(f => f.slot), [0, 2]);
  const hints = areaTileHints(m, pos, false);
  assert.equal(hints.length, 2);
  assert.match(hints[0].rule, /让主角进入此格/);
  assert.match(hints[1].title, /区域中心.*C 旗/);
  m.areaProgress.goals[0].completed = 1;
  assert.deepEqual(activeAreaFlags(m).map(f => f.slot), [2]);
  m.areaProgress.goals[2].expired = true;
  assert.equal(areaTileHints(m, pos, true).length, 0);
});

test('inspect covers the radius, gives hold conditions and never reads unseen units', () => {
  const m = mission();
  Object.defineProperty(m, 'enemies', { get() { throw Error('fog leak'); } });
  const { q, r } = activeAreaFlags(m)[0].center;
  const hints = areaTileHints(m, { q: q + 1, r }, false);
  assert.equal(hints.length, 1);
  assert.match(hints[0].title, /范围内.*C 旗/);
  assert.match(hints[0].rule, /连续 2 .*主角或友军.*没有敌军/);
  assert.equal(areaTileHints(m, { q: q + 2, r }, true).length, 0);
});

test('B stays hidden outside invitation availability and prompts for acceptance before credit', () => {
  const m = mission();
  const state = m.areaProgress.goals[1];
  const pos = activeAreaFlags(m)[0].center;
  for (const offer of [undefined, 'declined', 'missed', 'pending', 'deferred', 'accepted']) {
    state.offer = offer;
    const hint = areaTileHints(m, pos, true).find(h => h.slot === 1);
    assert.equal(!!hint, ['pending', 'deferred', 'accepted'].includes(offer));
    if (hint) {
      assert.match(hint.title, /Flag B/);
      assert.equal(hint.rule.includes('Accept first'), offer !== 'accepted');
    }
  }
});

test('clicking an active HUD row locates its flag without selecting an occupant or bypassing invitations', () => {
  const Scene = scenes(['locateAreaFlag'], { activeAreaFlags, visibleAreaUnits, awaitingDecision,
    GameSession: { isPvp: false }, areaFlagColor: slot => slot });
  const scene = new Scene();
  scene.mission = mission();
  scene.objectiveHudLabels = [0, 1, 2].map(() => ({ node: {} }));
  const calls = [];
  scene.highlightMapPoint = (point, slot) => calls.push({ point, slot });
  const click = slot => scene.locateAreaFlag({ currentTarget: scene.objectiveHudLabels[slot].node });
  click(1);
  scene.mission.areaProgress.goals[1].offer = 'pending';
  click(1);
  click(2);
  scene.tileInspectModalRoot = {};
  click(0);
  assert.deepEqual(calls, [{ point: offsetToAxial({ col: 4, row: 1 }, 1), slot: 2 }]);
});

test('camera includes the virtual exit only when revealed and locating a range passes its radius', () => {
  const Scene = scenes(['cameraReferenceTiles','locateAreaFlag'], { activeAreaFlags, visibleAreaUnits, awaitingDecision,
    GameSession:{isPvp:false}, areaFlagColor:slot=>slot });
  const scene = new Scene();
  scene.mission = mission();
  const tiles = [{pos:{q:1,r:0}}];
  scene.mission.map = { all:()=>tiles };
  const plan = scene.mission.data.objective.area;
  Object.assign(plan.optional[0], {kind:'evac', exitDir:0});
  assert.equal(scene.cameraReferenceTiles().length, 1);
  scene.mission.areaProgress.goals[1].offer='accepted';
  const exit = activeAreaFlags(scene.mission)[1];
  assert.equal(scene.cameraReferenceTiles().length, 2);
  assert.deepEqual(scene.cameraReferenceTiles()[1].pos,exit.marker);
  assert.equal(tiles.length,1);
  scene.objectiveHudLabels = [0,1,2].map(()=>({node:{}}));
  const calls = [];
  scene.highlightMapPoint = (...args)=>calls.push(args);
  for (const slot of [1,2]) scene.locateAreaFlag({currentTarget:scene.objectiveHudLabels[slot].node});
  assert.deepEqual(calls[0], [exit.center,1,exit.marker,0]);
  assert.deepEqual(calls[1], [exit.center,2,undefined,1]);
});
