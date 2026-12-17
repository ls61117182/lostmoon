const assert = require('node:assert/strict');
const { test } = require('node:test');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');
const core = name => sceneMethods.loadProjectTs(`../../assets/scripts/core/${name}.ts`);

class Transform {
  setContentSize(width, height) {
    this.contentSize = { width, height };
  }
  setAnchorPoint() {}
  convertToNodeSpaceAR(pos) { return pos; }
}
class Label {
  static Overflow = { SHRINK: 1 };
}
class Node {
  static EventType = { TOUCH_START: 'start', TOUCH_END: 'end', MOUSE_ENTER: 'enter', MOUSE_LEAVE: 'leave' };
  constructor(name) {
    this.name = name;
    this.children = [];
    this.components = new Map();
    this.listeners = new Map();
  }
  addComponent(Type) {
    const component = new Type();
    component.node = this;
    this.components.set(Type, component);
    return component;
  }
  getComponent(Type) { return this.components.get(Type); }
  addChild(child) { this.children.push(child); }
  setPosition(x, y) { this.position = { x, y }; }
  on(event, fn) { this.listeners.set(event, fn); }
  destroy() { this.destroyed = true; }
}

test('the dice menu keeps action names on the buttons and shows reasons only after a blocked click', () => {
  const Scene = sceneMethods(['showDiePopover', 'closeDiePopover', 'onClickDie', 'showDieActionUnavailable'], {
    BattleScene: { DICE_TRAY_SLOT: 72 },
    Node, Label, UITransform: Transform, Graphics: class {}, Color: class {},
    HorizontalTextAlignment: { CENTER: 0 }, VerticalTextAlignment: { CENTER: 0 },
    UI_ROOT_SCALE: 1, visibleSizeInRootSpace: () => ({ width: 640, height: 480 }),
    BTN_BORDER: '', STATUS_TITLE_COLOR: '', HUD_TEXT_COLOR: '',
    t: key => key, drawFieldPanel() {}, opaqueButtonFill: color => color, styleMilitaryLabel() {},
    playUiClick() {}, bindButtonPressScale() {},
  });
  const scene = new Scene();
  scene.node = new Node('Root');
  scene.node.addComponent(Transform);
  scene.diceVisuals = [{ root: { worldPosition: { x: 301, y: -174 } } }, { root: { worldPosition: { x: 0, y: -174 } } }];
  scene.phaseDice = [{ used: false }, { used: false }];
  let executions = 0;
  const warnings = [];
  Object.assign(scene, {
    phase: 'player', outcome: 'ongoing', dieStep: () => 'attack', isBusy: () => false,
    mission: {},
    closeAmmoTooltip() {}, fitTextForLabel: (_label, text) => text,
    spawnUiFloaterAtNode(anchor, text) { warnings.push({ anchor, text }); },
    playerDieActionItems: index => index === 0
      ? [{ text: '装填烟幕弹', unavailableReason: '烟幕弹已耗尽', color: 'disabled', compactPair: true,
        onClick() { executions++; } },
      { text: '装填 HE', unavailableReason: null, color: 'active', compactPair: true, onClick() { executions++; } }]
      : [{ text: '左转', unavailableReason: null, onClick() { executions++; } }],
  });
  scene.showDiePopover(0);
  const menu = scene.diePopover;
  const [blocked, available] = menu.children;
  assert.deepEqual(blocked.children.map(node => node.getComponent(Label)?.string), ['装填烟幕弹']);
  assert.deepEqual(available.children.map(node => node.getComponent(Label)?.string), ['装填 HE']);
  assert.deepEqual(warnings, []);
  assert.deepEqual(menu.getComponent(Transform).contentSize, { width: 180, height: 40 });
  for (const button of [blocked, available]) {
    assert.deepEqual(button.getComponent(Transform).contentSize, { width: 87, height: 40 });
  }
  assert(menu.position.x + menu.getComponent(Transform).contentSize.width / 2 <= 320);
  for (const eventType of [Node.EventType.TOUCH_START, Node.EventType.TOUCH_END]) {
    const event = { propagationStopped: false };
    blocked.listeners.get(eventType)(event);
    assert.equal(event.propagationStopped, true);
  }
  assert.deepEqual(warnings, [{ anchor: blocked, text: '烟幕弹已耗尽' }]);
  assert.equal(executions, 0);
  assert.equal(scene.phaseDice[0].used, false);
  available.listeners.get(Node.EventType.TOUCH_END)({});
  assert.equal(executions, 1);
  scene.showDiePopover(1);
  assert.equal(menu.destroyed, true);
  assert.deepEqual(scene.diePopover.children[0].getComponent(Transform).contentSize, { width: 180, height: 40 });
  scene.phaseDice[0].used = true;
  scene.onClickDie(0);
  assert.equal(scene.diePopover, null);
  assert.equal(warnings.at(-1).text, 'floater.dieAlreadyUsed');
  assert.equal(executions, 1);
});

