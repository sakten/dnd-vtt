/**
 * Архетипы анимаций атак оружием и природным оружием (общие для сервера и клиента):
 * сервер помечает атаку как `weaponAttack`, клиент по архетипу выбирает визуал.
 */
export type WeaponAttackArchetype =
  | 'sword'
  | 'greatsword'
  | 'dagger'
  | 'axe'
  | 'mace'
  | 'spear'
  | 'bow'
  | 'crossbow'
  | 'thrown'
  | 'whip'
  | 'unarmed'
  | 'bite'
  | 'claw'
  | 'sting'
  | 'slam';

export interface WeaponArchetypeInput {
  weaponKey?: string;
  name?: string;
  damageType?: string;
  kind?: string;
  ranged?: boolean;
}

const BITE_RE = /bite|fang|jaw|beak|mandible|укус|пасть|клык|клюв|жвал/i;
const CLAW_RE = /claw|talon|rend|pincer|раздир|когт|клешн/i;
const STING_RE = /sting|stinger|жало/i;
const SLAM_RE = /slam|tail|hoof|horn|crush|tentacle|constrict|хвост|рог|копыт|давк|щупальц|сокруш/i;
const UNARMED_RE = /unarmed|безоруж|fist|кулак|punch|удар рукой/i;

const NATURAL_RE = new RegExp(
  [BITE_RE, CLAW_RE, STING_RE, SLAM_RE, UNARMED_RE].map((r) => r.source).join('|'),
  'i'
);

/** Является ли атака ударом оружием/природным оружием (а не заклинательным лучом/снарядом). */
export function isWeaponStrikeAttack(input: {
  name?: string;
  weaponKey?: string;
  kind?: string;
  damageType?: string;
}): boolean {
  if (input.weaponKey || input.kind === 'unarmed') return true;
  if (input.name && NATURAL_RE.test(input.name)) return true;
  return (
    input.damageType === 'slashing' ||
    input.damageType === 'piercing' ||
    input.damageType === 'bludgeoning'
  );
}

/** Архетип анимации по атаке/оружию (ключи справочника + природные способности). */
export function weaponArchetypeFor(input: WeaponArchetypeInput): WeaponAttackArchetype {
  const raw = `${input.weaponKey ?? ''} ${input.name ?? ''}`.toLowerCase();
  if (input.kind === 'unarmed' || UNARMED_RE.test(raw)) return 'unarmed';
  if (BITE_RE.test(raw)) return 'bite';
  if (CLAW_RE.test(raw)) return 'claw';
  if (STING_RE.test(raw)) return 'sting';
  if (SLAM_RE.test(raw)) return 'slam';
  if (/crossbow|арбалет/.test(raw)) return 'crossbow';
  if (/shortbow|longbow|\bbow\b|лук(?!о)/.test(raw)) return 'bow';
  if (/greatsword|great sword|zweihander|flamberge|двуручн.*меч/.test(raw)) return 'greatsword';
  if (/longsword|shortsword|rapier|scimitar|sabre|katana|sword|меч|рапир|ятаган|сабл|шпаг|палаш/.test(raw)) {
    return 'sword';
  }
  if (/dagger|knife|kukri|dirk|stiletto|кинжал|нож|стилет/.test(raw)) return 'dagger';
  if (/battleaxe|greataxe|handaxe|hatchet|axe|топор|секир/.test(raw)) return 'axe';
  if (/mace|club|hammer|maul|flail|morningstar|quarterstaff|staff|cudgel|булав|молот|палиц|дубин|посох/.test(raw)) {
    return 'mace';
  }
  if (/spear|pike|halberd|glaive|lance|trident|partisan|копь|рогатин|трезуб|алебард|глеф/.test(raw)) {
    return 'spear';
  }
  if (/whip|хлыст|кнут/.test(raw)) return 'whip';
  if (
    /dart|javelin|thrown|sling|дротик|метательн|пращ/.test(raw) ||
    (input.ranged && /handaxe|dagger|spear|trident|light hammer|net/.test(raw))
  ) {
    return 'thrown';
  }
  if (input.ranged) return input.damageType === 'piercing' ? 'bow' : 'thrown';
  switch (input.damageType) {
    case 'slashing':
      return 'sword';
    case 'piercing':
      return 'dagger';
    case 'bludgeoning':
      return 'mace';
    default:
      return 'sword';
  }
}
