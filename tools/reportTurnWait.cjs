// Usage: node tools/reportTurnWait.cjs attempt1.json attempt2.json ...
// Only complete, single-speed samples are comparable. Input may be one attempt or an array.
const fs = require('node:fs');

function summarizeWaits(records) {
  const groups = new Map();
  for (const record of records) {
    for (const wait of record.waits ?? []) {
      if (wait.result !== 'ready' || wait.speed === 'mixed') continue;
      const map = record.initial.mission.multiRegion ? 'multi' : 'single';
      const key = [record.build, map, wait.speed].join('/');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(wait);
    }
  }
  return [...groups].map(([group, waits]) => {
    waits.sort((a, b) => a.elapsedMs - b.elapsedMs);
    const n = waits.length;
    const longest = waits[n - 1];
    const totals = {};
    for (const {part, startMs, endMs} of longest.spans) {
      if (part !== 'paused') totals[part] = (totals[part] ?? 0) + endMs - startMs;
    }
    const [part, ms] = Object.entries(totals).sort((a, b) => b[1] - a[1])[0] ?? ['—', 0];
    return {
      group, count: n,
      medianMs: Math.round((waits[Math.floor((n - 1) / 2)].elapsedMs + waits[Math.floor(n / 2)].elapsedMs) / 2),
      maxMs: Math.round(longest.elapsedMs), longestTurn: longest.turn,
      mainPart: part, mainPartMs: Math.round(ms),
      confirmations: waits.reduce((total, w) => total + w.confirmations, 0),
    };
  });
}

module.exports = { summarizeWaits };
if (require.main === module) {
  const records = process.argv.slice(2).map(file =>
    JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))).flat();
  const rows = summarizeWaits(records);
  if (rows.length) console.table(rows);
  else console.error('没有完整的单速回合样本。请传入开发版导出的试玩记录 JSON。');
}
