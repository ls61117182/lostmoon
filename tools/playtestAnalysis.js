'use strict';
// Shared by the offline viewer and Node. No telemetry or third-party libraries.
const PlaytestAnalysis = (() => {
  const types = ['attack', 'movement', 'misc'];
  const clocks = ['player', 'presentation', 'ai', 'paused'];
  function median(values) {
    values.sort((a, b) => a - b);
    const i = Math.floor(values.length / 2);
    return values.length % 2 ? values[i] : (values[i - 1] + values[i]) / 2;
  }
  function merge(inputs) {
    const byId = new Map(), feedback = new Map();
    for (const input of inputs) {
      const batch = Array.isArray(input) ? input : input.records ?? [input];
      if (!Array.isArray(batch)) throw Error('无法识别记录批次');
      for (const r of batch) {
        if (r?.schema !== 1 || !r.initial?.mission || !Array.isArray(r.events) || typeof r.id !== 'string') {
          throw Error('文件中存在无法识别的试玩记录');
        }
        const old = byId.get(r.id);
        if (!old || (!old.end && r.end) || (!!old.end === !!r.end && r.events.length >= old.events.length)) byId.set(r.id, r);
      }
      for (const note of input.feedback ?? []) if (typeof note.key === 'string') feedback.set(note.key, note);
    }
    return { records: [...byId.values()].sort((a, b) => a.startedAt - b.startedAt || a.id.localeCompare(b.id)),
      feedback: [...feedback.values()] };
  }

  // A mixed phase produces two pool rows, but an interview describes one turn of one attempt.
  // Keep incomplete turns in the inspector, out of both numerator and denominator.
  function reviewTurns(dice, records, notes) {
    const turns = new Map(), groups = new Map();
    for (const d of dice) {
      const key = d.id + ':turn:' + d.turn;
      if (!turns.has(key)) {
        const {build,experiment,scenario,map,stage,run,attempt,id,turn} = d;
        turns.set(key,{key,build,experiment,scenario,map,stage,run,attempt,id,turn,
          pools:[], rolls:{}, doublePayments:0, miscAdvances:0, reserveOpens:0, reserveMs:null});
      }
      turns.get(key).pools.push(d);
    }
    for (const r of records) {
      let open = null;
      for (const e of r.events) {
        const row = turns.get(r.id + ':turn:' + e.turn);
        if (!row) continue;
        if (e.kind === 'phase_roll') row.rolls[e.step] = e.details;
        if (e.kind === 'dice_spent' && e.details?.indices?.length === 2) row.doublePayments++;
        if (e.kind === 'advance' && e.step === 'misc') row.miscAdvances++;
        if (e.kind === 'reserve_open') {
          row.reserveOpens++;
          open = e;
        }
        if (open && open.turn === e.turn && (e.kind === 'reserve_cancel' ||
            (e.kind === 'phase_end' && e.details?.reservedId))) {
          const ms = e.elapsedMs - open.elapsedMs;
          if (Number.isFinite(ms) && ms >= 0) row.reserveMs = (row.reserveMs ?? 0) + ms;
          open = null;
        }
      }
    }
    const rows = [];
    for (const row of turns.values()) {
      const {pools, rolls, ...detail} = row;
      const {build,experiment,scenario,map,stage} = row;
      const source = {build,experiment,scenario,map,stage};
      const groupKey = JSON.stringify(source);
      if (!groups.has(groupKey)) groups.set(groupKey, {...source, observed:0, full:0, left:0,
        reviewed:0, blocked:0, unclear:0, voluntary:0, miscSkipped:0, miscNoAction:0,
        miscConfirmations:0, doublePayments:0, times:[]});
      const g = groups.get(groupKey);
      const mixed = pools.filter(d=>d.step === 'attack');
      const misc = pools.find(d=>d.step === 'misc' && d.type === 'misc');
      // A lost pool can leave the remaining pools internally consistent. Check against the original roll.
      const matches = (pool,pips) => Array.isArray(pips) && (pool
        ? pool.rolled + pool.carriedIn === pips.length : !pips.length);
      const full = !!misc && mixed.some(d=>d.type === 'attack')
        && ['attack','movement'].every(type=>matches(mixed.find(d=>d.type === type),rolls.attack?.[type]))
        && matches(misc,rolls.misc?.other) && pools.every(d=>d.complete && d.state !== 'unknown');
      const left = pools.reduce((n,d)=>n+d.left,0);
      const note = notes.get(row.key);
      const origin = note?.origin ?? '', reason = note?.reason ?? '';
      const goal = String(note?.goal ?? ''), alternative = String(note?.alternative ?? '');
      const hasUnreserved = pools.some(p=>p.left && p.available?.some(d=>!d.reserved));
      const supported = reason !== 'faces' || !!(goal.trim() && alternative.trim() && hasUnreserved);
      const reviewed = full && left > 0 && origin === 'player' && supported
        && ['faces','unclear','kept','stopped','finished','alternative','restricted','other'].includes(reason);
      const blocked = reviewed && reason === 'faces';
      const status = !full ? 'partial' : !left ? 'spent' : origin === 'simulation' ? 'simulation'
        : !reviewed ? 'pending' : blocked ? 'blocked' : 'reviewed';
      const miscSkipped = !!misc && misc.spent === 0 && misc.left > 0 && misc.reason === 'player_ended';
      rows.push({...detail, poolKeys:pools.map(p=>p.key), full, left, reviewed, blocked, status,
        miscSkipped, origin, reason, goal, alternative});
      g.observed++;
      if (!full) continue;
      g.full++;
      if (left) g.left++;
      if (miscSkipped) g.miscSkipped++;
      if (misc.state === 'none') {
        g.miscNoAction++;
        g.miscConfirmations += row.miscAdvances;
      }
      g.doublePayments += row.doublePayments;
      if (row.reserveMs != null) g.times.push(row.reserveMs);
      if (!reviewed) continue;
      g.reviewed++;
      if (blocked) g.blocked++;
      if (reason === 'unclear') g.unclear++;
      if (['kept','stopped','finished'].includes(reason)) g.voluntary++;
    }
    return {turns:rows, groups:[...groups.values()].map(({times,...g})=>({
      ...g, reserveWindows:times.length, reserveMedianMs:times.length ? median(times) : null,
      blockedRate:g.reviewed ? g.blocked/g.reviewed : null,
    }))};
  }

  function analyze(batch) {
    const { records, feedback } = merge([batch]);
    const notes = new Map(feedback.map(n => [n.key, n]));
    const attempts = [], dice = [], runs = new Map(), groups = new Map(), upgrades = new Map(), durations = new Map();
    const positions = new Map(), evidence = [], held = [], observations = [], invitations = [], objectives = [];
    for (const r of records) {
      const i = r.initial, c = i.campaign;
      const id = r.runId ?? r.id;
      const trial = c?.upgradeTrial?.mode ?? c?.adjacentMoveTrial;
      const name = c?.upgradeTrial?.id === 'chosen_reserve' ? '有备无患'
        : c?.upgradeTrial?.id === 'paired_refund' ? '默契车组' : '灵活调度';
      const suffix = trial === 'assigned' ? ' · ' + name + '指定' : trial === 'pool' ? ' · ' + name + '入池' : '';
      const source = { build: r.build ?? '—', experiment: (r.experiment ?? '—') + suffix,
        scenario: c?.id ?? i.mission.id, map: i.mission.multiRegion ? 'multi' : 'single', stage: c?.segment ?? 1 };
      const ref = { ...source, run: id, attempt: r.attempt ?? null, id: r.id };
      const end = r.end?.reason ?? null;
      const flags = [];
      if (!r.runId) flags.push('legacy');
      if (!end) flags.push('open');
      if (r.omittedEvents > 0) flags.push('truncated');
      if (end === 'debug_skip') flags.push('debug_skip');
      const eligible = !flags.length;
      const phases = r.events.filter(e => e.kind === 'phase_end');
      const turnSet = new Set(r.events.map(e => e.turn));
      const phaseCount = phases.filter(e => e.pools?.length).length;
      const attempt = { ...ref, start: i.reason, end, flags, eligible,
        omitted: r.omittedEvents ?? null, phases: phaseCount || null, turns: [...turnSet],
        from: i.snapshot?.turn ?? null, to: r.end?.at?.turn ?? null, timeMs: r.timeMs,
        seed: i.setupSeed ?? null, mapSeed: i.mapSeed ?? null, rng: i.rng ?? null, previousId: r.previousId };
      attempts.push(attempt);
      const area = i.mission.objective?.area;
      if (area) {
        const mains = area.second ? [area.main, area.second] : [area.main];
        const results = new Map(r.events.filter(e => e.kind === 'objective_result').map(e => [e.details?.slot, e.details]));
        [...mains, ...(area.optional ?? [])].forEach((goal, slot) => {
          const result = results.get(slot);
          if (!goal || !result) return;
          objectives.push({ ...ref, eligible, end, slot, kind: goal.kind, deadline: goal.deadline,
            mode: area.second ? area.mode ?? 'all' : 'single', main: slot < mains.length,
            completed: result.completed ?? null, expired: !!result.expired, skipped: !!result.skipped,
            offer: result.offer ?? (goal.offerTurn ? 'not_triggered' : null),
            earned: end === 'victory' && result.completed ? goal.stars ?? 0 : 0 });
        });
      }
      const offerIndex = area?.optional?.findIndex(goal=>goal.offerTurn != null) ?? -1;
      if (offerIndex >= 0) {
        const slot = offerIndex + (area.second ? 2 : 1);
        const goal = area.optional[offerIndex];
        const key = r.id + ':invitation:' + slot;
        const note = notes.get(key);
        const initial = i.snapshot?.areaProgress?.goals?.[slot];
        const events = r.events.filter(e=>e.kind === 'area_invitation' && e.details?.slot === slot);
        const choice = events.find(e=>['accepted','declined'].includes(e.details.action));
        const deferred = events.some(e=>e.details.action === 'deferred');
        const result = r.events.find(e=>e.kind === 'area_result' && e.details?.slot === slot)?.details;
        invitations.push({...ref,key,eligible,end,slot,turn:goal.offerTurn,deadline:goal.deadline,stars:goal.stars,
          views:events.filter(e=>e.details.action === 'view').length,
          inherited:initial?.offer ?? null, decision:choice?.details.action ?? null,
          status:result?.offer ?? choice?.details.action ?? (deferred ? 'deferred' : initial?.offer) ?? null,
          completed:result?.completed ?? initial?.completed ?? null, expired:result?.expired ?? initial?.expired ?? null,
          settlement:r.events.filter(e=>e.kind === 'area_settlement').map(e=>e.details.action),
          awarded:result?.awarded ?? null,
          before:note?.before ?? '', after:note?.after ?? '', reason:note?.reason ?? ''});
      }
      if (!runs.has(id)) runs.set(id, { id, scenario: source.scenario, total: c?.stages ?? (c ? null : 1), attempts: [] });
      runs.get(id).attempts.push(attempt);
      for (const event of phases) {
        for (const p of event.pools ?? []) {
          if (!types.includes(p.type)) continue;
          const key = [r.id, event.sequence, p.type].join(':');
          const observed = p.available?.length === p.left && p.available?.every(d => Array.isArray(d.actions));
          const state = p.left === 0 ? 'spent' : !observed ? 'unknown'
            : p.available.some(d => d.actions.length) ? 'available' : 'none';
          const complete = eligible && [p.rolled, p.carriedIn, p.spent, p.left, p.retained].every(v => Number.isInteger(v) && v >= 0) &&
            p.rolled + p.carriedIn === p.spent + p.left && p.retained <= p.left;
          const note = notes.get(key);
          dice.push({ ...ref, key, turn: event.turn, step: event.step, sequence: event.sequence,
            reason: event.details.reason, ...p, state, complete, feedback: note?.reason ?? null, comment: note?.comment ?? '' });
          if (!complete) continue;
          const k = JSON.stringify([source, p.type]);
          if (!groups.has(k)) groups.set(k, { ...source, type: p.type, samples: 0, rolled: 0, carriedIn: 0,
            spent: 0, left: 0, retained: 0, noActions: 0, choicesLeft: 0, unknown: 0, responses: {} });
          const g = groups.get(k);
          g.samples++;
          for (const field of ['rolled', 'carriedIn', 'spent', 'left', 'retained']) g[field] += p[field];
          if (state === 'none') g.noActions++;
          if (state === 'available') g.choicesLeft++;
          if (state === 'unknown') g.unknown++;
          if (['kept', 'stopped', 'unclear', 'unhelpful', 'other'].includes(note?.reason)) {
            g.responses[note.reason] = (g.responses[note.reason] ?? 0) + 1;
          }
        }
      }
      if (!eligible) continue;
      // Never mix a partial reload or an early exit into a full stage's timing baseline.
      if (clocks.every(k => Number.isFinite(r.timeMs?.[k]) && r.timeMs[k] >= 0)) {
        const bucket = { ...source, start: i.reason, end };
        const key = JSON.stringify(bucket);
        if (!durations.has(key)) durations.set(key, { bucket, times: [] });
        durations.get(key).times.push(r.timeMs);
      }
      const draws = r.events.filter(e => e.kind === 'upgrade_offer' || e.kind === 'upgrade_choice');
      const owned = new Set(c?.upgrades ?? []);
      for (const [index, offer] of draws.entries()) {
        if (offer.kind !== 'upgrade_offer' || offer.details.assigned) continue;
        const selection = draws[index + 1]?.kind === 'upgrade_choice' ? draws[index + 1] : null;
        const cards = [...new Set(String(offer.details.offered).split(',').map(x => x.trim()).filter(Boolean))];
        for (const [slot, name] of cards.entries()) {
          const k = JSON.stringify([source, name]);
          if (!upgrades.has(k)) upgrades.set(k, { ...source, name, shown: 0, chosen: 0, slots: {} });
          const g = upgrades.get(k);
          g.shown++;
          const chosen = selection?.details.id === name;
          if (chosen) g.chosen++;
          const position = slot + 1;
          const place = g.slots[position] ??= { shown: 0, chosen: 0 };
          place.shown++;
          if (chosen) place.chosen++;
          const isDefault = Number.isInteger(offer.details.defaultPosition) ? offer.details.defaultPosition === position : null;
          const p = JSON.stringify([source, cards.length, position, isDefault]);
          if (!positions.has(p)) positions.set(p, { ...source, cards: cards.length, position, isDefault,
            shown: 0, chosen: 0, confirmed: 0, untouched: null });
          const stat = positions.get(p);
          stat.shown++;
          if (selection) stat.confirmed++;
          if (chosen) stat.chosen++;
          if (isDefault && typeof selection?.details.tapped === 'boolean') {
            stat.untouched = (stat.untouched ?? 0) + Number(chosen && !selection.details.tapped);
          }
        }
      }
      for (const e of draws) if (e.kind === 'upgrade_choice') owned.add(e.details.id);
      if (r.upgradeEvidenceVersion !== 1) continue;
      const perAttempt = new Map();
      for (const event of r.events) {
        if (event.kind !== 'upgrade_evidence') continue;
        const { id: name, metric, opportunities, effects, critical, detail } = event.details;
        if (!owned.has(name) || ![opportunities, effects].every(v => Number.isInteger(v) && v >= 0)) continue;
        const key = JSON.stringify([name, metric]);
        if (!perAttempt.has(key)) perAttempt.set(key, { ...ref, name, metric, opportunities: 0, enabledAtRoll: null, effects: 0, first: null });
        const row = perAttempt.get(key);
        const enabledAtRoll = event.details.enabledAtRoll ?? null;
        if (Number.isInteger(enabledAtRoll)) row.enabledAtRoll = (row.enabledAtRoll ?? 0) + enabledAtRoll;
        row.opportunities += opportunities;
        row.effects += effects;
        if (effects && row.first == null) row.first = event.turn;
        observations.push({ ...ref, name, metric, turn: event.turn, sequence: event.sequence, opportunities, enabledAtRoll, effects, critical, detail });
      }
      for (const row of perAttempt.values()) {
        // A load may resume mid-phase, with no roll or retained die in this time line.
        if (['face', 'carry', 'adjacent', 'pairRefund', 'refundSpent', 'reserveSpent'].includes(row.metric)
            && row.effects > row.opportunities) row.opportunities = null;
        evidence.push(row);
      }
      for (const name of owned) {
        const key = r.id + ':upgrade:' + name;
        const rows = [...perAttempt.values()].filter(v => v.name === name);
        held.push({ ...ref, key, name, measured: !!rows.length, comment: notes.get(key)?.comment ?? '' });
      }
    }
    for (const run of runs.values()) {
      const a = run.attempts.sort((x, y) => x.attempt - y.attempt);
      const last = a[a.length - 1];
      run.gap = a.some((x, i) => x.attempt !== i + 1 || (i > 0 && x.previousId !== a[i-1].id))
        || a[0].start !== 'new';
      run.completed = !run.gap && Number.isInteger(run.total) && run.total > 0 && run.total <= a.length
        && last.stage === run.total && last.end === 'victory'
        && !a.some(x => x.end === 'debug_skip')
        && Array.from({ length: run.total }, (_, i) => i + 1).every(stage => a.some(x => x.stage === stage && x.end === 'victory'));
      run.truncated = a.some(x => x.flags.includes('truncated'));
    }
    const timings = [...durations.values()].map(({ bucket, times }) => ({
      ...bucket, samples: times.length,
      medianMs: Object.fromEntries(clocks.map(k => [k, median(times.map(t => t[k]))])),
    }));
    return { runs: [...runs.values()], attempts, groups: [...groups.values()], timings, upgrades: [...upgrades.values()],
      positions: [...positions.values()], evidence, held, observations, dice,
      invitations, objectives, relief: reviewTurns(dice,records,notes) };
  }
  return { merge, analyze };
})();
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PlaytestAnalysis;
  if (require.main === module) {
    const files = process.argv.slice(2);
    if (!files.length) throw Error('请提供单份或批量导出的试玩 JSON 文件');
    const inputs = files.map(f => JSON.parse(require('node:fs').readFileSync(f, 'utf8').replace(/^\uFEFF/, '')));
    console.log(JSON.stringify(PlaytestAnalysis.analyze(PlaytestAnalysis.merge(inputs)), null, 2));
  }
}
