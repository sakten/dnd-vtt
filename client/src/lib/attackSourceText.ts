import type { AttackSource } from 'shared/domain';
import { t } from '../i18n';
import { conditionLabel } from '../i18n/domain';

/** Текст источника adv/dis для колонок «+»/«−» и метки броска. */
export function attackSourceLabel(source: AttackSource): string {
  switch (source.kind) {
    case 'condition':
      return conditionLabel(source.key ?? 'custom');
    case 'effect':
      return source.name ?? t('ui.attackSources.effect');
    case 'range':
      return t(source.key === 'long' ? 'roll.long' : 'roll.adjacent');
    case 'unseen':
      return t(source.key === 'attacker' ? 'ui.attackSources.unseenAttacker' : 'ui.attackSources.unseenTarget');
    case 'weapon':
      return t('ui.attackSources.heavy');
    case 'rule':
      if (source.key === 'shadowBlade') return t('ui.attackSources.shadowBlade');
      if (source.key === 'highGround') return t('ui.attackSources.highGround');
      if (source.key === 'lowGround') return t('ui.attackSources.lowGround');
      return t('ui.attackSources.surrounded');
    default:
      return t('ui.attackSources.explicit');
  }
}
