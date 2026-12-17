import { useGameStore } from '../store/useGameStore';
import { activeMapOf } from '../store/selectors';
import { useIsDm, useIsRealDm } from '../lib/control';
import { t } from '../i18n';
import DiceMenu from './DiceMenu';

export default function Toolbar() {
  const setGridModalOpen = useGameStore((s) => s.setGridModalOpen);
  const setRoomSettingsOpen = useGameStore((s) => s.setRoomSettingsOpen);
  const setOptionalRulesOpen = useGameStore((s) => s.setOptionalRulesOpen);
  const fitView = useGameStore((s) => s.fitView);
  const isRealDm = useIsRealDm();
  const isDm = useIsDm();
  const fogActive = useGameStore((s) => s.fogMode.active);
  const setFogMode = useGameStore((s) => s.setFogMode);
  const wallsActive = useGameStore((s) => s.wallsMode.active);
  const setWallsMode = useGameStore((s) => s.setWallsMode);
  const lightActive = useGameStore((s) => s.lightMode.active);
  const setLightMode = useGameStore((s) => s.setLightMode);
  const deploymentActive = useGameStore((s) => s.deploymentMode.active);
  const setDeploymentMode = useGameStore((s) => s.setDeploymentMode);
  const drawActive = useGameStore((s) => s.drawMode.active);
  const setDrawMode = useGameStore((s) => s.setDrawMode);
  const chestPlace = useGameStore((s) => s.chestPlace);
  const setChestPlace = useGameStore((s) => s.setChestPlace);
  const setVisionModalOpen = useGameStore((s) => s.setVisionModalOpen);
  const setBestiaryOpen = useGameStore((s) => s.setBestiaryOpen);
  const combatActive = useGameStore((s) => activeMapOf(s)?.combat.active ?? false);
  const startCombat = useGameStore((s) => s.startCombat);
  const endCombat = useGameStore((s) => s.endCombat);
  const hasMap = useGameStore((s) => activeMapOf(s) !== null);

  return (
    <div className="toolbar" data-testid="toolbar">
      {isDm && <button onClick={() => setGridModalOpen(true)}>{t('ui.toolbar.grid')}</button>}
      {!isDm && <DiceMenu />}
      <button onClick={fitView} disabled={!hasMap}>
        {t('ui.toolbar.fit')}
      </button>
      <button
        className={drawActive ? 'active' : ''}
        title={t('ui.toolbar.drawTitle')}
        disabled={!hasMap}
        onClick={() => {
          const next = !drawActive;
          setDrawMode({ active: next });
          if (next) {
            setFogMode({ active: false });
            setWallsMode({ active: false });
            setLightMode({ active: false });
            setDeploymentMode({ active: false });
          }
        }}
      >
        {t('ui.toolbar.draw')}
      </button>
      <button title={t('ui.toolbar.bestiaryTitle')} onClick={() => setBestiaryOpen(true)}>
        {t('ui.toolbar.bestiary')}
      </button>
      {isDm && (
        <button
          className={combatActive ? 'active' : ''}
          title={t('ui.toolbar.combatTitle')}
          onClick={() => (combatActive ? endCombat() : startCombat())}
        >
          {combatActive ? t('ui.toolbar.combatEnd') : t('ui.toolbar.combat')}
        </button>
      )}
      {isDm && (
        <button
          className={fogActive ? 'active' : ''}
          title={t('ui.toolbar.fogTitle')}
          onClick={() => {
            setFogMode({ active: !fogActive });
            if (!fogActive) {
              setWallsMode({ active: false });
              setLightMode({ active: false });
              setDeploymentMode({ active: false });
              setDrawMode({ active: false });
            }
          }}
        >
          {t('ui.toolbar.fog')}
        </button>
      )}
      {isDm && (
        <button
          className={wallsActive ? 'active' : ''}
          title={t('ui.toolbar.wallsTitle')}
          onClick={() => {
            setWallsMode({ active: !wallsActive });
            if (!wallsActive) {
              setFogMode({ active: false });
              setLightMode({ active: false });
              setDeploymentMode({ active: false });
              setDrawMode({ active: false });
            }
          }}
        >
          {t('ui.toolbar.walls')}
        </button>
      )}
      {isDm && (
        <button
          className={lightActive ? 'active' : ''}
          title={t('ui.toolbar.lightTitle')}
          onClick={() => {
            setLightMode({ active: !lightActive });
            if (!lightActive) {
              setFogMode({ active: false });
              setWallsMode({ active: false });
              setDeploymentMode({ active: false });
              setDrawMode({ active: false });
            }
          }}
        >
          {t('ui.toolbar.light')}
        </button>
      )}
      {isDm && (
        <button
          className={chestPlace ? 'active' : ''}
          title={t('ui.toolbar.chestTitle')}
          disabled={!hasMap}
          data-testid="toolbar-chest"
          onClick={() => setChestPlace(!chestPlace)}
        >
          {t('ui.toolbar.chest')}
        </button>
      )}
      {isDm && (
        <button title={t('ui.toolbar.visionTitle')} onClick={() => setVisionModalOpen(true)}>
          {t('ui.toolbar.vision')}
        </button>
      )}
      {isDm && (
        <button
          className={deploymentActive ? 'active' : ''}
          title={t('ui.toolbar.deploymentTitle')}
          onClick={() => {
            setDeploymentMode({ active: !deploymentActive });
            if (!deploymentActive) {
              setFogMode({ active: false });
              setWallsMode({ active: false });
              setLightMode({ active: false });
              setDrawMode({ active: false });
            }
          }}
        >
          {t('ui.toolbar.deployment')}
        </button>
      )}
      {isRealDm && (
        <button title={t('ui.toolbar.roomTitle')} onClick={() => setRoomSettingsOpen(true)}>
          {t('ui.toolbar.room')}
        </button>
      )}
      {isRealDm && (
        <button title={t('ui.toolbar.rulesTitle')} onClick={() => setOptionalRulesOpen(true)}>
          {t('ui.toolbar.rules')}
        </button>
      )}
    </div>
  );
}
