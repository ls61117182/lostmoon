const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');

class Node {
  static EventType = { TOUCH_START: 'start', TOUCH_END: 'end' };
  isValid = true;
  children = [];
  components = new Map();
  constructor(name) { this.name = name; }
  addChild(child) {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = this;
    this.children.push(child);
  }
  removeAllChildren() { this.children = []; }
  addComponent(Type) {
    const component = new Type();
    component.node = this;
    this.components.set(Type, component);
    return component;
  }
  getComponent(Type) { return this.components.get(Type); }
  setPosition(x, y, z) { this.position = [x, y, z]; }
  on() {}
  setSiblingIndex() {}
  destroy() { this.isValid = false; }
}
class UITransform {
  setAnchorPoint(x, y) { this.anchor = [x, y]; }
  setContentSize(width, height) { this.contentSize = { width, height }; }
}
class Graphics {
  clear() {}
  rect() {}
  fill() {}
  stroke() {}
  moveTo() {}
  lineTo() {}
  roundRect(...args) { this.lastRoundedRect = args; }
}
class ScrollView {
  isValid = true;
  scrollToTop(time) { this.topDuration = time; }
  getMaxScrollOffset() { return { y: 182 }; }
  getScrollOffset() { return { y: this.offset ?? 0 }; }
}
class Mask {}
class Label {
  static Overflow = { RESIZE_HEIGHT: 1 };
  updateRenderData(force) {
    assert.equal(force, true);
    assert.ok(this.node.parent, 'measurement requires an attached label');
    const transform = this.node.getComponent(UITransform);
    transform.setContentSize(transform.contentSize.width, this.lineHeight * this.string.split('\n').length);
  }
}

