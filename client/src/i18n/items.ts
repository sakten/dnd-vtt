import type { ItemDef } from 'shared/domain';
import { CUSTOM_ITEM_DESCRIPTION_MAX, CUSTOM_ITEM_PREFIX, isLegacyCustomItemDescription } from 'shared/rules';
import { potionGeneratedDescription, potionGeneratedParts } from '../lib/potionDescription';
import { getLocale } from './index';

interface ItemText {
  name: string;
  description: string;
}

/** Русские названия и описания стартового каталога предметов (EN — из снимка 5e.tools). */
const RU: Record<string, ItemText> = {
  'XDMG:Cloak of Protection': {
    name: 'Плащ защиты',
    description: 'Пока вы носите этот плащ, вы получаете бонус +1 к КЗ и спасброскам.',
  },
  'XDMG:Ring of Protection': {
    name: 'Кольцо защиты',
    description: 'Пока вы носите это кольцо, вы получаете бонус +1 к КЗ и спасброскам.',
  },
  'XDMG:Stone of Good Luck': {
    name: 'Камень удачи',
    description: 'Пока этот отполированный агат находится при вас, вы получаете бонус +1 к проверкам характеристик и спасброскам.',
  },
  'XDMG:Boots of Elvenkind': {
    name: 'Сапоги эльфов',
    description: 'Пока вы носите эти сапоги, ваши шаги бесшумны, а проверки Ловкости (Скрытность) совершаются с преимуществом.',
  },
  'XDMG:Eyes of the Eagle': {
    name: 'Глаза орла',
    description: 'Пока вы носите эти хрустальные линзы, проверки Мудрости (Восприятие), основанные на зрении, совершаются с преимуществом.',
  },
  'XDMG:Periapt of Proof against Poison': {
    name: 'Периапт защиты от яда',
    description: 'Пока вы его носите, вы обладаете иммунитетом к состоянию «Отравлен» и урону ядом.',
  },
  'XDMG:Mantle of Spell Resistance': {
    name: 'Мантия сопротивления заклинаниям',
    description: 'Пока вы носите эту мантию, спасброски против заклинаний совершаются с преимуществом.',
  },
  'XDMG:Ring of Fire Resistance': {
    name: 'Кольцо сопротивления огню',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением урону огнём.',
  },
  'XDMG:Ring of Cold Resistance': {
    name: 'Кольцо сопротивления холоду',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением урону холодом.',
  },
  'XDMG:Ring of Lightning Resistance': {
    name: 'Кольцо сопротивления молнии',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением урону молнией.',
  },
  'XDMG:Ring of Acid Resistance': {
    name: 'Кольцо сопротивления кислоте',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением урону кислотой.',
  },
  'XDMG:Ring of Thunder Resistance': {
    name: 'Кольцо сопротивления грому',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением урону громом.',
  },
  'XDMG:Ring of Psychic Resistance': {
    name: 'Кольцо сопротивления психике',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением психическому урону.',
  },
  'XDMG:Ring of Necrotic Resistance': {
    name: 'Кольцо сопротивления некротике',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением некротическому урону.',
  },
  'XDMG:Ring of Radiant Resistance': {
    name: 'Кольцо сопротивления излучению',
    description: 'Пока вы носите это кольцо, вы обладаете сопротивлением урону излучением.',
  },
  'XDMG:Headband of Intellect': {
    name: 'Повязка интеллекта',
    description: 'Пока вы носите эту повязку, ваш Интеллект равен 19, если он не был выше без неё.',
  },
  'XDMG:Amulet of Health': {
    name: 'Амулет здоровья',
    description: 'Пока вы носите этот амулет, ваше Телосложение равно 19, если оно не было выше без него.',
  },
  'XDMG:Gauntlets of Ogre Power': {
    name: 'Перчатки силы огров',
    description: 'Пока вы носите эти перчатки, ваша Сила равна 19, если она не была выше без них.',
  },
  'XDMG:Belt of Hill Giant Strength': {
    name: 'Пояс силы холмового великана',
    description: 'Пока вы носите этот пояс, ваша Сила равна 21, если она не была выше без него.',
  },
  'XDMG:Goggles of Night': {
    name: 'Очки ночного зрения',
    description:
      'Пока вы носите эти тёмные линзы, у вас есть тёмное зрение в пределах 60 футов. Если у вас уже есть тёмное зрение, его дальность увеличивается на 60 футов.',
  },
  'XDMG:Wand of Magic Missiles': {
    name: 'Жезл волшебных стрел',
    description:
      'Жезл имеет 7 зарядов. Пока вы его держите, можете потратить до 3 зарядов, чтобы наложить «Волшебную стрелу» (1 заряд — 1-й круг; каждый дополнительный заряд повышает круг на 1). Восстанавливает 1к6+1 зарядов на рассвете.',
  },
  'XDMG:Wand of Web': {
    name: 'Жезл паутины',
    description:
      'Жезл имеет 7 зарядов. Пока вы его держите, можете потратить 1 заряд, чтобы наложить «Паутину» (СЛ 13). Восстанавливает 1к6+1 зарядов на рассвете.',
  },
  'XDMG:Wand of Fireballs': {
    name: 'Жезл огненных шаров',
    description:
      'Жезл имеет 7 зарядов. Пока вы его держите, можете потратить до 3 зарядов, чтобы наложить «Огненный шар» (СЛ 15; 1 заряд — 3-й круг, каждый дополнительный заряд повышает круг на 1). Восстанавливает 1к6+1 зарядов на рассвете.',
  },
  'XDMG:Ring of Animal Influence': {
    name: 'Кольцо влияния на животных',
    description:
      'Кольцо имеет 3 заряда. Пока вы его носите, можете потратить 1 заряд, чтобы наложить «Дружбу с животными», «Испуг» (только звери) или «Разговор с животными» (СЛ 13). Восстанавливает 1к3 заряда на рассвете.',
  },
  'XDMG:Ring of Invisibility': {
    name: 'Кольцо невидимости',
    description:
      'Пока вы носите это кольцо, вы можете действием стать невидимым. Невидимость сохраняется, пока кольцо надето или пока вы бонусным действием не станете видимым.',
  },
  'XDMG:Potion of Healing': {
    name: 'Зелье лечения',
    description:
      'Бонусным действием вы выпиваете зелье и восстанавливаете 2к4 + 2 хитов. Красная жидкость искрится при взбалтывании.',
  },
  'XDMG:Potion of Greater Healing': {
    name: 'Большое зелье лечения',
    description: 'Выпив это зелье, вы восстанавливаете 4к4 + 4 хитов. Красная жидкость искрится при взбалтывании.',
  },
  'XDMG:Potion of Superior Healing': {
    name: 'Превосходное зелье лечения',
    description: 'Выпив это зелье, вы восстанавливаете 8к4 + 8 хитов. Красная жидкость искрится при взбалтывании.',
  },
  'XDMG:Potion of Supreme Healing': {
    name: 'Высшее зелье лечения',
    description: 'Выпив это зелье, вы восстанавливаете 10к4 + 20 хитов. Красная жидкость искрится при взбалтывании.',
  },
  'XDMG:Potion of Acid Resistance': {
    name: 'Зелье сопротивления кислоте',
    description: 'Выпив это зелье, вы получаете сопротивление урону кислотой на 1 час.',
  },
  'XDMG:Potion of Cold Resistance': {
    name: 'Зелье сопротивления холоду',
    description: 'Выпив это зелье, вы получаете сопротивление урону холодом на 1 час.',
  },
  'XDMG:Potion of Fire Resistance': {
    name: 'Зелье сопротивления огню',
    description: 'Выпив это зелье, вы получаете сопротивление урону огнём на 1 час.',
  },
  'XDMG:Potion of Force Resistance': {
    name: 'Зелье сопротивления силовому полю',
    description: 'Выпив это зелье, вы получаете сопротивление урону силовым полем на 1 час.',
  },
  'XDMG:Potion of Lightning Resistance': {
    name: 'Зелье сопротивления молнии',
    description: 'Выпив это зелье, вы получаете сопротивление урону молнией на 1 час.',
  },
  'XDMG:Potion of Necrotic Resistance': {
    name: 'Зелье сопротивления некротике',
    description: 'Выпив это зелье, вы получаете сопротивление некротическому урону на 1 час.',
  },
  'XDMG:Potion of Poison Resistance': {
    name: 'Зелье сопротивления яду',
    description: 'Выпив это зелье, вы получаете сопротивление урону ядом на 1 час.',
  },
  'XDMG:Potion of Psychic Resistance': {
    name: 'Зелье сопротивления психике',
    description: 'Выпив это зелье, вы получаете сопротивление психическому урону на 1 час.',
  },
  'XDMG:Potion of Radiant Resistance': {
    name: 'Зелье сопротивления излучению',
    description: 'Выпив это зелье, вы получаете сопротивление урону излучением на 1 час.',
  },
  'XDMG:Potion of Thunder Resistance': {
    name: 'Зелье сопротивления грому',
    description: 'Выпив это зелье, вы получаете сопротивление урону громом на 1 час.',
  },
  'XDMG:Potion of Hill Giant Strength': {
    name: 'Зелье силы холмового великана',
    description:
      'Когда вы выпиваете это зелье, ваша Сила становится равной 21 на 1 час. Зелье не действует, если ваша Сила уже равна этому значению или выше.',
  },
  'XDMG:Potion of Frost Giant Strength': {
    name: 'Зелье силы ледяного великана',
    description:
      'Когда вы выпиваете это зелье, ваша Сила становится равной 23 на 1 час. Зелье не действует, если ваша Сила уже равна этому значению или выше.',
  },
  'XDMG:Potion of Stone Giant Strength': {
    name: 'Зелье силы каменного великана',
    description:
      'Когда вы выпиваете это зелье, ваша Сила становится равной 23 на 1 час. Зелье не действует, если ваша Сила уже равна этому значению или выше.',
  },
  'XDMG:Potion of Fire Giant Strength': {
    name: 'Зелье силы огненного великана',
    description:
      'Когда вы выпиваете это зелье, ваша Сила становится равной 25 на 1 час. Зелье не действует, если ваша Сила уже равна этому значению или выше.',
  },
  'XDMG:Potion of Cloud Giant Strength': {
    name: 'Зелье силы облачного великана',
    description:
      'Когда вы выпиваете это зелье, ваша Сила становится равной 27 на 1 час. Зелье не действует, если ваша Сила уже равна этому значению или выше.',
  },
  'XDMG:Potion of Storm Giant Strength': {
    name: 'Зелье силы грозового великана',
    description:
      'Когда вы выпиваете это зелье, ваша Сила становится равной 29 на 1 час. Зелье не действует, если ваша Сила уже равна этому значению или выше.',
  },
  'XDMG:Potion of Speed': {
    name: 'Зелье скорости',
    description:
      'Когда вы выпиваете это зелье, вы получаете эффект заклинания «Ускорение» на 1 минуту (концентрация не требуется) без вялости, обычно наступающей по окончании эффекта.',
  },
  'XDMG:Potion of Flying': {
    name: 'Зелье полёта',
    description:
      'Когда вы выпиваете это зелье, вы получаете скорость полёта 60 футов на 1 час. Если вы находитесь в воздухе, когда зелье перестаёт действовать, вы падаете, если у вас нет других способов держаться в воздухе.',
  },
  'XDMG:Potion of Greater Invisibility': {
    name: 'Зелье улучшенной невидимости',
    description:
      'Сосуд зелья выглядит пустым, но на ощупь кажется, будто в нём есть жидкость. Когда вы выпиваете зелье, вы получаете состояние «Невидимый» на 1 час.',
  },
  'XDMG:Potion of Invisibility': {
    name: 'Зелье невидимости',
    description:
      'Сосуд зелья выглядит пустым, но на ощупь кажется, будто в нём есть жидкость. Когда вы выпиваете зелье, вы получаете состояние «Невидимый» на 1 час. Эффект заканчивается раньше, если вы совершаете бросок атаки, наносите урон или накладываете заклинание.',
  },
  'XDMG:Potion of Heroism': {
    name: 'Зелье героизма',
    description:
      'Когда вы выпиваете это зелье, вы получаете 10 временных хитов, которые держатся 1 час. В течение того же времени на вас действует эффект заклинания «Благословение» (концентрация не требуется).',
  },
  'XDMG:Potion of Invulnerability': {
    name: 'Зелье неуязвимости',
    description: 'В течение 1 минуты после выпивания этого зелья вы обладаете сопротивлением всем видам урона.',
  },
  'XDMG:Potion of Pugilism': {
    name: 'Зелье кулачного боя',
    description:
      'После выпивания этого зелья каждый ваш безоружный удар наносит дополнительно 1к6 урона силовым полем при попадании. Эффект длится 10 минут.',
  },
  'XDMG:Potion of Fire Breath': {
    name: 'Зелье огненного дыхания',
    description:
      'После выпивания этого зелья вы можете бонусным действием выдохнуть огонь в цель в пределах 30 футов от себя. Цель совершает спасбросок Ловкости СЛ 13, получая 4к6 урона огнём при провале или половину при успехе. Эффект заканчивается после трёх выдохов или через 1 час.',
  },
  'XDMG:Fragmentation Grenade': {
    name: 'Осколочная граната',
    description:
      'Действием бросьте гранату в точку до 60 фт. Она взрывается в сфере радиусом 20 фт: каждое существо в области делает спасбросок Ловкости СЛ 15, получая 5к6 колющего урона при провале или половину при успехе.',
  },
  'XDMG:Smoke Grenade': {
    name: 'Дымовая граната',
    description:
      'Действием бросьте гранату в точку до 60 фт. В сфере радиусом 20 фт на 1 минуту возникает густой дым: область сильно заслонена. Сильный ветер развеивает дым.',
  },
};

