const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'assets', 'scripts', 'view', 'BattleScene.ts'),
  'utf8',
);

function method(name, nextMarker) {
  const start = source.indexOf(name);
  const end = source.indexOf(nextMarker, start);
  assert.ok(start >= 0 && end > start, `${name} should be present`);
  return source.slice(start, end);
}

test('battle button faces omit decorative black inner strokes and do not show map seams', () => {
  const endTurn = method('private drawEndTurnBg(', 'private updateHUD(');
  assert.match(endTurn, /opaqueButtonFill\(fill\)/);
  assert.match(endTurn, /STATUS_TITLE_COLOR, false\)/);

  const chooseBar = method('private buildChooseBar(', 'private onChooseHatchClick(');
  assert.match(chooseBar, /bg\.fillColor = opaqueButtonFill\(color\)/);

  const phaseState = method('private setPhaseBtnEnabled(', 'private estimateEnLabelWidth(');
  assert.match(phaseState, /g\.fillColor = opaqueButtonFill\(enabled \? baseColor : PHASE_BTN_DISABLED\)/);

  const popover = method('private showDiePopover(', '// ---------- 移动阶段动作 ----------');
  assert.match(popover, /bg\.fillColor = opaqueButtonFill\(it\.color\)/);
});

class Node {
  static EventType = { TOUCH_END: 'touch-end', TOUCH_START: 'touch-start' };
  constructor(name) {
    this.name = name;
    this.children = [];
    this.components = new Map();
    this.events = new Map();
  }
  get isValid() { return !this.destroyed; }
  destroy() { this.destroyed = true; }
  setSiblingIndex(index) {
    const siblings = this.parent.children;
    siblings.splice(siblings.indexOf(this), 1);
    siblings.splice(index, 0, this);
  }
  addChild(child) { child.parent = this; this.children.push(child); }
  addComponent(Type) {
    const component = new Type();
    component.node = this;
    this.components.set(Type, component);
    return component;
  }
  setPosition(x, y, z) { this.position = [x, y, z]; }
  on(event, callback) { this.events.set(event, callback); }
  tap(event) {
    this.events.get(Node.EventType.TOUCH_END)?.(event);
    if (!event.propagationStopped) this.parent?.tap(event);
  }
}
class UITransform {
  setContentSize(width, height) {
    this.size = [width, height];
    this.contentSize = { width, height };
  }
}
class Graphics {
  clear() { this.circles = []; }
  circle(...args) { this.circles.push(args); }
  fill() {}
  moveTo() {}
  lineTo() {}
  roundRect(...args) { this.lastRect = args; }
  stroke() { this.lastStroke = this.strokeColor; }
}
class Label {
  static Overflow = { NONE: 1, RESIZE_HEIGHT: 2 };
  updateRenderData(force) {
    assert.equal(force, true);
    if (this.string === 'broken') throw new Error('font measurement failed');
    const transform = this.node.components.get(UITransform);
    if (this.enableWrapText) transform.setContentSize(transform.contentSize.width, this.lineHeight * 2);
    else transform.setContentSize(100, this.lineHeight);
  }
}
class Color {
  constructor(r, g, b, a = 255) { Object.assign(this, { r, g, b, a }); }
}
const cc = { Node, UITransform, Graphics, Label, Color,
  HorizontalTextAlignment: { CENTER: 1 }, VerticalTextAlignment: { CENTER: 1 } };

