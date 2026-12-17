const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');

class Node {
  static EventType = { TOUCH_END: 'touch-end' };
  constructor(name) {
    this.name = name;
    this.children = [];
    this.components = new Map();
    this.events = new Map();
  }
  addChild(node) { node.parent = this; this.children.push(node); }
  addComponent(Type) {
    const component = new Type();
    component.node = this;
    this.components.set(Type, component);
    return component;
  }
  getComponent(Type) { return this.components.get(Type); }
  setPosition(x, y, z) { this.position = { x, y, z }; }
  on(type, handler) { this.events.set(type, handler); }
  getSiblingIndex() { return this.parent.children.indexOf(this); }
  setSiblingIndex(index) {
    const siblings = this.parent.children;
    siblings.splice(this.getSiblingIndex(), 1);
    siblings.splice(index, 0, this);
  }
}
class UITransform {
  setAnchorPoint(x, y) { this.anchor = { x, y }; }
  setContentSize(width, height) { this.contentSize = { width, height }; }
}
class Graphics {
  shapes = [];
  roundRect(...params) { this.shapes.push(params); }
  rect(...params) { this.shapes.push(params); }
  fill() {}
}
class ScrollView { static EventType = { SCROLLING: 'scrolling' }; }
class Label { static Overflow = { CLAMP: 1 }; }
class RichText {
  updateRenderData(force) {
    assert.equal(force, true);
    this.node.getComponent(UITransform).setContentSize(400, 23);
  }
}