export function itemDisplayName(item: Pick<ItemDef, 'key' | 'name'>): string {
  return getLocale() === 'ru' ? RU[item.key]?.name ?? item.name : item.name;
}

export function itemDisplayDescription(item: ItemDef, opts: { omitHeaderName?: boolean } = {}): string {
  if (item.key.startsWith(CUSTOM_ITEM_PREFIX) && item.use) {
    const dm = isLegacyCustomItemDescription(item.description, item.name) ? '' : item.description.trim();
    const generated = potionGeneratedDescription(item, { includeName: opts.omitHeaderName !== true });
    return (dm ? `${dm}\n\n${generated}` : generated).slice(0, CUSTOM_ITEM_DESCRIPTION_MAX);
  }
  return getLocale() === 'ru' ? RU[item.key]?.description ?? item.description : item.description;
}

export interface CustomPotionDisplayParts {
  dm: string;
  header: string[];
  body: string[];
}

/** Структурированное описание кастомного зелья для визуального выделения шапки. */
export function customPotionDisplayParts(
  item: ItemDef,
  opts: { omitHeaderName?: boolean } = {}
): CustomPotionDisplayParts | undefined {
  if (!item.key.startsWith(CUSTOM_ITEM_PREFIX) || !item.use) return undefined;
  const dm = isLegacyCustomItemDescription(item.description, item.name) ? '' : item.description.trim();
  const parts = potionGeneratedParts(item, { includeName: opts.omitHeaderName !== true });
  const combined = [dm, parts.header.join('\n'), parts.body.join('\n')].filter(Boolean).join('\n\n');
  if (combined.length > CUSTOM_ITEM_DESCRIPTION_MAX) return undefined;
  return { dm, ...parts };
}
