import { Color, type Label, type Node } from 'cc';
import { t, type LangCode } from '../core/Lang';
import { createVolumeSlider } from './VolumeSlider';

const LANGUAGE_IDLE_COLOR = new Color(59, 64, 54, 235);
const LANGUAGE_ACTIVE_COLOR = new Color(145, 95, 44, 245);
const EXIT_COLOR = new Color(134, 49, 42, 245);

interface SettingsPanelOptions {
  bgmVolume: number;
  sfxVolume: number;
  lang: LangCode;
  fastAI?: boolean;
  onSpeedChange: (fast: boolean) => void;
  textColor: Color;
  thumbOutline: Color;
  makeLabel: (parent: Node, text: string, x: number, y: number, width: number,
    height: number, fontSize: number, color: Color) => Label;
  makeButton: (parent: Node, x: number, y: number, width: number,
    height: number, color: Color, onClick: () => void) => { node: Node; redraw: (color: Color, opts?: { border?: boolean }) => void };
  mirrorLabel: (label: Label, onClick: () => void) => void;
  onVolumeChange: (channel: 'bgm' | 'sfx', volume: number) => void;
  onLanguageChange: (lang: LangCode) => void;
  onExit: () => void;
}

export function mountBattleSettings(panel: Node, contentY: number, panelWidth: number, options: SettingsPanelOptions): void {
  const { makeLabel, makeButton, mirrorLabel, textColor } = options;
  const labelX = -panelWidth / 2 + 80;

  const addVolumeRow = (channel: 'bgm' | 'sfx', titleKey: string, y: number, initial: number) => {
    makeLabel(panel, t(titleKey), labelX, y, 100, 28, 20, textColor);
    createVolumeSlider(panel, 40, y, 220, initial, options.thumbOutline, volume => {
      options.onVolumeChange(channel, volume);
      valueLabel.string = `${volume}%`;
    });
    const valueLabel = makeLabel(panel, `${initial}%`, 200, y, 60, 28, 20, textColor);
  };
  addVolumeRow('bgm', 'menu.settings.bgmVolume', contentY - 28, options.bgmVolume);
  addVolumeRow('sfx', 'menu.settings.sfxVolume', contentY - 88, options.sfxVolume);

  const langY = contentY - 152;
  makeLabel(panel, t('menu.settings.lang'), labelX, langY, 80, 28, 20, textColor);
  const addLangButton = (lang: LangCode, titleKey: string, x: number) => {
    const selected = lang === options.lang;
    const onClick = () => options.onLanguageChange(lang);
    const button = makeButton(panel, x, langY, 100, 40, LANGUAGE_IDLE_COLOR, onClick);
    const label = makeLabel(button.node, t(titleKey), 0, 0, 100, 40, 18, textColor);
    mirrorLabel(label, onClick);
    button.redraw(selected ? LANGUAGE_ACTIVE_COLOR : LANGUAGE_IDLE_COLOR, { border: selected });
  };
  addLangButton('zh', 'menu.settings.langZh', 10);
  addLangButton('en', 'menu.settings.langEn', 130);

  const showSpeed = options.fastAI !== undefined;
  if (showSpeed) {
    const y = contentY - 212;
    makeLabel(panel, t('battle.settings.aiSpeed'), labelX, y, 128, 28, 20, textColor);
    const buttons = [false, true].map((fast, index) => {
      const select = () => { options.onSpeedChange(fast); highlight(fast); };
      const button = makeButton(panel, 10 + index * 120, y, 100, 40, LANGUAGE_IDLE_COLOR, select);
      const label = makeLabel(button.node, t(fast ? 'battle.settings.fast' : 'battle.settings.normal'),
        0, 0, 100, 40, 18, textColor);
      mirrorLabel(label, select);
      return button;
    });
    const highlight = (fast: boolean) => buttons.forEach((button, index) => {
      const selected = (index === 1) === fast;
      button.redraw(selected ? LANGUAGE_ACTIVE_COLOR : LANGUAGE_IDLE_COLOR, { border: selected });
    });
    highlight(options.fastAI);
  }
  const exit = makeButton(panel, 0, contentY - (showSpeed ? 288 : 216), 200, 44, EXIT_COLOR, options.onExit);
  const exitLabel = makeLabel(exit.node, t('battle.settings.exit'), 0, 0, 200, 44, 20, textColor);
  mirrorLabel(exitLabel, options.onExit);
}
