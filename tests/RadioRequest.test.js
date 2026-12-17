const assert = require('node:assert/strict');
const { test } = require('node:test');
const scenes = require('./helpers/BattleSceneMethods.cjs');
const core = name => scenes.loadProjectTs('../../assets/scripts/core/' + name + '.ts');
const radio = core('RadioRequest'), grid = core('HexGrid');
const village = () => core('MissionLoader').loadMission(core('NormandyCampaign').normandyMissions()[1]);
const Scene = scenes(['openRadio', 'radioContacts', 'radioReason', 'findInfantryAIMove'], {
  ...radio, ...grid, ...core('types'), GameSession: { gameMode: 'hardcore' },
  getLang: () => 'zh', unitDisplayName: k => k, infantryLockedByTrain: () => false,
  Label: { Overflow: { SHRINK: 0 } }, HUD_TEXT_COLOR: 1, STATUS_VALUE_DEAD: 1,
  STATUS_VALUE_OK: 1, PHASE_BTN_MOVE: 1, DIE_FACE_SELECTED: 1, MILITARY_UI: { button: 1 },
});

test('radio eligibility excludes unavailable crew, disabled allies and distant contacts', () => {
  const m = village(), ally = m.allies[0];
  const reason = () => radio.radioBlock(m, ally, true, false);
  assert.equal(reason(), '');
  for (const [obj, key, value] of [[m.sherman.crew,'commander',false], [m.sherman,'radioDamaged',true],
    [ally,'suppressed',true], [ally,'mountedOnUnitId','truck'], [ally,'pos',{q:99,r:99}], [m.data,'multiRegion',true]]) {
    const old = obj[key];
    obj[key] = value;
    assert.ok(reason(), key);
    obj[key] = old;
  }
});

test('radio intent is specific to the recipient and turn and respects blocked movement', () => {
  const mission = village(), ally = mission.allies[0];
  const b = Object.assign(new Scene(), { mission, turn: 1, infantryAIMovePriority: () => 1,
    infantryMoveHexPriority: () => 1, buildOccupiedSet: () => new Set(), canMoveToBattleTile: () => true,
    aiTargetsFor: () => [] });
  for (const intent of ['advance', 'support', 'hold']) {
    const { goal } = radio.radioGoal(mission, ally, intent, false);
    const order = b.radioRequest = { goal, intent, turn: 1, recipient: ally.id };
    assert.equal(radio.requestFor(order, 2, ally), undefined);
    assert.equal(radio.requestFor(order, 1, mission.sherman), undefined);
    const next = b.findInfantryAIMove(ally);
    if (intent === 'hold') assert.equal(next, null);
    else {
      assert.ok(next);
      assert.ok(radio.radioAllowsStep(order, ally.pos, next));
      if (intent === 'advance') assert.equal(grid.hexDistance(next, goal), 0);
      else assert.equal(radio.radioAllowsStep(order, grid.neighbor(goal, 0), goal), false);
    }
  }
  b.radioRequest.intent = 'support';
  b.radioRequest.goal = mission.sherman.pos;
  b.aiTargetsFor = () => [{ ...mission.enemies[0], pos: grid.neighbor(ally.pos, 0) }];
  b.infantryAIMovePriority = () => 2;
  assert.equal(b.findInfantryAIMove(ally), null);
  b.aiTargetsFor = () => [];
  b.canMoveToBattleTile = () => false;
  assert.equal(b.findInfantryAIMove(ally), null);
});

test('cancel, stale confirmation and repeated clicks cannot spend an extra die', () => {
  const buttons = new Map();
  let spent = 0;
  const b = Object.assign(new Scene(), {
    mission: village(), turn: 1, playerStep: 'misc', phase: 'player', outcome: 'ongoing',
    phaseDice: [{ pip: 3, used: false }, { pip: 4, used: false }],
    isUnitVisible: () => true, isBusy: () => false, closeDiePopover() {},
    closeBattleModal() { this.battleModalRoot = null; },
    openBattleModal() { this.battleModalRoot = {}; buttons.clear(); return { panel: {} }; },
    makeBattleModalLabel(_n, text) { return { text }; }, makeBattleRectButton() { return { node: {} }; },
    mirrorBattleModalButtonLabel(label, fn) { buttons.set(label.text, fn); },
    usePhaseDice([i]) { spent++; this.phaseDice[i].used = true; },
    completePhaseDiceAction() {}, updateHUD() {}, battleLog() {}, spawnFloater() {},
  });
  b.openRadio(0);
  buttons.get('取消')();
  b.openRadio(0);
  b.mission.sherman.radioDamaged = true;
  buttons.get('确认发送')();
  assert.ok(buttons.has('无法发送'));
  assert.equal(spent, 0);
  b.mission.sherman.radioDamaged = false;
  buttons.get('支援我')();
  const send = buttons.get('确认发送');
  send(); send();
  assert.equal(b.radioRequest.intent, 'support');
  b.openRadio(1);
  buttons.get('无法发送')();
  assert.equal(spent, 1);
  assert.equal(b.phaseDice[1].used, false);
});