const source = fs.readFileSync(path.join(__dirname, '../assets/scripts/view/BattleTileInspectPanel.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText;
const imports = {
  cc: {
    Node, UITransform, Graphics, ScrollView, Mask, Label, Color: class {},
    HorizontalTextAlignment: { LEFT: 0, CENTER: 1 }, VerticalTextAlignment: { TOP: 0 },
  },
  './BattleModal': {},
  './BattleModalControls': {
    createBattleModalLabel: () => ({}), createBattleRectButton: () => ({}), bindBattleModalButtonLabel() {},
  },
  './MilitaryUI': { MILITARY_UI: {} },
  './ResolutionAdapter': { createAdaptiveFullscreenMask(parent, name) {
    const node = new Node(name);
    parent.addChild(node);
    return { node };
  } },
};
const mod = { exports: {} };
new Function('require', 'module', 'exports', code)(name => imports[name], mod, mod.exports);
const { addTileInspectText, addTileInspectArmorTable, createTileInspectPanel, renderTileInspectContent } = mod.exports;

for (const [contentHeight, overflow] of [[100, false], [600, true]]) {
  test(overflow ? 'overflow is measured again with a scrollbar gutter' : 'short content keeps its natural panel height', () => {
    const parent = new Node('Scene');
    const widths = [];
    const { root, updateScrollIndicator } = createTileInspectPanel(parent, {
      canvas: { width: 1280, height: 720 }, rootScale: 1.5, titleText: 'Terrain',
      paintContent(node, width, padding) {
        assert.equal(node.parent, parent.children[0], 'measurement takes place in the active hierarchy');
        assert.equal(padding, 8);
        widths.push(width);
        return contentHeight;
      },
      onClose() {},
    });
    const panel = root.children.find(node => node.name === 'Panel');
    const scrollNode = panel.children.find(node => node.name === 'TileInspectScroll');
    const scroll = scrollNode.getComponent(ScrollView);
    const [viewport] = scrollNode.children;
    assert.equal(scroll.vertical, overflow);
    assert.equal(scroll.topDuration, 0);
    assert.equal(scroll.content.parent, viewport);
    assert.ok(viewport.getComponent(Mask));
    assert.deepEqual(widths, overflow ? [562, 552] : [562]);
    assert.deepEqual(panel.getComponent(UITransform).contentSize, { width: 600, height: overflow ? 520 : 202 });
    const bar = panel.children.find(node => node.name === 'VBar');
    if (!overflow) {
      assert.equal(bar, undefined);
      assert.equal(updateScrollIndicator, undefined);
      return;
    }
    const graphics = bar.getComponent(Graphics);
    updateScrollIndicator();
    const top = graphics.lastRoundedRect[1];
    scroll.offset = 182;
    updateScrollIndicator();
    assert.ok(top > graphics.lastRoundedRect[1]);
    assert.equal(graphics.lastRoundedRect[1], -213);
  });
}

test('closing the tile inspector cancels its scrollbar update', () => {
  const Scene = sceneMethods(['openTileInspectModal', 'openBattleInspection', 'closeTileInspectModal'], {
    createTileInspectPanel, t: key => key, CANVAS_W: 1280, CANVAS_H: 720,
    UI_ROOT_SCALE: 1.5, DICE_EVENT_PANEL_BG: {},
  });
  const scene = new Scene();
  const scheduled = new Set();
  Object.assign(scene, {
    node: new Node('Scene'), allUnits: () => [],
    fillTileInspectScrollContent: () => 600,
    schedule: fn => scheduled.add(fn), unschedule: fn => scheduled.delete(fn),
  });
  scene.openTileInspectModal({});
  const root = scene.tileInspectModalRoot;
  assert.equal(scheduled.size, 1);
  scene.closeTileInspectModal();
  assert.equal(scheduled.size, 0);
  assert.equal(scene.tileInspectModalRoot, null);
  assert.equal(root.isValid, false);
});

test('terrain text returns its rendered height and stays anchored to the text column', () => {
  const parent = new Node('Content');
  parent.layer = 16;
  assert.equal(addTileInspectText(parent, 12, -10, 140, 'Terrain\nRules', 16), 40);
  const [node] = parent.children;
  assert.equal(node.layer, 16);
  assert.deepEqual(node.position, [12, -10, 0]);
  assert.deepEqual(node.getComponent(UITransform).anchor, [0, 1]);
  assert.equal(node.getComponent(Label).horizontalAlign, 0);
});

test('armor values start below the tallest caption and share the same column widths', () => {
  const parent = new Node('Content');
  assert.equal(addTileInspectArmorTable(parent, 10, -20, 84, {
    heads: ['Front', 'Rear\nside'], values: [0, 7],
  }), 57);
  const [front, rear, frontValue, rearValue] = parent.children;
  assert.deepEqual([front, rear, frontValue, rearValue].map(node => node.position), [
    [10, -20, 0], [54, -20, 0], [10, -56, 0], [54, -56, 0],
  ]);
  assert.ok(parent.children.every(node => node.getComponent(UITransform).contentSize.width === 40));
  assert.deepEqual([frontValue, rearValue].map(node => node.getComponent(Label).string), ['0', '7']);
});

test('content keeps short unit rows aligned with their previews and only writes supplied status text', () => {
  const parent = new Node('Content');
  const previews = [];
  const first = { id: 'tank' };
  const second = { id: 'infantry' };
  const height = renderTileInspectContent(parent, 562, 8, {
    terrainText: 'Terrain',
    units: [
      { unit: first, title: 'Tank', stats: {}, notes: [] },
      { unit: second, title: 'Infantry', stats: {}, status: 'Smoked', notes: [] },
    ],
    paintTerrain: (_parent, x, y) => previews.push(['terrain', x, y]),
    paintUnit: (_parent, unit, x, y) => previews.push([unit.id, x, y]),
    paintCrew: () => 0,
  });
  assert.equal(height, 368);
  assert.deepEqual(previews, [['terrain', -207, -10], ['tank', -207, -148], ['infantry', -207, -260]]);
  assert.deepEqual(parent.children.flatMap(node => {
    const label = node.getComponent(Label);
    return label ? [label.string] : [];
  }), ['Terrain', 'Tank', 'Infantry', 'Smoked']);
  assert.equal(parent.children.filter(node => node.name === 'UnitDiv').length, 1);
});

test('the scene skips unit lookups when the inspected tile is outside vision', () => {
  let visible = false;
  const Scene = sceneMethods(['fillTileInspectScrollContent'], {
    GameSession: { gameMode: 'classic' }, buildTileInspectTerrainText: () => 'Terrain',
    tileInspectVisibleEdges: () => [], t: key => key, renderTileInspectContent,
  });
  const scene = new Scene();
  let lookups = 0;
  Object.assign(scene, {
    allUnits: () => [], hasBunkerAt: () => false, hasSmokeAt: () => false, isHexVisible: () => visible,
    unitsOnTileAxial: () => { lookups++; return []; },
    addTileInspectTilePreview() {},
    addTileInspectUnitPreview() { assert.fail('no unit preview should be rendered'); },
  });
  const tile = { pos: { q: 0, r: 0 } };
  const hidden = new Node('Hidden');
  scene.fillTileInspectScrollContent(hidden, 562, tile, 8);
  assert.equal(lookups, 0);
  assert.equal(hidden.children.at(-1).getComponent(Label).string, 'tileInspect.unitUnknown');
  visible = true;
  const empty = new Node('Empty');
  scene.fillTileInspectScrollContent(empty, 562, tile, 8);
  assert.equal(lookups, 1);
  assert.equal(empty.children.at(-1).getComponent(Label).string, 'tileInspect.noUnit');
});
