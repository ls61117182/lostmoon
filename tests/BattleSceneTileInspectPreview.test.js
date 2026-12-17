const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const sceneMethods = require('./helpers/BattleSceneMethods.cjs');

class Node {
  constructor(name) {
    this.name = name;
    this.children = [];
    this.angle = 0;
    this.position = { x: 0, y: 0, z: 0 };
    this.components = new Map();
  }
  addChild(child) { child.parent = this; this.children.push(child); }
  addComponent(Type) {
    const component = new Type();
    component.node = this;
    this.components.set(Type, component);
    return component;
  }
  setPosition(x, y, z) { this.position = { x, y, z }; }
}
class Graphics {}
class Sprite { static SizeMode = { CUSTOM: 1 }; }
class UITransform {
  setContentSize(width, height) { this.size = { width, height }; }
  setAnchorPoint(x, y) { this.anchor = { x, y }; }
}

const filename = path.join(__dirname, '../assets/scripts/view/BattleTileInspectPreview.ts');
const javascript = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText;
const imports = {
  cc: { Graphics, Node, Sprite, UITransform },
  '../core/TankVisualDB': sceneMethods.loadProjectTs('../../assets/scripts/core/TankVisualDB.ts'),
  '../core/HexGrid': sceneMethods.loadProjectTs('../../assets/scripts/core/HexGrid.ts'),
};
const moduleRecord = { exports: {} };
new Function('require', 'module', 'exports', javascript)(id => imports[id], moduleRecord, moduleRecord.exports);
const preview = moduleRecord.exports;

test('preview sprites use the parent layer, explicit dimensions and requested rotation', () => {
  const parent = new Node('Preview');
  parent.layer = 16;
  const frame = { width: 80, height: 40 };
  preview.addTileInspectFittedSprite(parent, frame, 0, 0, 30, 2, -3, 60);
  const [node] = parent.children;
  assert.equal(node.name, 'TileInspectUnitSprite');
  assert.equal(node.layer, 16);
  assert.equal(node.angle, 60);
  assert.deepEqual(node.position, { x: 2, y: -3, z: 0 });
  assert.deepEqual(node.components.get(UITransform).size, { width: 30, height: 15 });
  assert.equal(node.components.get(Sprite).spriteFrame, frame);
  assert.equal(node.components.get(Sprite).sizeMode, Sprite.SizeMode.CUSTOM);
});

test('split preview keeps the hull beneath the turret and joins their pivots', () => {
  const parent = new Node('Preview');
  const unit = { facing: 0 };
  const hull = { width: 36, height: 24 };
  const turret = { width: 12, height: 8 };
  const config = {
    hullFitScale: 1, hullOffsetForward: 0, hullOffsetRight: 0,
    turretScale: 1, turretOffsetForward: 0, turretOffsetRight: 0,
  };
  const geometry = {
    topTrim: { x: 0, y: 0, w: 36, h: 24 },
    turretTrim: { x: 1, y: 2, w: 12, h: 8 },
    pivot: { bodyX: 14, bodyY: 12, spriteX: 4, spriteY: 4 },
  };
  assert.equal(preview.addTileInspectSplitTank(parent, unit, 20, hull, null, config, geometry), false);
  assert.equal(parent.children.length, 0);
  assert.equal(preview.addTileInspectSplitTank(parent, unit, 20, hull, turret, config, geometry), true);
  assert.deepEqual(parent.children.map(node => node.components.get(Sprite).spriteFrame), [hull, turret]);
  const [hullNode, turretNode] = parent.children;
  assert.equal(hullNode.angle, 180);
  assert.equal(turretNode.angle, 180);
  assert.equal(turretNode.position.x, 4);
  assert.ok(Math.abs(turretNode.position.y) < 1e-9);
  assert.deepEqual(turretNode.components.get(UITransform).anchor, { x: 0.25, y: 0.75 });
});