function loadView(name, imports) {
  const source = fs.readFileSync(path.join(__dirname, '../assets/scripts/view', name + '.ts'), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const compiledModule = { exports: {} };
  new Function('require', 'module', 'exports', js)(id => {
    assert.ok(id in imports, id);
    return imports[id];
  }, compiledModule, compiledModule.exports);
  return compiledModule.exports;
}

function modalControls() {
  const draws = [];
  const feedback = [];
  const clicks = [];
  const militaryText = new Color(232, 228, 216);
  const militaryUI = {
    drawMilitaryPanel: (...args) => draws.push(args),
    MILITARY_UI: {
      brass: new Color(196, 163, 101), text: militaryText,
      panel: new Color(41, 51, 45), border: new Color(92, 105, 89),
    },
    styleMilitaryLabel: label => { label.fontFamily = 'Microsoft YaHei'; },
  };
  const controls = loadView('BattleModalControls', {
    cc,
    '../audio/GameAudio': { playUiClick: () => clicks.push('sound') },
    './ButtonFeedback': { bindButtonPressScale: (...args) => feedback.push(args) },
    './MilitaryUI': militaryUI,
  });
  return { ...controls, draws, feedback, clicks, militaryText, militaryUI };
}

function battleModal(controls, maskCalls = []) {
  return loadView('BattleModal', {
    cc, './BattleModalControls': controls, './MilitaryUI': controls.militaryUI,
    './ResolutionAdapter': { createAdaptiveFullscreenMask(parent, name, color, scale) {
      maskCalls.push({ parent, name, color, scale });
      const node = new Node(name);
      parent.addChild(node);
      return { node };
    } },
  });
}

test('modal buttons draw opaque faces and redraw the selected border without an inset', () => {
  const controls = modalControls();
  const panel = new Node('Modal');
  panel.layer = 16;
  const fill = new Color(59, 64, 54, 235);
  const refs = controls.createBattleRectButton(panel, 10, -20, 100, 40, fill, () => {});
  assert.equal(refs.node.layer, 16);
  assert.deepEqual(refs.node.position, [10, -20, 0]);
  assert.deepEqual(refs.node.components.get(UITransform).size, [100, 40]);
  assert.deepEqual(controls.draws[0].slice(1, 4), [100, 40, new Color(59, 64, 54)]);
  assert.equal(controls.draws[0][4], controls.BATTLE_MODAL_DIVIDER);
  assert.equal(controls.draws[0][6], false);
  refs.redraw(fill, { border: true });
  assert.deepEqual(controls.draws[1][4], new Color(204, 190, 142, 230));
  assert.equal(controls.draws[1][6], false);
});

test('a mirrored label forwards one click and shares its parent button press feedback', () => {
  const controls = modalControls();
  const panel = new Node('Modal');
  panel.layer = 16;
  const action = () => controls.clicks.push('action');
  const { node } = controls.createBattleRectButton(panel, 0, 0, 100, 40, new Color(20, 20, 20), action);
  const label = controls.createBattleModalLabel(node, 'Continue', 0, 0, 100, 40, 18, controls.militaryText);
  controls.bindBattleModalButtonLabel(label, action);
  assert.deepEqual(controls.feedback, [[node], [label.node, node]]);
  assert.equal(label.node.layer, 16);
  assert.equal(label.fontFamily, 'Microsoft YaHei');
  assert.equal(label.lineHeight, 22);
  assert.equal(label.string, 'Continue');
  const labelEvent = {};
  label.node.tap(labelEvent);
  assert.equal(labelEvent.propagationStopped, true);
  assert.deepEqual(controls.clicks, ['action']);
  node.tap({});
  assert.deepEqual(controls.clicks, ['action', 'sound', 'action']);
});

test('the circular HUD button retains its icon, size, and click feedback', () => {
  const controls = modalControls();
  const parent = new Node('HUD');
  parent.layer = 16;
  const button = controls.createBattleCircleButton(parent, 20, 30, 24, '⚙', () => controls.clicks.push('open'));
  assert.deepEqual(button.components.get(UITransform).size, [48, 48]);
  assert.deepEqual(button.components.get(Graphics).circles, [[2, -3, 24], [0, 0, 24], [0, 0, 19]]);
  const label = button.children[0].components.get(Label);
  assert.equal(label.string, '⚙');
  assert.equal(label.fontSize, 26);
  assert.equal(label.color, controls.militaryText);
  label.node.tap({});
  assert.deepEqual(controls.clicks, ['sound', 'open']);
});

test('the modal shell sizes its adaptive backdrop and closes without forwarding touches', () => {
  const controls = modalControls();
  const maskCalls = [];
  const { createBattleModal, MODAL_BACKDROP } = battleModal(controls, maskCalls);
  const scene = new Node('Scene');
  scene.layer = 16;
  let closed = 0;
  let sceneTaps = 0;
  scene.on(Node.EventType.TOUCH_END, () => { sceneTaps++; });
  const canvas = { width: 1280, height: 720 };
  const { root, panel, contentY } = createBattleModal(scene, 'Settings', 480, 520, canvas, 1.5, () => { closed++; });
  assert.equal(root.parent, scene);
  assert.deepEqual(root.components.get(UITransform).contentSize, canvas);
  assert.equal(panel.layer, scene.layer);
  assert.deepEqual(panel.components.get(UITransform).size, [480, 520]);
  assert.equal(contentY, 180);
  const [backdrop, content] = root.children;
  assert.equal(content, panel);
  assert.deepEqual(maskCalls, [{ parent: root, name: 'Backdrop', color: MODAL_BACKDROP, scale: 1.5 }]);
  assert.deepEqual(panel.components.get(Graphics).lastRect, [-234.5, -254.5, 469, 509, 2]);
  const [title, closeButton] = panel.children;
  assert.equal(title.components.get(Label).string, 'Settings');
  assert.equal(title.components.get(Label).outlineWidth, 2);
  panel.tap({});
  assert.equal(closed, 0);
  backdrop.tap({});
  closeButton.children[0].tap({});
  assert.equal(closed, 2);
  assert.equal(sceneTaps, 0);
});

test('font measurement cleans up its temporary label for natural, wrapped and failed layout', () => {
  const { measureBattleModalText } = battleModal(modalControls());
  const parent = new Node('Scene');
  assert.deepEqual(measureBattleModalText(parent, '参考表', 18, 26), { width: 100, height: 26 });
  assert.deepEqual(measureBattleModalText(parent, '参考表', 18, 26, 40), { width: 40, height: 52 });
  assert.throws(() => measureBattleModalText(parent, 'broken', 18, 26), /font measurement failed/);
  assert.ok(parent.children.every(child => child.destroyed));
});

test('attack, fire and crew rule popups share a shell while retaining independent close behavior', () => {
  const controls = modalControls();
  const maskCalls = [];
  const { createDiceRuleModal } = battleModal(controls, maskCalls);
  const Scene = sceneMethods([
    'createDiceRuleReference', 'openDiceRuleModal', 'closeDiceRuleModal',
    'openFireCheckRuleModal', 'openFireCheckCrewRuleModal', 'closeFireCheckRuleModal',
  ], {
    createDiceRuleModal, CANVAS_W: 1280, CANVAS_H: 720, UI_ROOT_SCALE: 1.5,
    GameSession: { gameMode: 'hardcore' }, HUD_TEXT_COLOR: controls.militaryText, t: key => key,
    fireCheckProfileFor: () => ({}), resolveFireCheckEffect: (_profile, die) => die === 6 ? 'crewCheck' : 'safe',
  });
  const scene = new Scene();
  const host = new Node('DiceHost');
  host.layer = 16;
  const attackPanel = new Node('Attack');
  const firePanel = new Node('Fire');
  attackPanel.layer = firePanel.layer = host.layer;
  host.addChild(attackPanel);
  host.addChild(firePanel);
  const dice = [];
  Object.assign(scene, {
    diceShow: { panelRoot: attackPanel },
    fireCheckEventUI: { root: firePanel },
    mission: { data: { theater: 'pacific' }, sherman: { stats: { crewMembers: [1, 2, 3, 4, 5, 6] } } },
    diceRuleModalSpec: () => ({ w: 420, h: 320, title: 'Attack rule', rows: [] }),
    makeDieSquare: () => ({}),
    setDieLabelFace: (_label, die) => dice.push(die),
    fireCheckOutcomePhrase: effect => effect,
    makeDiceRuleButton: (_panel, _x, _y, open) => { scene.openCrewFromFireRule = open; },
    makeBattleModalLabel: controls.createBattleModalLabel,
  });
  let hostTaps = 0;
  host.on(Node.EventType.TOUCH_END, () => { hostTaps++; });
  scene.openDiceRuleModal('hit');
  const attack = scene.diceShow.ruleModalRoot;
  assert.equal(attack.name, 'DiceRuleModal');
  assert.equal(host.children.at(-1), attack);
  const [attackBackdrop, attackContent] = attack.children;
  assert.deepEqual(attackContent.position, [0, 30, 0]);
  assert.deepEqual(attackContent.components.get(UITransform).size, [420, 320]);
  assert.equal(attackContent.children[0].components.get(Label).string, 'Attack rule');
  attackContent.tap({});
  assert.equal(attack.isValid, true);
  attackBackdrop.tap({});
  assert.equal(attack.isValid, false);
  assert.equal(scene.diceShow.ruleModalRoot, null);

  scene.openFireCheckRuleModal();
  const fire = scene.fireCheckEventUI.ruleModalRoot;
  assert.equal(fire.name, 'FireCheckRuleModal');
  assert.equal(fire.children[1].children[0].components.get(Label).string, 'fireCheck.ruleTitle');
  scene.openCrewFromFireRule();
  const crew = scene.fireCheckEventUI.ruleModalRoot;
  assert.equal(fire.isValid, false);
  assert.equal(crew.name, 'FireCheckCrewRuleModal');
  const crewContent = crew.children[1];
  assert.equal(crewContent.children[0].components.get(Label).string, 'fireCheck.crewRuleTitle');
  assert.equal(crewContent.children.at(-1).components.get(Label).string, 'crew.role.6');
  assert.deepEqual(dice, [1, 2, 3, 4, 5, 6, 1, 2, 3, 4, 5, 6]);
  crewContent.children[1].children[0].tap({});
  assert.equal(scene.fireCheckEventUI.ruleModalRoot, null);
  assert.equal(crew.isValid, false);
  assert.equal(hostTaps, 0);
  assert.ok(maskCalls.every(call => call.scale === 1.5 && call.color.a === 70));
});
