import { useEffect, useState } from 'react';
import { t } from '../i18n';
import { useGameStore } from '../store/useGameStore';

/** Плашка режима «DM управляет офлайн-игроком»; при реконнекте игрока режим гаснет. */
export default function DmActingBanner() {
  const acting = useGameStore((s) => s.dmActing);
  const players = useGameStore((s) => s.players);
  const selectedTokenId = useGameStore((s) => s.selectedTokenId);
  const stop = useGameStore((s) => s.stopDmActing);
  const rest = useGameStore((s) => s.rest);
  const [confirmRest, setConfirmRest] = useState(false);

  useEffect(() => {
    if (!acting) return;
    const player = players.find((p) => p.id === acting.playerId);
    if (player?.isConnected) stop();
  }, [acting, players, stop]);

  // Выбрал другой токен — выходим из режима, чтобы не действовать листом игрока
  // за монстра/другой токен.
  useEffect(() => {
    if (acting && selectedTokenId && selectedTokenId !== acting.tokenId) stop();
  }, [acting, selectedTokenId, stop]);

  if (!acting) return null;
  return (
    <div className="dm-acting-banner" data-testid="dm-acting-banner">
      <span>{t('ui.dmActing.banner', { name: acting.playerName })}</span>
      {confirmRest ? (
        <>
          <span>{t('ui.dmActing.longRestConfirm', { name: acting.playerName })}</span>
          <button
            type="button"
            onClick={() => {
              setConfirmRest(false);
              rest('long');
            }}
          >
            {t('ui.common.apply')}
          </button>
          <button type="button" onClick={() => setConfirmRest(false)}>
            {t('ui.common.cancel')}
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setConfirmRest(true)}>
          {t('ui.dmActing.longRest')}
        </button>
      )}
      <button type="button" onClick={stop}>
        {t('ui.dmActing.exit')}
      </button>
    </div>
  );
}