const { axialToPixel, HexMap } = imports['../core/HexGrid'];
class Color {}
const Scene=sceneMethods(['addTileInspectTilePreview','paintTileInspectPreview'],{
 ...preview,Node,UITransform,Graphics,Color,t:key=>key,tileHasBridge:tile=>!!tile.bridgeEnds,
 neighbor:()=>({q:0,r:0}),drawBeachOverlays:()=>{},drawSeawallJoints:()=>{},
 HorizontalTextAlignment:{CENTER:0},VerticalTextAlignment:{CENTER:0},
});
for(const cached of [true,false])for(const rotation of [0,90]){
 const scene=new Scene(),calls=[],tile={pos:{q:2,r:3},terrain:'water',bridgeEnds:[1,4],roads:[false,true,false,false,true,false]};
 scene.node={layer:1};scene.g={original:true};const original=scene.g;
 scene.mission={data:{cameraRotation:rotation},map:{get:()=>undefined}};
 scene.continuousTerrain={addTilePreview:(parent,q,r,cx,cy,hexR)=>{calls.push(['cached',parent,q,r,cx,cy,hexR]);return cached;}};
 for(const name of ['addTileInspectTerrainSprite','addTileInspectBridgeSurfaceSprite','addTileInspectRoadSurfaceSprite',
   'addTileInspectUrbanBuildingSprite','addTileInspectForestSprites','addTileInspectHedgeSprites',
   'drawWaterBankOverlay','drawBridgeOverlay','drawRoadOverlay'])scene[name]=(...args)=>calls.push([name,...args]);
 scene.terrainSpriteFrameFor=()=>({});scene.bridgeSurfaceSpriteInfo=()=>({});scene.drawBeachTileEdges=()=>{};
 scene.usesWinterTerrainVisuals=()=>false;scene.makeBattleModalLabel=()=>({});
 const parent=new Node('modal');scene.addTileInspectTilePreview(parent,tile,50,-20,38);
 const cacheCall=calls.find(c=>c[0]==='cached');assert.deepEqual(cacheCall.slice(2),[2,3,0,24,38]);
 for(const name of ['addTileInspectTerrainSprite','addTileInspectBridgeSurfaceSprite','addTileInspectRoadSurfaceSprite','drawWaterBankOverlay'])
   assert.equal(calls.filter(c=>c[0]===name).length,cached?0:1,`${name}: cached crop must bypass the old terrain/shore/bridge painter`);
 assert.equal(calls.filter(c=>c[0]==='drawBridgeOverlay').length,0,'painted bridges are not drawn over again');
 assert(calls.some(c=>c[0]==='addTileInspectHedgeSprites'),'scenery still layers over the ground');
 assert.equal(parent.children[0].children[0].angle,rotation,'the whole crop follows camera rotation');
 assert.equal(scene.g,original,'preview rendering restores the map graphics context');
}
console.log('Tile inspector shares map ground/shore/bridge pixels, preserves rotation/scenery, and retains renderer fallback.');

test('preview edge geometry includes adjoining hedges, breakwaters and seawall junctions', () => {
  const { tileInspectVisibleEdges, tileInspectNeighborSeawalls } = preview;
  const tile = { pos: { q: 0, r: 0 }, hedges: [false, true] };
  const below = { pos: { q: 0, r: 1 }, hedges: [true] };
  const right = {
    pos: { q: 1, r: 0 },
    hedges: [false, false, false, true],
    breakwaters: [false, false, false, true],
    seawalls: [false, false, false, true],
  };
  const map = new HexMap(2, 2);
  for (const cell of [tile, below, right]) map.set(cell);
  assert.deepEqual(tileInspectVisibleEdges(tile, map, 'hedges'), [true, true, false, false, false, false]);
  assert.deepEqual(tileInspectVisibleEdges(tile, map, 'breakwaters'), [true, false, false, false, false, false]);
  assert.deepEqual(tileInspectVisibleEdges(tile, undefined, 'hedges'), [false, true, false, false, false, false]);

  const segments = tileInspectNeighborSeawalls(tile, map, { x: 4, y: 8 }, 10, 20, pos => {
    const p = axialToPixel(pos, 20);
    return { x: p.x + 100, y: -p.y - 50 };
  });
  assert.equal(segments.length, 1);
  const expected = [4 + 5 * Math.sqrt(3), 13, 4 + 5 * Math.sqrt(3), 3];
  segments[0].forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < 1e-9));
});

test('preview heading uses the same orientation for the sprite and its forward offset', () => {
  const { tileInspectFacingAngle, tileInspectForwardVec } = preview;
  assert.equal(tileInspectFacingAngle(null), 180);
  assert.deepEqual(tileInspectForwardVec(0), { ux: 1, uy: 0 });
  const west = tileInspectForwardVec(3);
  assert.equal(west.ux, -1);
  assert.ok(Math.abs(west.uy) < 1e-9);
});

test('a failed tile preview restores the map graphics context', () => {
  const scene = new Scene();
  const original = { original: true };
  scene.g = original;
  scene.terrainSpriteFrameFor = () => { throw new Error('preview frame unavailable'); };
  assert.throws(() => scene.paintTileInspectPreview(new Graphics(), { terrain: 'field' }, 0, 0, 38),
    /preview frame unavailable/);
  assert.equal(scene.g, original);
});

