const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');

const { turnEndReferenceText, turnEndListEffectKey } = sceneMethods.loadProjectTs('../../assets/scripts/core/TurnEndPresentation.ts');
const { t } = sceneMethods.loadProjectTs('../../assets/scripts/core/Lang.ts');

test('reference text shows dice ranges and scheduled events using theater-specific names', () => {
  const rows = [
    { sumMin: 2, sumMax: 2, diceCount: 2, effectType: 'infantry_spawn' },
    { sumMin: 3, sumMax: 5, diceCount: 3, effectType: 'none' },
  ];
  const events = [
    { effectType: 'infantry_spawn', reinforcementSide: 'enemy', turns: 'every' },
    { effectType: 'infantry_spawn', turns: [2, 5] },
  ];
  assert.deepEqual(turnEndReferenceText(rows, events, 'pacific', t), {
    titleText: '回合事件配置（本关）',
    bodyText: [
      '2 → 日军步兵增援',
      '3–5 → ' + t('battle.turnEndList.effect.none'),
      '',
      '回合事件',
      '每回合：日军步兵增援（敌方）',
      '2、5：日军步兵增援（友方）',
    ].join('\n'),
  });
  assert.equal(turnEndListEffectKey('infantry_spawn', 'europe'), 'battle.turnEndList.effect.infantry_spawn');
  assert.equal(turnEndReferenceText([], [], undefined, t).bodyText, '本关未配置回合随机事件表。');
});

class Node {
  constructor(name) {
    this.name = name;
    this.children = [];
    this.components = new Map();
  }
  addChild(child) { this.children.push(child); }
  addComponent(Type) {
    const component = new Type();
    this.components.set(Type, component);
    return component;
  }
  setPosition(x, y) { this.position = [x, y]; }
}
class UITransform {
  setAnchorPoint(x, y) { this.anchor = [x, y]; }
  setContentSize(width, height) { this.size = { width, height }; }
}
class Label { static Overflow = { RESIZE_HEIGHT: 1 }; }
const cc = {
  Node, UITransform, Label, Color: class {},
  HorizontalTextAlignment: { LEFT: 0 }, VerticalTextAlignment: { TOP: 0 },
};
const panelSource = fs.readFileSync(path.join(__dirname, '../assets/scripts/view/BattleTurnEndReferencePanel.ts'), 'utf8');
const compiled = ts.transpileModule(panelSource, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText;
const panelModule = { exports: {} };
new Function('require', 'module', 'exports', compiled)(id => {
  assert.equal(id, 'cc');
  return cc;
}, panelModule, panelModule.exports);
const { showTurnEndReferencePanel } = panelModule.exports;

test('reference opens the active segment table and sizes the panel from wrapped text', () => {
  const Scene = sceneMethods(['openTurnEndEventsReference', 'currentTurnEndMissionId'], {
    turnEndReferenceText, showTurnEndReferencePanel, t, CANVAS_W: 1280, CANVAS_H: 720,
  });
  const scene = new Scene();
  const panel = new Node('Modal');
  panel.layer = 8;
  const calls = [];
  Object.assign(scene, {
    missionId: 'campaign',
    mission: { data: { id: 'stitched-map', theater: 'pacific', roundEvents: [{ effectType: 'stuka' }] } },
    campaignRuntime: {
      segments: [{ missionId: 'first' }, { missionId: 'second', sourcePacificMissionId: 'source-second' }],
      segmentMissionData: [{}, { roundEvents: [{ effectType: 'infantry_spawn', turns: [4] }] }],
    },
    activeCampaignSegmentIndex: 1,
    closeTileInspectModal() { calls.push('close-tile'); },
    closeBattleModal() { calls.push('close-modal'); },
    turnEndEventProvider: { rows(id) {
      calls.push(id);
      return [{ sumMin: 5, sumMax: 7, effectType: 'infantry_spawn' }];
    } },
    measureBattleModalText(text, font, line, wrap) {
      calls.push([text, font, line, wrap]);
      return { width: font === 28 ? 240 : 390, height: wrap === undefined ? 26 : 80 };
    },
    openBattleModal(title, width, height) {
      calls.push([title, width, height]);
      return { panel, contentY: 90 };
    },
  });
  scene.openTurnEndEventsReference();
  const [body] = panel.children;
  const bodyText = '5–7 → 日军步兵增援\n\n回合事件\n4：日军步兵增援（友方）';
  const title = '回合事件配置（本关）';
  assert.deepEqual(calls, [
    'close-tile', 'close-modal', 'source-second',
    [bodyText, 18, 26, undefined], [title, 28, 36, undefined], [bodyText, 18, 26, 390], [title, 446, 196],
  ]);
  assert.equal(body.layer, 8);
  assert.deepEqual(body.position, [0, 82]);
  assert.deepEqual(body.components.get(UITransform).size, { width: 390, height: 1 });
  assert.equal(body.components.get(Label).string, bodyText);
});

test('reference panel is capped by its canvas dimensions', () => {
  const panel = new Node('Modal');
  const canvas = { width: 1280, height: 720 };
  const calls = [];
  showTurnEndReferencePanel({ titleText: 'Title', bodyText: 'Body' }, canvas,
    (_value, _font, _line, wrap) => {
      calls.push(wrap);
      return { width: 2400, height: 1800 };
    }, (_title, width, height) => {
      assert.equal(width, 1216);
      assert.equal(height, 672);
      return { panel, contentY: 0 };
    });
  assert.deepEqual(calls, [undefined, undefined, 1160]);
});
