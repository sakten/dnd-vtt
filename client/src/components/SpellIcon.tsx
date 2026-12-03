import { useEffect, useState } from 'react';
import { type Spell } from 'shared/domain';
import { CUSTOM_SPELL_PREFIX, spellAutomated, spellByDesign } from 'shared/rules';
import { t } from '../i18n';
import { loadSpellIcons, spellIconsSync } from '../lib/spellIcons';
import { spellVisual } from '../lib/spellIcon';

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

function LevelBadge({ numeral, accent }: { numeral: string; accent: string }) {
  return (
    <g>
      <circle cx="53" cy="11" r="7.6" fill="#0b0f14" opacity="0.82" />
      <circle cx="53" cy="11" r="7.6" fill="none" stroke={accent} strokeWidth="1.2" opacity="0.9" />
      {numeral && (
        <text
          x="53"
          y="14.7"
          textAnchor="middle"
          fontFamily="system-ui, sans-serif"
          fontSize="9"
          fontWeight="700"
          fill={accent}
        >
          {numeral}
        </text>
      )}
    </g>
  );
}

/**
 * Иконка заклинания: детальная рисованная (если есть) либо штриховая заглушка,
 * плюс бейдж круга в правом верхнем углу (фокусы — пустой бейдж).
 */
export default function SpellIcon({ spell, className }: { spell: Spell; className?: string }) {
  const [icons, setIcons] = useState(spellIconsSync);
  useEffect(() => {
    let alive = true;
    loadSpellIcons().then((map) => {
      if (alive) setIcons(map);
    });
    return () => {
      alive = false;
    };
  }, []);

  const key = spell.name.toLowerCase();
  const { accent } = spellVisual(spell);
  const numeral = ROMAN[spell.level] ?? '';
  const detailed = icons?.[key];

  return (
    <svg className={className} viewBox="3 3 58 58" fill="none" aria-hidden="true">
      {detailed ? (
        detailed
      ) : (
        <g
          transform="translate(7 6) scale(2)"
          fill="none"
          stroke={accent}
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
        </g>
      )}
      <LevelBadge numeral={numeral} accent={accent} />
      {spell.key.startsWith(CUSTOM_SPELL_PREFIX) && (
        <g>
          <title>{t('ui.spellIcon.custom')}</title>
          <circle cx="53" cy="53" r="7.4" fill="#0b0f14" opacity="0.82" />
          <circle cx="53" cy="53" r="6" fill="none" stroke={accent} strokeWidth="1.2" opacity="0.9" />
          <text
            x="53"
            y="56.6"
            textAnchor="middle"
            fontFamily="system-ui, sans-serif"
            fontSize="10"
            fontWeight="700"
            fill={accent}
          >
            +
          </text>
        </g>
      )}
      {!spellAutomated(spell) && !spellByDesign(spell) && (
        <g>
          <title>{t('ui.spellIcon.notImplemented')}</title>
          <circle cx="11" cy="11" r="7.4" fill="#0b0f14" opacity="0.82" />
          <circle cx="11" cy="11" r="6" fill="#ff4d4f" />
        </g>
      )}
    </svg>
  );
}
