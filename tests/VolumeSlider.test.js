const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

class Node {
  static EventType = { TOUCH_START: 'start', TOUCH_MOVE: 'move' };
  constructor(name) {
    this.name = name;
    this.children = [];
    this.components = new Map();
    this.events = new Map();
  }
  addChild(node) { this.children.push(node); }
  addComponent(Type) {
    const component = new Type();
    component.node = this;
    this.components.set(Type, component);
    return component;
  }
  getComponent(Type) { return this.components.get(Type); }
  setPosition(x, y, z) { this.position = [x, y, z]; }
  on(type, handler) { this.events.set(type, handler); }
}
class UITransform {
  setContentSize(width, height) { this.size = [width, height]; }
  convertToNodeSpaceAR(point) { return { x: (point.x - this.node.position[0]) / 2 }; }
}
class Graphics {
  clear() { this.lastRect = undefined; }
  rect(...coordinates) { this.lastRect = coordinates; }
  circle() {}
  fill() {}
  stroke() {}
}
class Vec3 {
  constructor(x, y, z) { Object.assign(this, { x, y, z }); }
}
const cc = { Node, UITransform, Graphics, Vec3, Color: class {} };
function loadView(name, imports) {
  const source = fs.readFileSync(path.join(__dirname, '../assets/scripts/view', name + '.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const compiledModule = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(id => {
    assert.ok(id in imports, id);
    return imports[id];
  }, compiledModule, compiledModule.exports);
  return compiledModule.exports;
}
const { createVolumeSlider } = loadView('VolumeSlider', { cc });

test('volume slider draws the initial value without invoking the save callback', () => {
  const panel = new Node('Settings');
  panel.layer = 16;
  const outline = {};
  createVolumeSlider(panel, 40, 20, 200, 25, outline, () => assert.fail('initial render is read-only'));
  const [slider] = panel.children;
  const [track, fill, thumb] = slider.children;
  assert.deepEqual(slider.position, [40, 20, 0]);
  assert.deepEqual(slider.components.get(UITransform).size, [200, 36]);
  assert.ok([slider, track, fill, thumb].every(node => node.layer === 16));
  assert.deepEqual(track.components.get(Graphics).lastRect, [-100, -4, 200, 8]);
  assert.deepEqual(fill.components.get(Graphics).lastRect, [-100, -4, 50, 8]);
  assert.deepEqual(thumb.position, [-50, 0, 0]);
  assert.equal(thumb.components.get(Graphics).strokeColor, outline);
});

test('volume taps and drags use local coordinates, round percentages, and clamp the track ends', () => {
  const panel = new Node('Settings');
  const changes = [];
  createVolumeSlider(panel, 40, 20, 200, 50, {}, value => changes.push(value));
  const [slider] = panel.children;
  for (const [type, x] of [[Node.EventType.TOUCH_START, -200], [Node.EventType.TOUCH_MOVE, 135], [Node.EventType.TOUCH_MOVE, 300]]) {
    const event = { getUILocation: () => ({ x, y: 0 }) };
    slider.events.get(type)(event);
    assert.equal(event.propagationStopped, true);
  }
  assert.deepEqual(changes, [0, 74, 100]);
  const [, fill, thumb] = slider.children;
  assert.deepEqual(fill.components.get(Graphics).lastRect, [-100, -4, 200, 8]);
  assert.deepEqual(thumb.position, [100, 0, 0]);
});