const imports = {
  cc: {
    Node, UITransform, Graphics, Label, RichText, ScrollView, Color: class {},
    HorizontalTextAlignment: { LEFT: 0 }, VerticalTextAlignment: { CENTER: 1 },
  },
  './BattleCombatLogFormat': sceneMethods.combatLogFormat,
};
function loadCombatLogView() {
  const source = fs.readFileSync(path.join(__dirname, '../assets/scripts/view', 'BattleCombatLogView.ts'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const compiledModule = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => imports[id], compiledModule, compiledModule.exports);
  return compiledModule.exports;
}
const { renderCombatLogRow, createCombatLogPanel, combatLogRowIsVisible, layoutCombatLogRows } = loadCombatLogView();
const options = { width: 390, layer: 8, bodyFontSize: 15, bodyLineHeight: 18 };

test('combat log rows cap the rendered and clickable width after Cocos measures the text', () => {
  const row = renderCombatLogRow({ ...options, richText: '<u>' + 'w'.repeat(40) + '</u>' });
  const [text] = row.children;
  const rich = text.getComponent(RichText);
  assert.equal(row.layer, options.layer);
  assert.equal(text.layer, options.layer);
  assert.equal(rich.string, '<u>' + 'w'.repeat(24) + '</u>');
  assert.equal(rich.maxWidth, 0);
  assert.deepEqual(row.getComponent(UITransform).contentSize, { width: 298, height: 23 });
  assert.deepEqual(text.getComponent(UITransform).contentSize, { width: 298, height: 23 });
});

test('the turn divider uses a constrained band and a vertically centered plain label', () => {
  const row = renderCombatLogRow({ ...options, width: 30, title: 'Turn 3', richText: '<b>Turn 3</b>' });
  const [band, text] = row.children;
  assert.equal(band.name, 'TurnDividerBand');
  assert.deepEqual(band.getComponent(UITransform).contentSize, { width: 30, height: 26 });
  assert.deepEqual(band.getComponent(Graphics).shapes, [[0, -26, 30, 26, 4], [0, -26, 4, 26]]);
  assert.deepEqual(text.position, { x: 12, y: -13, z: 0 });
  assert.equal(text.getComponent(Label).string, 'Turn 3');
  assert.equal(text.getComponent(Label).verticalAlign, 1);
  assert.equal(text.getComponent(Label).overflow, Label.Overflow.CLAMP);
  assert.equal(text.getComponent(RichText), undefined);
});

test('scene row replays accept taps and leave map touches and drags alone', () => {
  let clicks = 0;
  const Scene = sceneMethods(['createCombatLogEntryNode'], {
    Node, renderCombatLogRow, playUiClick: () => { clicks++; },
    BattleScene: { COMBAT_LOG_BODY_FONT0: 15, COMBAT_LOG_BODY_LINE0: 18 },
  });
  const scene = new Scene();
  scene.node = { layer: 8 };
  scene.combatLogDisplayLine = () => 'Result';
  scene.shouldCombatLogTouchTargetMap = () => false;
  const opened = [];
  scene.requestCombatLogReplay = replay => opened.push(replay);
  const replay = { kind: 'attack' };
  const row = scene.createCombatLogEntryNode({ key: 'battleLog.combat.damage', replay }, 390);
  const handleTouch = row.events.get(Node.EventType.TOUCH_END);
  const touch = (distance) => ({ getStartLocation: () => ({ x: 0, y: 0 }), getLocation: () => ({ x: distance, y: 0 }) });
  handleTouch(touch(13));
  scene.combatLogTouchTargetsMap = true;
  handleTouch(touch(1));
  scene.combatLogTouchTargetsMap = false;
  scene.shouldCombatLogTouchTargetMap = () => true;
  handleTouch(touch(1));
  assert.equal(opened.length, 0);
  assert.equal(clicks, 0);
  scene.shouldCombatLogTouchTargetMap = () => false;
  const tap = touch(12);
  handleTouch(tap);
  assert.deepEqual(opened, [replay]);
  assert.equal(clicks, 1);
  assert.equal(tap.propagationStopped, true);
  const title = scene.createCombatLogEntryNode({ key: 'battleLog.playerTurnStart', replay }, 390);
  assert.equal(title.events.size, 0);
});

test('the log panel creates a transparent scroll hierarchy with top-aligned content', () => {
  const parent = new Node('Battle');
  parent.layer = 8;
  const { root, panel, scroll, view, content } = createCombatLogPanel(parent, 390, 432, 8, -628, -348);
  assert.equal(root.parent, parent);
  assert.equal(panel.parent, root);
  assert.equal(scroll.node.parent, panel);
  assert.equal(view.parent, scroll.node);
  assert.equal(content.parent, view);
  assert.equal(scroll.content, content);
  assert.ok([root, panel, scroll.node, view, content].every(node => node.layer === parent.layer));
  assert.equal(panel.getComponent(Graphics), undefined);
  assert.equal(content.children.length, 0);
  assert.deepEqual(panel.position, { x: -628, y: -348, z: 0 });
  assert.deepEqual(view.getComponent(UITransform).contentSize, { width: 374, height: 416 });
  assert.deepEqual(view.getComponent(UITransform).anchor, { x: 0, y: 0 });
  assert.deepEqual(content.getComponent(UITransform).anchor, { x: 0.5, y: 1 });
  assert.deepEqual(content.position, { x: 187, y: 416, z: 0 });
  assert.equal(scroll.vertical, true);
  assert.equal(scroll.horizontal, false);
  assert.equal(scroll.inertia, true);
  assert.equal(scroll.elastic, false);
});

test('the scene places the log beneath HUD controls and subscribes to scroll movement', () => {
  const Scene = sceneMethods(['buildCombatLog'], {
    Node, ScrollView, createCombatLogPanel, CANVAS_W: 1280, CANVAS_H: 720,
    BattleScene: { COMBAT_LOG_W0: 390, COMBAT_LOG_H0: 432, COMBAT_LOG_PAD: 8 },
  });
  const scene = new Scene();
  scene.node = new Node('Battle');
  scene.node.layer = 8;
  scene.hudRoot = new Node('HUD');
  scene.node.addChild(scene.hudRoot);
  scene.refreshCombatLogEntryVisibility = () => {};
  scene.buildCombatLog();
  assert.equal(scene.node.children[0], scene.combatLogRoot);
  assert.equal(scene.node.children[1], scene.hudRoot);
  assert.equal(scene.combatLogScroll.node.events.get(ScrollView.EventType.SCROLLING), scene.refreshCombatLogEntryVisibility);
});

const LayoutScene = sceneMethods(['layoutCombatLogEntryNodes', 'refreshCombatLogEntryVisibility'], {
  UITransform, combatLogRowIsVisible, layoutCombatLogRows,
  BattleScene: { COMBAT_LOG_BODY_LINE0: 20, COMBAT_LOG_BOTTOM_PAD: 4 },
});
function node(height) {
  const transform = { contentSize: { width: 100, height },
    setContentSize(width, h) { this.contentSize = { width, height: h }; } };
  return { isValid: true, active: true, position: { x: 0, y: 0 },
    getComponent: () => transform,
    setPosition(x, y) { this.position = { x, y }; } };
}

test('appended combat rows are bottom-aligned and clipped before layout returns', () => {
  const scene = new LayoutScene();
  const scheduled = [];
  scene.scheduleOnce = callback => scheduled.push(callback);
  scene.getCombatLogBodyWidth = () => 100;
  scene.combatLogContent = node(60);
  scene.combatLogViewN = node(60);
  scene.combatLogEntryNodes = [];
  let stopped = 0;
  scene.combatLogScroll = { isValid: true,
    stopAutoScroll() { stopped++; },
    scrollToBottom() {
      scene.combatLogContent.position.y = scene.combatLogContent.getComponent().contentSize.height;
    },
    scrollToTop() { scene.combatLogContent.position.y = 60; },
  };
  for (let i = 0; i < 8; i++) {
    const row = node(20);
    scene.combatLogEntryNodes.push(row);
    scene.layoutCombatLogEntryNodes();
    assert.equal(row.active, true, 'the newest row must already be visible');
    assert.equal(scene.combatLogContent.position.y + row.position.y - 20, 4,
      'the newest row must already be at the final bottom inset');
    assert.equal(scheduled.length, 0, 'no next-frame jump may remain queued');
    for (const entry of scene.combatLogEntryNodes) {
      const top = scene.combatLogContent.position.y + entry.position.y;
      assert.equal(entry.active, top <= 60.5 && top - 20 >= -0.5);
    }
  }
  assert.equal(stopped, 8, 'old scroll inertia must not move the newly aligned content');
});

test('combat log positions variable-height rows and keeps empty content at viewport height', () => {
  assert.deepEqual(layoutCombatLogRows([], 60, 4), {
    rowY: [], contentHeight: 60, scrollToBottom: false,
  });
  assert.deepEqual(layoutCombatLogRows([26, 20], 60, 4), {
    rowY: [-8, -36], contentHeight: 60, scrollToBottom: false,
  });
  assert.deepEqual(layoutCombatLogRows([26, 20, 20], 60, 4), {
    rowY: [-0, -28, -50], contentHeight: 74, scrollToBottom: true,
  });
  assert.equal(layoutCombatLogRows([58], 60, 4).scrollToBottom, false, 'two pixels of overflow avoid a scroll jump');
  assert.equal(layoutCombatLogRows([], 25, 4).contentHeight, 40);
});

test('combat log clips partial rows while tolerating half-pixel alignment drift', () => {
  assert.equal(combatLogRowIsVisible(60, 0.5, 20, 60), true);
  assert.equal(combatLogRowIsVisible(60, 0.51, 20, 60), false);
  assert.equal(combatLogRowIsVisible(60, -40.5, 20, 60), true);
  assert.equal(combatLogRowIsVisible(60, -40.51, 20, 60), false);
});