test('the hatch button retains its action name and reports the exact lock reason on click', () => {
  const Scene = sceneMethods([
    'buildChooseBar', 'onChooseHatchClick', 'tryToggleHatch', 'canToggleHatch', 'refreshChooseHatchButton',
  ], {
    Node, Label, UITransform: Transform, Graphics: class {},
    HorizontalTextAlignment: { CENTER: 0 }, VerticalTextAlignment: { CENTER: 0 },
    PHASE_CHOOSE_BTN_H: 42, PHASE_CHOOSE_BTN_FONT_SIZE: 20, PHASE_CHOOSE_BTN_LINE_HEIGHT: 24,
    BOTTOM_PHASE_ROW_Y: 0, PHASE_BTN_MOVE: '', PHASE_BTN_ATTACK: '',
    BTN_BORDER: '', STATUS_TITLE_COLOR: '', HUD_TEXT_COLOR: '',
    t: key => key, PHASE_CHOOSE_BTN_W: 150, PHASE_BTN_HATCH: 'hatch',
    playUiClick() {}, bindButtonPressScale() {}, styleMilitaryLabel() {}, drawFieldPanel() {},
    opaqueButtonFill: color => color,
  });
  const scene = new Scene();
  const tank = { hatchOpen: true, crew: { commander: true } };
  const warnings = [];
  Object.assign(scene, {
    node: new Node('Root'), hudParent: () => scene.node, disabledPhaseButtons: new Set(),
    mission: { sherman: tank }, phase: 'player', outcome: 'ongoing', playerStep: 'choose',
    hatchChangedThisTurn: true, isBusy: () => false, fitEnglishText: text => text,
    fitTextForLabel: (_label, text) => text,
    setPhaseBtnEnabled(btn, enabled) {
      if (enabled) this.disabledPhaseButtons.delete(btn);
      else this.disabledPhaseButtons.add(btn);
    },
    showDieActionUnavailable(text, anchor) { warnings.push({ text, anchor }); },
  });
  scene.buildChooseBar();
  scene.refreshChooseHatchButton();
  const { chooseHatchBtn: button } = scene;
  const click = button.listeners.get(Node.EventType.TOUCH_END);
  assert.equal(scene.chooseHatchLabel.string, 'btn.hatchClose');
  assert.equal(scene.disabledPhaseButtons.has(button), true);
  assert.deepEqual(warnings, []);
  click();
  tank.crew.commander = false;
  scene.refreshChooseHatchButton();
  assert.equal(scene.chooseHatchLabel.string, 'btn.hatchClose');
  click();
  assert.deepEqual(warnings, [
    { text: 'floater.hatchAlreadyChanged', anchor: button },
    { text: 'floater.hatchCommanderDead', anchor: button },
  ]);
  assert.equal(tank.hatchOpen, true);
  tank.crew.commander = true;
  scene.hatchChangedThisTurn = false;
  scene.refreshChooseHatchButton();
  assert.equal(scene.chooseHatchLabel.string, 'btn.hatchClose');
  assert.equal(scene.disabledPhaseButtons.has(button), false);
});

