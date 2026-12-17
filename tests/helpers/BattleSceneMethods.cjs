const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
// Extracted scene methods still need the real shared geometry imports.
const footprintModule = { exports: {} };
const footprintPath = path.join(__dirname, '../../assets/scripts/core/UnitFootprint.ts');
const footprintCode = ts.transpileModule(fs.readFileSync(footprintPath, 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText;
new Function('module', 'exports', footprintCode)(footprintModule, footprintModule.exports);
const Module = require('node:module');
function loadProjectTs(filename) {
  const previousTsLoader = require.extensions['.ts'];
  const previousResolve = Module._resolveFilename;
  const previousLoad = Module._load;
  try {
    Module._load = function (request, parent, isMain) {
      if (request === 'cc') {
        return {
          Color: class Color {
            constructor(r = 0, g = 0, b = 0, a = 255) {
              this.r = r; this.g = g; this.b = b; this.a = a; this.rgba = [r, g, b, a];
            }
          },
        };
      }
      return previousLoad.call(this, request, parent, isMain);
    };
    require.extensions['.ts'] = (module, modulePath) => {
      const source = fs.readFileSync(modulePath, 'utf8');
      const compiled = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
      }).outputText;
      module._compile(compiled, modulePath);
    };
    return require(filename);
  } finally {
    Module._resolveFilename = previousResolve;
    Module._load = previousLoad;
    if (previousTsLoader) require.extensions['.ts'] = previousTsLoader;
    else delete require.extensions['.ts'];
  }
}
const cameraGeometry = loadProjectTs('../../assets/scripts/view/BattlefieldCameraGeometry.ts');
const combatLogFormat = loadProjectTs('../../assets/scripts/view/BattleCombatLogFormat.ts');
const combatLogReplay = loadProjectTs('../../assets/scripts/view/BattleCombatLogReplay.ts');
const vfxRenderer = loadProjectTs('../../assets/scripts/view/BattleVfxRenderer.ts');
const diceRuleView = loadProjectTs('../../assets/scripts/view/BattleDiceRuleView.ts');
const terrainVectorDraw = loadProjectTs('../../assets/scripts/view/BattleTerrainVectorDraw.ts');
const pvpSync = loadProjectTs('../../assets/scripts/view/BattlePvpSync.ts');
const dieRenderer = loadProjectTs('../../assets/scripts/view/BattleDieRenderer.ts');
const campaignUpgradeDraw = loadProjectTs('../../assets/scripts/view/BattleCampaignUpgradeDraw.ts');
module.exports = function sceneMethods(names, globals = {}) {
  const source = fs.readFileSync(path.join(__dirname, '../../assets/scripts/view/BattleScene.ts'), 'utf8');
  const parsed = ts.createSourceFile('BattleScene.ts', source, ts.ScriptTarget.Latest, true);
  const scene = parsed.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'BattleScene');
  const methods = names.map(name => {
    const member = scene.members.find(member => member.name?.getText(parsed) === name);
    if (!member) throw new Error(`Missing scene method ${name}`);
    return member.getText(parsed);
  });
  const compiled = ts.transpileModule(`class TestScene { ${methods.join('\n')} }`, { compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS } }).outputText;
  return vm.runInNewContext(`${compiled}; TestScene`, { ...footprintModule.exports, ...cameraGeometry, ...combatLogFormat, ...combatLogReplay, ...vfxRenderer, ...diceRuleView, ...terrainVectorDraw, ...pvpSync, ...dieRenderer, ...campaignUpgradeDraw, ...globals });
};
module.exports.footprintGlobals = footprintModule.exports;
module.exports.cameraGeometry = cameraGeometry;
module.exports.combatLogFormat = combatLogFormat;
module.exports.loadProjectTs = loadProjectTs;
module.exports.combatLogReplay = combatLogReplay;
module.exports.vfxRenderer = vfxRenderer;
module.exports.diceRuleView = diceRuleView;
module.exports.terrainVectorDraw = terrainVectorDraw;
module.exports.pvpSync = pvpSync;
module.exports.dieRenderer = dieRenderer;
module.exports.campaignUpgradeDraw = campaignUpgradeDraw;