test('both settings screens wire BGM and SFX to their existing persistence callbacks', () => {
  for (const [sceneName, methodName, isBattle] of [
    ['BattleScene', 'openBattleSettings', true],
    ['MainMenuScene', 'openSettings', false],
  ]) {
    const filename = path.join(__dirname, '../assets/scripts/view', sceneName + '.ts');
    const contents = fs.readFileSync(filename, 'utf8');
    const ast = ts.createSourceFile(filename, contents, ts.ScriptTarget.Latest, true);
    const scene = ast.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === sceneName);
    const method = scene.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(ast) === methodName);
    const sliders = [];
    const saves = [];
    const labels = [];
    const buttons = [];
    const mirrored = [];
    const clicked = [];
    const registerSlider = (...args) => sliders.push(args);
    const { mountBattleSettings } = loadView('BattleSettingsPanel', {
      cc, '../core/Lang': { t: key => key }, './VolumeSlider': { createVolumeSlider: registerSlider },
    });
    const makeLabel = (_parent, string, x, y) => {
      const label = { string, x, y };
      labels.push(label);
      return label;
    };
    const makeButton = (_parent, x, y, _width, _height, _color, onClick) => {
      const button = { node: {}, x, y, onClick, redraw(_color, opts) { this.border = opts.border; } };
      buttons.push(button);
      return button;
    };
    let audioUpdates = 0;
    let syncs = 0;
    const globals = {
      createVolumeSlider: registerSlider, mountBattleSettings, GameSession: { isPvp: false },
      profileStorageKey: key => key, localStorage: { setItem(key, value) { saves.push([key, value]); } },
      MenuProgress: {
        load: () => ({ bgmVolume: 30, sfxVolume: 60 }),
        setBgmVolume: volume => saves.push(['bgm', volume]),
        setSfxVolume: volume => saves.push(['sfx', volume]),
      },
      onMenuVolumesChanged: () => { audioUpdates++; },
      syncServerProfile: () => { assert.equal(isBattle, false); syncs++; },
      t: key => key, getLang: () => 'en', UITransform,
      HUD_TEXT_COLOR: {}, TEXT_PRIMARY: {}, TEXT_OUTLINE: {}, BATTLE_MODAL_TEXT_OUTLINE: {},
      LANG_BTN_IDLE: {}, BTN_EXIT_WARN: {},
    };
    const js = ts.transpileModule('class Settings { ' + method.getText(ast) + ' }', {
      compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const Settings = new Function(...Object.keys(globals), js + '; return Settings;')(...Object.values(globals));
    const host = new Settings();
    const panel = new Node('Settings');
    panel.addComponent(UITransform).contentSize = { width: 480 };
    const open = () => ({ panel, contentY: 100 });
    Object.assign(host, {
      fastAI: false, closeTileInspectModal() {}, closeBattleModal() {}, closeModal() {},
      openBattleModal: open, openModal: open,
      makeBattleModalLabel: makeLabel, makeLabel,
      makeBattleRectButton: makeButton, makeRectButton: makeButton,
      mirrorBattleModalButtonLabel(label, onClick) { mirrored.push({ label, onClick }); },
      refreshLangButtons() {},
      switchBattleLang: lang => clicked.push(lang),
      exitLevel: () => clicked.push('exit'),
      syncProfileToServer() { assert.equal(isBattle, true); syncs++; },
    });
    host[methodName]();
    assert.deepEqual(sliders.map(args => args[4]), [30, 60]);
    sliders[0][6](40);
    sliders[1][6](72);
    assert.deepEqual(saves, [['bgm', 40], ['sfx', 72]]);
    assert.equal(audioUpdates, 2);
    assert.equal(syncs, 2);
    assert.deepEqual(labels.filter(label => label.string.endsWith('%')).map(label => label.string), ['40%', '72%']);
    if (isBattle) {
      assert.deepEqual(sliders.map(args => args[2]), [72, 12]);
      assert.deepEqual(buttons.map(button => [button.x, button.y]), [[10, -52], [130, -52], [10, -112], [130, -112], [0, -188]]);
      assert.deepEqual(buttons.slice(0, 2).map(button => button.border), [false, true]);
      mirrored[0].onClick();
      buttons[1].onClick();
      assert.deepEqual(buttons.slice(2, 4).map(button => button.border), [true, false]);
      mirrored[3].onClick();
      assert.equal(host.fastAI, true);
      assert.deepEqual(saves.at(-1), ['lone_sherman_fast_ai', '1']);
      assert.deepEqual(buttons.slice(2, 4).map(button => button.border), [false, true]);
      mirrored[4].onClick();
      assert.deepEqual(clicked, ['zh', 'en', 'exit']);
    }
  }
});
