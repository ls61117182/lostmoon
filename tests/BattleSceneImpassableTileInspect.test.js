const assert = require('node:assert/strict');
const { loadProjectTs } = require('./helpers/BattleSceneMethods.cjs');

const { buildTileInspectTerrainText } = loadProjectTs('../../assets/scripts/view/BattleTileInspectContent.ts');
const { HexMap } = loadProjectTs('../../assets/scripts/core/HexGrid.ts');
const { t } = loadProjectTs('../../assets/scripts/core/Lang.ts');

const map = new HexMap(1, 1);
const pos = { q: 0, r: 0 };
const context = { map, gameMode: 'classic', units: [], hasBunker: false,
  hasSmoke: false, hasHedges: false, hasBreakwaters: false };
function describeTile(terrain, properties = {}) {
  const tile = { pos, terrain, ...properties };
  map.set(tile);
  return buildTileInspectTerrainText(tile, context).split('\n\n');
}

for (const terrain of ['forest', 'rocky']) {
  assert.deepEqual(describeTile(terrain), [
    ...(terrain === 'rocky' ? [t('tileInspect.elevation', { height: 1 })] : []),
    t(terrain === 'forest' ? 'tileInspect.forestCover' : 'tileInspect.rockyCover'),
    t('tileInspect.rules.infantryOnly'),
    t('tileInspect.rules.blocksVision'),
  ]);
}
assert.deepEqual(describeTile('water'), [t('tileInspect.rules.impassable')]);
const road = describeTile('road');
assert.equal(road.length, 3, 'passable terrain displays all three classes of dice');
assert.deepEqual(describeTile('water', { bridgeEnds: [0, 3] }), [
  t('tileInspect.rules.bridge', { a: 0, b: 3 }), ...road,
], 'a bridge displays the road dice values');

console.log('BattleScene impassable tile-inspection tests passed');
