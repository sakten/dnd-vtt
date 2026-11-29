import { useGameStore } from '../store/useGameStore';
import LeapPrompt from './LeapPrompt';
import DamageRerollPrompt from './DamageRerollPrompt';
import SeekingRerollPrompt from './SeekingRerollPrompt';

/** Единая точка рендера общих окон выбора (отскок, Empowered Spell и т.п.). */
export default function PromptHost() {
  const offer = useGameStore((s) => s.promptOffer);
  const respond = useGameStore((s) => s.respondPrompt);
  if (!offer) return null;
  if (offer.kind === 'leap') {
    return <LeapPrompt offer={offer} onRespond={(targetId) => respond(offer.id, { kind: 'leap', targetId })} />;
  }
  if (offer.kind === 'damageReroll') {
    return (
      <DamageRerollPrompt
        offer={offer}
        onRespond={(dice) => respond(offer.id, { kind: 'damageReroll', dice })}
      />
    );
  }
  if (offer.kind === 'seekingReroll') {
    return (
      <SeekingRerollPrompt
        offer={offer}
        onRespond={(use) => respond(offer.id, { kind: 'seekingReroll', use })}
      />
    );
  }
  return null;
}