const RotationScene = sceneMethods(['addTileInspectTilePreview', 'addTileInspectUnitPreview'], {
  ...preview, Node, UITransform, Graphics, Color, t: key => key, tileHasBridge: () => false,
  HorizontalTextAlignment: { CENTER: 0 }, VerticalTextAlignment: { CENTER: 0 },
});
function worldPoint(node, point = { x: 0, y: 0 }) {
  const a = node.angle * Math.PI / 180;
  const result = { x: node.position.x + point.x * Math.cos(a) - point.y * Math.sin(a),
    y: node.position.y + point.x * Math.sin(a) + point.y * Math.cos(a) };
  return node.parent ? worldPoint(node.parent, result) : result;
}
function near(actual, expected) {
  assert.ok(Math.abs(actual.x - expected.x) < 1e-8 && Math.abs(actual.y - expected.y) < 1e-8,
    `${JSON.stringify(actual)} should match ${JSON.stringify(expected)}`);
}
for (const rotation of [undefined, 0, 90]) {
  const scene = new RotationScene();
  scene.node = { layer: 1 };
  scene.mission = { data: { cameraRotation: rotation } };
  const renderedParents = [];
  for (const name of ['addTileInspectTerrainSprite', 'addTileInspectBridgeSurfaceSprite',
    'addTileInspectRoadSurfaceSprite', 'addTileInspectUrbanBuildingSprite',
    'addTileInspectForestSprites', 'addTileInspectHedgeSprites']) {
    scene[name] = parent => renderedParents.push(parent);
  }
  scene.paintTileInspectPreview = () => {};
  scene.usesWinterTerrainVisuals = () => false;
  scene.makeBattleModalLabel = (parent, text, x, y) => {
    const label = new Node('Caption'); label.text = text; label.setPosition(x, y); parent.addChild(label); return label;
  };
  const parent = new Node('ModalContent');
  scene.addTileInspectTilePreview(parent, { terrain: 'field', hasBuilding: false }, 50, -20, 44);
  const layout = parent.children[0];
  const view = layout.children.find(node => node.name === 'TilePreviewView');
  const art = view.children[0];
  const caption = layout.children.find(node => node.name === 'Caption');
  assert.equal(view.angle, rotation ?? 0);
  assert.equal(caption.angle, 0, 'terrain caption stays upright');
  assert.equal(caption.parent, layout, 'caption is outside the rotating artwork');
  assert.ok(renderedParents.every(node => node === art), 'terrain, roads, buildings and foliage rotate together');
  near(worldPoint(art, { x: 0, y: 24 }), { x: 50, y: -53 });
  near(worldPoint(art, { x: 10, y: 24 }), rotation === 90 ? { x: 50, y: -43 } : { x: 60, y: -53 });
  near(worldPoint(caption), { x: 50, y: -119 });

  scene.paintTileInspectUnitPreview = node => {
    const hull = new Node('Hull'); hull.angle = 180; node.addChild(hull);
    const turret = new Node('Turret'); turret.angle = 120; node.addChild(turret);
  };
  scene.addTileInspectUnitPreview(parent, {}, 50, -150, 44);
  const unitPreview = parent.children[1];
  assert.equal(unitPreview.angle, rotation ?? 0);
  assert.equal(unitPreview.children[0].angle + unitPreview.angle, 180 + (rotation ?? 0));
  assert.equal(unitPreview.children[1].angle + unitPreview.angle, 120 + (rotation ?? 0));
  near(worldPoint(unitPreview), { x: 50, y: -196 });
}
console.log('Tile inspection previews follow camera rotation while captions and centers keep their layout');

test('terrain preview paints ground, structures and overlays before scenery', () => {
  const root = new Node('Preview');
  const order = [];
  const layout = preview.mountTileInspectTerrainPreview(root, 0, 0, 90, {
    ground: () => { order.push('ground'); return true; },
    structures: () => order.push('structures'),
    overlay: (graphics, y, baked) => {
      assert.equal(graphics.node.name, 'TilePreviewOverlay');
      assert.equal(y, 24);
      assert.equal(baked, true);
      order.push('overlay');
    },
    scenery: artwork => {
      assert.equal(artwork.children[0].name, 'TilePreviewOverlay');
      order.push('scenery');
    },
  });
  assert.equal(layout.parent, root);
  assert.deepEqual(order, ['ground', 'structures', 'overlay', 'scenery']);
});
