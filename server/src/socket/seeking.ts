import type { PromptResponse, SeekingRerollPromptOffer, Token } from 'shared/domain';
import type { Room } from '../roomTypes';
import type { ConnCtx } from './context';
import { openSorceryPrompt, spendSorceryPoint } from './sorceryPrompt';

/**
 * Окно Seeking Spell после промаха заклинательной атакой: контролёр кастера и DM
 * решают, потратить ли 1 ОЧ на переброс d20. Таймаут = оставить промах.
 * false — окно не нужно (нет ОЧ или адресатов).
 */
export function offerSeekingReroll(
  ctx: ConnCtx,
  args: {
    room: Room;
    mapId: string;
    caster: Token;
    spellName: string;
    targetName: string;
    attackTotal: number;
    targetAc: number;
    resume: (use: boolean) => void;
  }
): boolean {
  return openSorceryPrompt(ctx, {
    room: args.room,
    caster: args.caster,
    cost: 1,
    payload: (points): SeekingRerollPromptOffer => ({
      kind: 'seekingReroll',
      mapId: args.mapId,
      casterId: args.caster.id,
      casterName: args.caster.name,
      spellName: args.spellName,
      targetName: args.targetName,
      attackTotal: args.attackTotal,
      targetAc: args.targetAc,
      cost: 1,
      points,
    }),
    onRespond: (response: PromptResponse, controllerId: string | null) => {
      if (response.kind !== 'seekingReroll' || !response.use) {
        args.resume(false);
        return;
      }
      if (!spendSorceryPoint(ctx, args.room, controllerId)) {
        args.resume(false);
        return;
      }
      args.resume(true);
    },
    onTimeout: () => args.resume(false),
  });
}
