import { Color, Graphics, HorizontalTextAlignment, Label, Node } from 'cc';
import { getLang, t } from '../core/Lang';
import type { ObjHudLine } from '../core/MissionObjectiveHud';
import { reportHighlights, reportPage, type ReportEntry, type ReportFilter, type ReportPoint } from '../core/TurnReport';
import { bindBattleModalButtonLabel, createBattleModalLabel, createBattleRectButton } from './BattleModalControls';
import { MILITARY_UI as ui } from './MilitaryUI';

type ObjectiveText = (row: ObjHudLine) => string;
const accent = new Color(232, 190, 115);
const negative = new Color(244, 145, 125);
const positive = new Color(164, 215, 164);

function describe(e: ReportEntry, objective: ObjectiveText): string {
  switch (e.type) {
    case 'mission': return objective(e.row) + (e.row.template.key === 'usCasualties' ? '' : ' · ' + t('report.' + e.row.state));
    case 'crew': {
      const name = e.memberName?.[getLang()];
      return t(e.alive ? 'report.back' : 'report.lost', { role: (name ? name + ' · ' : '') + t('crew.role.' + e.slot) });
    }
    case 'status': {
      const value = e.field === 'fireLevel' ? String(e.value) : e.field === 'mobility'
        ? t(e.value ? 'status.val.paralyzed' : 'status.val.normal') : t(e.value ? 'status.val.damaged' : 'status.val.intact');
      return t('status.row.' + e.field) + ' · ' + value;
    }
    case 'upgrade': return t('report.' + e.effect, { n: e.value ?? 0, next: (e.value ?? 0) + 1, name: e.nameKey ? t(e.nameKey) : '' });
    case 'player': case 'ally': return t('report.kill', { unit: t('unit.name.' + e.kind) });
  }
}

function label(parent: Node, text: string, x: number, y: number, w: number, h: number, size: number, color: Color) {
  const l = createBattleModalLabel(parent, text, x, y, w, h, size, color);
  l.overflow = Label.Overflow.SHRINK;
  l.enableWrapText = false;
  return l;
}

function button(parent: Node, text: string, x: number, y: number, w: number, click: () => void, selected = false) {
  const b = createBattleRectButton(parent, x, y, w, 36, selected ? ui.selected : ui.button, click);
  const l = label(b.node, text, 0, 0, w - 8, 32, 17, selected ? accent : ui.text);
  bindBattleModalButtonLabel(l, click);
}

export function createReportStrip(panel: Node, open: () => void) {
  const b = createBattleRectButton(panel, 146, 0, 276, 48, ui.button, open);
  b.node.name = 'TurnReport';
  const headline = label(b.node, '', 0, 0, 262, 24, 17, accent);
  const detail = label(b.node, '', 0, -10, 262, 23, 16, ui.text);
  bindBattleModalButtonLabel(headline, open);
  bindBattleModalButtonLabel(detail, open);
  return {
    node: b.node,
    show(entries: readonly ReportEntry[], turn: number, objective: ObjectiveText) {
      const changes = reportHighlights(entries, turn);
      const first = changes[0];
      headline.node.setPosition(0, first ? 11 : 0);
      headline.string = first ? [t('report.turn', { n: turn }), t('report.title'),
        ...(changes.length > 1 ? [t('report.more', { n: changes.length - 1 })] : [])].join('   ·   ') + '   ›' : t('report.open');
      detail.node.active = !!first;
      detail.string = first ? describe(first, objective) : '';
    },
  };
}

export function mountTurnReport(panel: Node, entries: readonly ReportEntry[], lastTurn: number, initial: number,
    objective: ObjectiveText, canLocate: (p: ReportPoint) => boolean, locate: (p: ReportPoint) => void) {
  let turn = initial, filter: ReportFilter = 'all', page = 0;
  const filters: ReportFilter[] = ['all', 'mission', 'crew', 'status', 'upgrade', 'player', 'ally'];
  let body: Node;
  const render = () => {
    if (body) { body.active = false; body.destroy(); }
    body = new Node('ReportPage');
    body.layer = panel.layer;
    panel.addChild(body);
    const selectTurn = (n: number) => { turn = n; page = 0; render(); };
    if (turn > 1) button(body, t('report.previous'), -148, 175, 122, () => selectTurn(turn - 1));
    if (turn < lastTurn) button(body, t('report.next'), 148, 175, 122, () => selectTurn(turn + 1));
    label(body, t('report.turn', { n: turn }), 0, 175, 155, 34, 22, ui.text);
    filters.forEach((f, i) => button(body, t('report.' + f), (i - 3) * 109, 123, 103,
      () => { filter = f; page = 0; render(); }, f === filter));
    const rows = reportPage(entries, turn, filter);
    const pages = Math.max(1, Math.ceil(rows.length / 5));
    if (!rows.length) label(body, t(filter === 'all' ? 'report.quiet' : 'report.empty'), 0, -42, 620, 42, 20, ui.muted);
    const lines = body.addComponent(Graphics);
    lines.lineWidth = 1;
    lines.strokeColor = ui.border;
    rows.slice(page * 5, page * 5 + 5).forEach((e, i) => {
      const y = 63 - i * 60;
      const color = e.type === 'crew' ? (e.alive ? positive : negative) : e.type === 'mission' ? accent : ui.text;
      label(body, t('report.' + e.type), -322, y, 110, 34, 18, color);
      const text = label(body, describe(e, objective), -3, y + 10, 500, 28, 19, ui.text);
      const source = t('report.source.' + e.source) + (e.causeKey ? ' · ' + t(e.causeKey) : '')
        + (e.point ? '    (' + e.point.q + ', ' + e.point.r + ')' : '');
      const meta = label(body, source, -3, y - 13, 500, 21, 15, ui.muted);
      text.horizontalAlign = meta.horizontalAlign = HorizontalTextAlignment.LEFT;
      const p = e.point;
      if (p && canLocate(p)) button(body, t('report.locate'), 323, y, 95, () => locate(p));
      lines.moveTo(-372, y - 30); lines.lineTo(372, y - 30);
    });
    lines.stroke();
    if (page > 0) button(body, '‹', -110, -235, 64, () => { page--; render(); });
    if (page + 1 < pages) button(body, '›', 110, -235, 64, () => { page++; render(); });
    label(body, (page + 1) + ' / ' + pages, 0, -235, 130, 32, 17, ui.muted);
  };
  render();
}
