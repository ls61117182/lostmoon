const fs = require('fs');
const assert = require('node:assert/strict');
const test = require('node:test');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');
const { battleHudLayout, battleHudOperationY } = sceneMethods.loadProjectTs('../../assets/scripts/view/BattleHudLayout.ts');

const battleScene = fs.readFileSync('assets/scripts/view/BattleScene.ts', 'utf8');

assert(
  battleScene.includes("const root = new Node('BattleHUD');")
    && battleScene.includes('this.hudRoot = root;'),
  'BattleScene should isolate persistent screen UI under a dedicated BattleHUD root',
);

assert(
  /subscribeAdaptiveResolution\(\(\)\s*=>\s*{[\s\S]*?this\.layoutBattleHud\(\);/.test(battleScene),
  'Window and orientation changes should trigger responsive HUD layout',
);

assert(
  battleScene.includes('this.createHudRoot();')
    && /this\.buildCombatLog\(\);[\s\S]*?this\.layoutBattleHud\(\);/.test(battleScene),
  'Initial scene construction should create and lay out the HUD after all persistent widgets exist',
);

console.log('responsive battle HUD tests passed');

test('HUD edges and cards follow the visible area on standard, wide and tall screens', () => {
  for (const [width, height, expected] of [
    [1280, 720, { left: -620, top: 340, bottom: -340, statusRight: 634, statusTop: 282, combatLogHeight: 432 }],
    [1720, 600, { left: -840, top: 280, bottom: -280, statusRight: 854, statusTop: 222, combatLogHeight: 360 }],
    [1280, 1100, { left: -620, top: 530, bottom: -530, statusRight: 634, statusTop: 472, combatLogHeight: 432 }],
  ]) {
    const layout = battleHudLayout(width, height, false, 432);
    for (const [key, value] of Object.entries(expected)) assert.equal(layout[key], value, key);
    assert.equal(layout.operationY - layout.bottom, 64);
    assert.equal(layout.operationY, battleHudOperationY(height));
    assert.equal(layout.turnEndButtonX - layout.popupResultsX, 112);
    const pvp = battleHudLayout(width, height, true, 432);
    assert.equal(pvp.turnInfoY, layout.turnInfoY - 28);
    assert.equal(pvp.objectiveStartY, layout.objectiveStartY - 28);
  }
});

test('scene applies responsive dimensions and keeps the player and enemy dice on the same row', () => {
  const Scene = sceneMethods(['layoutBattleHud', 'placeEnemyDiceTrayRoot'], {
    battleHudLayout, battleHudOperationY, UITransform: class {}, UI_ROOT_SCALE: 1.5,
    visibleSizeInRootSpace: () => ({ width: 1720, height: 600 }),
    GameSession: { isPvp: true },
    BattleScene: { COMBAT_LOG_W0: 390, COMBAT_LOG_H0: 432, COMBAT_LOG_PAD: 8 },
  });
  function node(width, height) {
    const transform = { contentSize: { width, height },
      setContentSize(w, h) { this.contentSize = { width: w, height: h }; } };
    return { transform, getComponent: () => transform,
      setPosition(x, y, z) { this.position = [x, y, z]; } };
  }
  const scene = new Scene();
  Object.assign(scene, {
    hudRoot: node(), mapInputNode: node(),
    missionTitleLabel: { node: node() }, objectiveHudLabels: [{ node: node() }, { node: node() }],
    statusPanel: node(236, 180), chooseBar: node(), diceTrayRoot: node(), enemyDiceTrayRoot: node(),
    popupResultsToggleRoot: node(), turnEndListButton: node(),
    combatLogPanel: node(), combatLogScroll: { node: node() }, combatLogViewN: node(), combatLogContent: node(),
    refreshMissionHudPlate() {}, refreshCombatLogText() {},
  });
  scene.layoutBattleHud();
  assert.deepEqual(scene.hudRoot.transform.contentSize, { width: 1720, height: 600 });
  assert.deepEqual(scene.mapInputNode.transform.contentSize, { width: 1720, height: 600 });
  assert.deepEqual(scene.missionTitleLabel.node.position, [-840, 280, 0]);
  assert.deepEqual(scene.statusPanel.position, [736, 132, 0]);
  assert.deepEqual(scene.objectiveHudLabels.map(label => label.node.position), [[-840, 168, 0], [-840, 142, 0]]);
  assert.equal(scene.turnEndListButton.position[0] - scene.popupResultsToggleRoot.position[0], 112);
  assert.deepEqual(scene.chooseBar.position, [0, -216, 0]);
  assert.deepEqual(scene.diceTrayRoot.position, scene.chooseBar.position);
  assert.deepEqual(scene.enemyDiceTrayRoot.position, scene.diceTrayRoot.position);
  const lateEnemyTray = node();
  scene.placeEnemyDiceTrayRoot(lateEnemyTray);
  assert.deepEqual(lateEnemyTray.position, scene.diceTrayRoot.position);
  assert.deepEqual(scene.combatLogPanel.position, [-840, -280, 0]);
  assert.deepEqual(scene.combatLogViewN.transform.contentSize, { width: 374, height: 344 });
  assert.deepEqual(scene.combatLogContent.position, [187, 344, 0]);
});