test('a rejected weapon click reports the validation reason beside the die and keeps its selection', () => {
  let gunCheck = { ok: false, reason: 'attack.reason.blocked' };
  const mgCheck = { ok: false, reason: 'attack.reason.mgRange' };
  let gunChecks = 0;
  const Scene = sceneMethods([
    'onTouchMap', 'canPlayerMainGunAttack', 'playerMainGunTargetRejection', 'showGunAimWarning',
    'playerWeaponContext', 'playerMainGunContext', 'playerMGContext', 'playerMGTargetRejection',
  ], {
    ...core('GameMode'), ...core('HexGrid'), ...core('types'), ...core('Suppression'),
    GameSession: { gameMode: 'hardcore', isPvp: false }, t: key => key,
    UITransform: Transform, Color: class {},
    ambushHitThresholdModifier: () => 0,
    canAttack() { gunChecks++; return gunCheck; },
    canMGAttack: () => mgCheck,
  });
  const scene = new Scene();
  const tank = { id: 'player', kind: 'sherman', pos: { q: 0, r: 0 }, facing: 0,
    stats: { visionType: 'turreted' }, loaded: true, loadedShell: 'ap' };
  const target = { id: 'target', kind: 'panther', pos: { q: 1, r: 0 }, stats: {} };
  const tile = { pos: target.pos };
  const anchor = {};
  const warnings = [];
  let tileVisible = true;
  let unitVisible = true;
  let shots = 0;
  let rotations = 0;
  let facing = 0;
  Object.assign(scene, {
    mission: { sherman: tank, map: {}, data: {} },
    phase: 'player', playerStep: 'attack', outcome: 'ongoing', phaseDice: [{ used: false }],
    selectedGunDieIdx: 0, selectedMGDieIdx: -1, selectedGunHitThresholdModifier: -2,
    diceVisuals: [{ root: anchor }], mapNode: { getComponent: () => null },
    isBusy: () => false, pickTileAtScreenUi: () => tile, closeDiePopover() {},
    isHexVisible: () => tileVisible, isUnitVisible: () => unitVisible,
    allUnits: () => [tank, target], playerMainGunTargets: () => [target],
    playerTurretCanRotate: () => true, playerHasFixedWeaponArc: () => false,
    currentWeather: () => 'clear', currentTurretFacingFor: () => facing,
    turretTargetDirection: () => 0, canTurretReachDirection: () => true, canWeaponAimDirection: () => true,
    hasTurretReconGunSelection: () => true, canDirectlyAttackUrbanBuilding: () => false,
    campaignMainGunHitThresholdModifier: () => 0, playerMainGunHitThresholdModifierDetails: () => [],
    machineGunAimDirection: () => null, tankMachineGunContext: () => ({}),
    tankMachineGunSelection: () => null,
    spawnUiFloaterAtNode(actualAnchor, text) { assert.equal(actualAnchor, anchor); warnings.push(text); },
    tryAttack() { shots++; }, tryAimShermanTurretAtFogTile() { rotations++; },
    openTileInspectModal() { assert.fail('a rejected weapon target should leave the player aiming'); },
  });
  const point = () => ({ x: 0, y: 0 });
  const tap = () => scene.onTouchMap({ getStartLocation: point, getLocation: point });
  tap();
  assert.deepEqual(warnings, ['attack.reason.blocked']);
  assert.equal(scene.selectedGunDieIdx, 0);
  assert.equal(scene.phaseDice[0].used, false);

  const checksBeforeFog = gunChecks;
  tileVisible = false;
  tap();
  assert.equal(warnings.at(-1), 'attack.reason.noVisibleTarget');
  tileVisible = true;
  unitVisible = false;
  tap();
  assert.equal(warnings.at(-1), 'attack.reason.noVisibleTarget');
  assert.equal(gunChecks, checksBeforeFog);
  unitVisible = true;

  scene.selectedGunDieIdx = -1;
  scene.selectedMGDieIdx = 0;
  tap();
  assert.equal(warnings.at(-1), 'attack.reason.mgRange');
  assert.equal(scene.selectedMGDieIdx, 0);
  assert.equal(scene.phaseDice[0].used, false);

  scene.selectedGunDieIdx = 0;
  scene.selectedMGDieIdx = -1;
  gunCheck = { ok: true };
  tap();
  assert.equal(shots, 1);
  assert.equal(warnings.length, 4);

  scene.selectedGunHitThresholdModifier = 0;
  gunCheck = { ok: false, reason: 'attack.reason.blocked' };
  facing = 3;
  tap();
  assert.equal(rotations, 1, 'a legal rotation remains available as a separate action');
  assert.equal(warnings.length, 4);
});
