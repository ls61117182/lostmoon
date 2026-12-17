const SCREEN_EDGE_MARGIN = 20;
const BOTTOM_CONTROL_SAFE_INSET = 64;
const HUD_MISSION_TO_TURN_GAP = 4;
export const PVP_TURN_TIMER_H = 22;
export const STATUS_PANEL_EDGE_INSET = 6;
export const HUD_MISSION_TITLE_H = 32;
export const HUD_SHIFT_FOR_MISSION = HUD_MISSION_TITLE_H + HUD_MISSION_TO_TURN_GAP;
export const BATTLE_SETTINGS_R = 24;
export const ADVANCE_BTN_W = 180;

export function battleHudOperationY(height: number): number {
  return -height * 0.5 + SCREEN_EDGE_MARGIN + BOTTOM_CONTROL_SAFE_INSET;
}

export function battleHudLayout(width: number, height: number, isPvp: boolean, maxCombatLogHeight: number) {
  const left = -width * 0.5 + SCREEN_EDGE_MARGIN;
  const right = width * 0.5 - SCREEN_EDGE_MARGIN;
  const top = height * 0.5 - SCREEN_EDGE_MARGIN;
  const bottom = -height * 0.5 + SCREEN_EDGE_MARGIN;
  const operationY = battleHudOperationY(height);
  const turnInfoY = top - HUD_SHIFT_FOR_MISSION - (isPvp ? 28 : 0);
  const settingsX = right - BATTLE_SETTINGS_R;
  const topButtonY = top - BATTLE_SETTINGS_R;
  const turnEndButtonX = settingsX - BATTLE_SETTINGS_R * 2 - 12;

  return {
    left, top, bottom, operationY,
    weatherX: left + 550,
    pvpLabelY: top - HUD_MISSION_TITLE_H - 2,
    pvpTimerY: top - PVP_TURN_TIMER_H * 0.5,
    turnInfoY, objectiveStartY: turnInfoY - 48,
    settingsX, topButtonY, turnEndButtonX,
    popupResultsX: turnEndButtonX - 112,
    statusTop: topButtonY - BATTLE_SETTINGS_R - 10,
    statusRight: width * 0.5 - STATUS_PANEL_EDGE_INSET,
    advanceButtonX: right - ADVANCE_BTN_W * 0.5,
    debugSkipX: right - 90,
    debugSkipY: operationY + 74,
    combatLogHeight: Math.min(maxCombatLogHeight, height * 0.6),
  };
}
