import type { ConnCtx } from './context';

/** Коды серверных ошибок; текст рендерит клиент по коду (i18n). */
export type ErrorCode =
  | 'reactionPending'
  | 'reactionSpent'
  | 'incapacitated'
  | 'spellsBlocked'
  | 'silenced'
  | 'immobile'
  | 'notYourTurn'
  | 'actionSpent'
  | 'noActions'
  | 'noMovement'
  | 'swapNoSpace'
  | 'featureInactive'
  | 'noWeapon'
  | 'noHeldWeapon'
  | 'weaponUnusable'
  | 'noClubOrStaff'
  | 'legendaryOnly'
  | 'legendarySlotOnly'
  | 'noLegendary'
  | 'recharging'
  | 'spellNotPrepared'
  | 'spellNotFound'
  | 'spellNotInStatblock'
  | 'familiarNoAttack'
  | 'noFamiliar'
  | 'familiarTooFar'
  | 'summonNoPact'
  | 'summonNoForm'
  | 'summonNoSpace'
  | 'teleportNoSpace'
  | 'passengerTooLarge'
  | 'nameTaken'
  | 'shapeNoAbility'
  | 'shapeNoForm'
  | 'shapeNoUse'
  | 'shapeNoSpace'
  | 'tokenNoSpace'
  | 'shapePolymorph'
  | 'shapeCrTooHigh'
  | 'shapeInForm'
  | 'shapeNoRevert'
  | 'spellSelfOnly'
  | 'spellLongCast'
  | 'strikeNotCharged'
  | 'noAreaPoint'
  | 'noClearPath'
  | 'wallPathBad'
  | 'wallImmune'
  | 'outOfRange'
  | 'noSlot'
  | 'noResource'
  | 'metamagicUnknown'
  | 'metamagicNotApplicable'
  | 'flexNotApplicable'
  | 'flexNoSlot'
  | 'flexNoRegain'
  | 'checkFailed'
  | 'badRoll'
  | 'doorLockedInCombat'
  | 'doorOutOfReach'
  | 'doorDmOnly'
  | 'kenseiNoWeapon'
  | 'kenseiNoRangedWeapon'
  | 'attackSelf'
  | 'attackOutOfReach'
  | 'attackTooFar'
  | 'attackOutOfRange'
  | 'spellNoTarget'
  | 'spellNoAttack'
  | 'spellNoDc'
  | 'nothingToDispel'
  | 'markTargetAlive'
  | 'nothingToWake'
  | 'helpHostile'
  | 'targetUnwilling'
  | 'targetSaved'
  | 'reviveNotDead'
  | 'stabilizeNotDying'
  | 'alreadyStable'
  | 'arcaneRecoveryUnavailable'
  | 'arcaneRecoveryInvalid'
  | 'arcaneRecoveryEmpty'
  | 'arcaneRecoveryBudget'
  | 'restoreNoCondition'
  | 'restoreNoChoice'
  | 'smiteOnHitOnly'
  | 'notYourToken'
  | 'rollEmpty'
  | 'rollNoDice'
  | 'rollSyntax'
  | 'rollDiceCount'
  | 'rollDieSides'
  | 'rollKeepRange'
  | 'wrongAdminToken'
  | 'passwordRequired'
  | 'badRequest'
  | 'customInvalid'
  | 'roomNotFound'
  | 'emptyName'
  | 'noRoom'
  | 'invalidCharacter'
  | 'tokenNotFound'
  | 'playerTokenOnly'
  | 'tokenHasOwner'
  | 'characterTaken';

export interface ErrorParams {
  /** Футы для `outOfRange`. */
  feet?: number;
  /** Ключ ресурса для `noResource`. */
  key?: string;
  name?: string;
  /** Предел CR для `shapeCrTooHigh`. */
  max?: number;
}

/** Отказ способности до траты слота/ресурса: код ошибки и её параметры. */
export interface ActionIssue {
  code: ErrorCode;
  params?: ErrorParams;
}

/** Отправляет ошибку игроку в чат (единая точка для хендлеров). */
export function fail(ctx: ConnCtx, code: ErrorCode, params?: ErrorParams) {
  const clean: Record<string, string | number> = {};
  if (params?.feet !== undefined) clean.feet = params.feet;
  if (params?.key !== undefined) clean.key = params.key;
  if (params?.name !== undefined) clean.name = params.name;
  if (params?.max !== undefined) clean.max = params.max;
  ctx.socket.emit('chat:error', Object.keys(clean).length ? { code, params: clean } : { code });
}
