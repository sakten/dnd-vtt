import type { ActionDef } from 'shared/domain';
import { BAIT_AND_SWITCH_ACTION, CELESTIAL_REVELATION_ID } from 'shared/rules';
import { t } from '../i18n';
import { conditionLabel } from '../i18n/domain';

/** Подпись выбора фичи: общие — из i18n, остальные — из словаря состояний. */
export function choiceLabel(actionId: string, option: string): string {
  if (actionId === BAIT_AND_SWITCH_ACTION) {
    return option === 'self' ? t('ui.maneuvers.toSelf') : t('ui.maneuvers.toAlly');
  }
  if (actionId !== CELESTIAL_REVELATION_ID) return conditionLabel(option);
  if (option === 'wings') return t('ui.race.revelation.wings');
  if (option === 'radiance') return t('ui.race.revelation.radiance');
  return t('ui.race.revelation.shroud');
}

/** Атаки, которым нужен бейдж «без оружия» (кулак/захват/толчок). */
export const ATTACK_BADGED = new Set(['unarmedStrike', 'grapple', 'shove']);

export const COL_MIN = 92;
export const COL_DEFAULT = 92;
export const COL_ACTIONS_MIN = 200;
export type ColKind = 'bonus' | 'split' | 'other';

/** Иконка фичи по ключу ресурса (fallback — искра). */
export function featureIconId(f: ActionDef): string {
  const k = `${f.resourceKey ?? ''} ${f.id}`.toLowerCase();
  if (k.includes('inspiration')) return 'inspiration';
  if (k.includes('channeldivinity')) return 'channel';
  if (k.includes('focus/')) return 'flurry';
  if (k.includes('wildshape')) return 'beast';
  if (k.includes('rage')) return 'rage';
  if (k.includes('surge')) return 'surge';
  if (k.includes('secondwind') || k.includes('layonhands') || k.includes('healing') || k.includes('balm')) return 'heal';
  if (k.includes('ward') || k.includes('shield') || k.includes('defense') || k.includes('defences')) return 'shield';
  if (k.includes('eye') || k.includes('omen') || k.includes('portent') || k.includes('third')) return 'eye';
  if (k.includes('dice') || k.includes('maneuver') || k.includes('metamagic')) return 'dice';
  return 'spark';
}
