import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemDef } from 'shared/domain';
import { useGameStore } from '../store/useGameStore';
import { fakeSocket, type EmittedEvent } from '../test/fixtures';
import ItemConstructorModal from './ItemConstructorModal';

const SPELLS = vi.hoisted(() => [
  { key: 'XPHB:Fireball', name: 'Fireball', level: 3 },
  { key: 'XPHB:Haste', name: 'Haste', level: 3 },
]);
vi.mock('../lib/useSpells', () => ({
  useSpellByKey: () => new Map(SPELLS.map((spell) => [spell.key, spell])),
  useSpells: () => SPELLS,
}));

let emitted: EmittedEvent[] = [];

beforeEach(() => {
  const { socket, emitted: list } = fakeSocket();
  emitted = list;
  useGameStore.setState({ socket, role: 'dm', selfId: 'dm', testMode: false, customItems: [] });
});

const importedItem = (): ItemDef =>
  JSON.parse(
    (emitted.filter((event) => event.event === 'customItem:import').at(-1)!.payload as { json: string }).json
  ) as ItemDef;

describe('ItemConstructorModal: предметы', () => {
  it('создаёт предмет с AC, спасбросками, атаками и защитой от урона', () => {
    const onClose = vi.fn();
    render(<ItemConstructorModal initial={null} onClose={onClose} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Кольцо стража' } });
    fireEvent.change(screen.getByTestId('item-rarity'), { target: { value: 'legendary' } });
    fireEvent.change(screen.getByTestId('artifact-slot'), { target: { value: 'ring' } });
    fireEvent.change(screen.getByTestId('item-description'), { target: { value: 'Тёплое кольцо.' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getByTestId('artifact-value'), { target: { value: '2' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getAllByTestId('artifact-target')[1]!, { target: { value: 'save' } });
    fireEvent.change(screen.getAllByTestId('artifact-value')[1]!, { target: { value: '3' } });
    fireEvent.change(screen.getAllByTestId('artifact-save-ability')[0]!, { target: { value: 'dex' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getAllByTestId('artifact-target')[2]!, { target: { value: 'attack' } });
    fireEvent.change(screen.getAllByTestId('artifact-mode')[2]!, { target: { value: 'advantage' } });
    fireEvent.change(screen.getAllByTestId('artifact-attack-kind')[0]!, { target: { value: 'spell' } });
    fireEvent.change(screen.getAllByTestId('artifact-attack-range')[0]!, { target: { value: 'ranged' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getAllByTestId('artifact-target')[3]!, { target: { value: 'damageDefense' } });
    fireEvent.change(screen.getAllByTestId('artifact-damage-type')[0]!, { target: { value: 'fire' } });

    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getAllByTestId('artifact-target')[4]!, { target: { value: 'damageBonus' } });
    fireEvent.change(screen.getAllByTestId('artifact-value')[2]!, { target: { value: '1d6' } });
    fireEvent.change(screen.getAllByTestId('artifact-damage-kind')[0]!, { target: { value: 'spell' } });
    fireEvent.change(screen.getAllByTestId('artifact-damage-type')[1]!, { target: { value: 'fire' } });

    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item).toMatchObject({
      key: 'CUSTOM:Кольцо стража',
      name: 'Кольцо стража',
      source: 'CUSTOM',
      rarity: 'legendary',
      slot: 'ring',
      description: 'Тёплое кольцо.',
    });
    expect(item.mechanics.effects?.[0]?.modifiers).toEqual([
      { target: 'ac', mode: 'add', value: 2 },
      { target: 'save', mode: 'add', value: 3, filter: { ability: 'dex' } },
      { target: 'attack', mode: 'advantage', filter: { attackType: 'ranged', weapon: false } },
      { target: 'damage', mode: 'resistance', filter: { damageType: 'fire' } },
      { target: 'damage', mode: 'add', value: '1d6fire', filter: { weapon: false } },
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it('создаёт предмет с зарядом, заклинательным действием и спасброском-областью со своим использованием', () => {
    const onClose = vi.fn();
    render(<ItemConstructorModal initial={null} onClose={onClose} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Жезл пламени' } });
    fireEvent.change(screen.getByTestId('artifact-charges'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('artifact-charges-reset'), { target: { value: 'short' } });

    fireEvent.click(screen.getByTestId('artifact-add-action'));
    fireEvent.change(screen.getAllByTestId('artifact-action-name')[0]!, { target: { value: 'Нова' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-cost')[0]!, { target: { value: 'bonus' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-usage')[0]!, { target: { value: 'use' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-use-max')[0]!, { target: { value: '2' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-use-reset')[0]!, { target: { value: 'short' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-save')[0]!, { target: { value: 'con' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-dc')[0]!, { target: { value: '14' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-target-mode')[0]!, { target: { value: 'area' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-area-shape')[0]!, { target: { value: 'cone' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-area-size')[0]!, { target: { value: '30' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-dice')[0]!, { target: { value: '3d6' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-damage-type')[0]!, { target: { value: 'thunder' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-condition-add')[0]!, { target: { value: 'poisoned' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-condition-duration')[0]!, { target: { value: 'minute' } });

    fireEvent.click(screen.getByTestId('artifact-add-action'));
    fireEvent.change(screen.getAllByTestId('artifact-action-name')[1]!, { target: { value: 'Огненный шар' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-kind')[1]!, { target: { value: 'spell' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-spell')[0]!, { target: { value: 'XPHB:Fireball' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-dc')[1]!, { target: { value: '15' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-usage')[1]!, { target: { value: 'charges' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-charges')[0]!, { target: { value: '1' } });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item).toMatchObject({
      key: 'CUSTOM:Жезл пламени',
      charges: 3,
      chargesReset: 'short',
      mechanics: {},
    });
    expect(item.uses).toEqual([{ id: 'action-1', name: 'Нова', max: 2, reset: 'short' }]);
    expect(item.activeActions).toEqual([
      {
        id: 'action-1',
        name: 'Нова',
        cost: 'bonus',
        use: 'action-1',
        dc: 14,
        automation: {
          resolution: 'save',
          save: { ability: 'con', half: true },
          damage: { dice: '3d6', types: ['thunder'] },
          targeting: { kind: 'area', area: { shape: 'cone', size: 30 } },
          effects: [
            {
              name: 'Нова',
              duration: { type: 'rounds', rounds: 10 },
              to: 'targets',
              modifiers: [],
              conditions: ['poisoned'],
            },
          ],
        },
      },
      {
        id: 'action-2',
        name: 'Огненный шар',
        cost: 'action',
        charges: [1],
        baseCharges: 1,
        spellKey: 'XPHB:Fireball',
        dc: 15,
      },
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it('создаёт предмет с реакциями: КЗ за заряд, принять удар за использование, ответ атакующему', () => {
    const onClose = vi.fn();
    render(<ItemConstructorModal initial={null} onClose={onClose} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Щит стража' } });
    fireEvent.change(screen.getByTestId('artifact-charges'), { target: { value: '2' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[0]!, { target: { value: 'Щит' } });
    fireEvent.click(screen.getAllByTestId('artifact-reaction-add-modifier')[0]!);
    fireEvent.change(screen.getAllByTestId('artifact-reaction-mod-target')[0]!, { target: { value: 'ac' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-mod-value')[0]!, { target: { value: '5' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-duration')[0]!, { target: { value: 'attack' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-usage')[0]!, { target: { value: 'charges' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-charges')[0]!, { target: { value: '1' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[1]!, { target: { value: 'Принять удар' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[1]!, { target: { value: 'allyHitByAttack' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-radius')[0]!, { target: { value: '10' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[1]!, { target: { value: 'takeHit' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-usage')[1]!, { target: { value: 'use' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-use-max')[0]!, { target: { value: '2' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-use-reset')[0]!, { target: { value: 'short' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[2]!, { target: { value: 'Кара' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[2]!, { target: { value: 'attackResponse' } });
    fireEvent.click(screen.getByLabelText('Наносит урон'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-damage-dice')[0]!, { target: { value: '1d6' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-damage-type')[0]!, { target: { value: 'fire' } });
    fireEvent.click(screen.getByLabelText('Спасбросок'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-save-ability')[0]!, { target: { value: 'dex' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-save-dc')[0]!, { target: { value: '13' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-condition-add').at(-1)!, { target: { value: 'poisoned' } });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item).toMatchObject({ key: 'CUSTOM:Щит стража', charges: 2, mechanics: { reactions: expect.any(Array) } });
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Щит',
        hook: { kind: 'hitByAttack' },
        effect: {
          kind: 'applyEffect',
          modifiers: [{ target: 'ac', mode: 'add', value: 5 }],
          duration: { type: 'attack' },
        },
        chargeCost: 1,
      },
      {
        id: 'reaction-2',
        name: 'Принять удар',
        hook: { kind: 'allyHitByAttack', radiusFeet: 10 },
        effect: { kind: 'takeHit' },
        use: 'reaction-2',
      },
      {
        id: 'reaction-3',
        name: 'Кара',
        hook: { kind: 'hitByAttack' },
        effect: {
          kind: 'attackResponse',
          damage: { dice: '1d6', damageType: 'fire' },
          save: { ability: 'dex', dc: 13, halfDamage: true },
          conditions: ['poisoned'],
          duration: { type: 'rounds', rounds: 1 },
        },
      },
    ]);
    expect(item.uses).toEqual([{ id: 'reaction-2', name: 'Принять удар', max: 2, reset: 'short' }]);
    expect(onClose).toHaveBeenCalled();
  });

  it('реакция комбинирует эффекты на себя и на атакующего с подписями цели', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Шляпа-комбо' } });
    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[0]!, { target: { value: 'Комбо' } });

    fireEvent.click(screen.getAllByTestId('artifact-reaction-add-modifier')[0]!);
    fireEvent.change(screen.getAllByTestId('artifact-reaction-mod-value')[0]!, { target: { value: '5' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-duration')[0]!, { target: { value: 'attack' } });

    fireEvent.click(screen.getByTestId('artifact-reaction-add-effect'));
    expect(
      screen.getAllByTestId('artifact-reaction-effect-target').map((el) => el.textContent)
    ).toEqual(['На себя', 'На атакующего']);
    fireEvent.click(screen.getByLabelText('Наносит урон'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-damage-dice')[0]!, { target: { value: '1d6' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-damage-type')[0]!, { target: { value: 'fire' } });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Комбо',
        hook: { kind: 'hitByAttack' },
        effects: [
          {
            kind: 'applyEffect',
            modifiers: [{ target: 'ac', mode: 'add', value: 5 }],
            duration: { type: 'attack' },
          },
          {
            kind: 'attackResponse',
            damage: { dice: '1d6', damageType: 'fire' },
          },
        ],
      },
    ]);
  });

  it('создаёт реакцию на критический удар (защита: снижение + иммунитет к типу)', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Амулет' } });
    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[0]!, { target: { value: 'Панцирь' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[0]!, { target: { value: 'critReceived' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[0]!, { target: { value: 'critProtection' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-crit-reduce-mode')[0]!, { target: { value: 'half' } });
    fireEvent.click(screen.getByLabelText('Сопротивление/иммунитет к типу'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-crit-resist-mode')[0]!, { target: { value: 'immunity' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-crit-resist-damage-type')[0]!, {
      target: { value: 'fire' },
    });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Панцирь',
        hook: { kind: 'critReceived' },
        effect: {
          kind: 'critProtection',
          reduce: { halve: true },
          resist: { mode: 'immunity', damageType: 'fire', duration: { type: 'rounds', rounds: 1 } },
        },
      },
    ]);
  });

  it('создаёт реакции атак и крита: воздействие с притягиванием, переброс и восстановление использования', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Клинок охотника' } });

    fireEvent.click(screen.getByTestId('artifact-add-action'));
    fireEvent.change(screen.getAllByTestId('artifact-action-name')[0]!, { target: { value: 'Залп' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-kind')[0]!, { target: { value: 'spell' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-spell')[0]!, { target: { value: 'XPHB:Fireball' } });
    fireEvent.change(screen.getAllByTestId('artifact-action-usage')[0]!, { target: { value: 'use' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[0]!, { target: { value: 'Ожог' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[0]!, { target: { value: 'hitWithAttack' } });
    fireEvent.click(screen.getByLabelText('Наносит урон'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-damage-dice')[0]!, { target: { value: '1d6' } });
    fireEvent.click(screen.getByLabelText('Притянуть цель'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-pull-feet')[0]!, { target: { value: '15' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[1]!, { target: { value: 'Второй шанс' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[1]!, { target: { value: 'missWithAttack' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-reroll-bonus')[0]!, { target: { value: '2' } });
    fireEvent.click(screen.getByLabelText('С преимуществом'));

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[2]!, { target: { value: 'Восстановление' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[2]!, { target: { value: 'critDealt' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[2]!, { target: { value: 'restoreResource' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-restore-resource')[0]!, { target: { value: 'use' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-restore-use')[0]!, { target: { value: 'action-1' } });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Ожог',
        hook: { kind: 'hitWithAttack' },
        effect: {
          kind: 'targetEffect',
          damage: { dice: '1d6', damageType: 'fire' },
          pullFeet: 15,
        },
      },
      {
        id: 'reaction-2',
        name: 'Второй шанс',
        hook: { kind: 'missWithAttack' },
        effect: { kind: 'rerollAttack', bonus: 2, advantage: true },
      },
      {
        id: 'reaction-3',
        name: 'Восстановление',
        hook: { kind: 'critDealt' },
        effect: { kind: 'restoreResource', resource: 'use', use: 'action-1' },
      },
    ]);
  });

  it('создаёт реакции на спасброски: фильтр характеристики, радиус, бонус и штраф', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Кольцо спасбросков' } });
    fireEvent.change(screen.getByTestId('artifact-charges'), { target: { value: '2' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[0]!, { target: { value: 'Стойкость' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[0]!, { target: { value: 'saveFailed' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook-ability')[0]!, { target: { value: 'dex' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-usage')[0]!, { target: { value: 'charges' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[1]!, { target: { value: 'Поддержка' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[1]!, { target: { value: 'allySaveFailed' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-radius')[0]!, { target: { value: '10' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook-ability')[1]!, { target: { value: 'dex' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[1]!, { target: { value: 'saveBonus' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-save-modifier')[0]!, { target: { value: '1d4' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[2]!, { target: { value: 'Помеха' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[2]!, { target: { value: 'enemySavePassed' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-radius')[1]!, { target: { value: '30' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[2]!, { target: { value: 'savePenalty' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-save-modifier')[1]!, { target: { value: '2' } });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Стойкость',
        hook: { kind: 'saveFailed', ability: 'dex' },
        effect: { kind: 'rerollSave' },
        chargeCost: 1,
      },
      {
        id: 'reaction-2',
        name: 'Поддержка',
        hook: { kind: 'allySaveFailed', radiusFeet: 10, ability: 'dex' },
        effect: { kind: 'saveBonus', value: '1d4' },
      },
      {
        id: 'reaction-3',
        name: 'Помеха',
        hook: { kind: 'enemySavePassed', radiusFeet: 30 },
        effect: { kind: 'savePenalty', value: 2 },
      },
    ]);
  });

  it('создаёт реакции хуков 13–16: каст, зона контроля и призыв из библиотеки', () => {
    useGameStore.setState({
      library: [{ id: 'lib-wolf', name: 'Волк', role: 'enemy' } as never],
    });
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Кольцо 13-16' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[0]!, { target: { value: 'Разрыв' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[0]!, { target: { value: 'enemySpellCast' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-radius')[0]!, { target: { value: '60' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[0]!, { target: { value: 'interruptSpell' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-interrupt-dc')[0]!, { target: { value: '15' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[1]!, { target: { value: 'Рывок' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[1]!, { target: { value: 'enemyLeavesReach' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[1]!, { target: { value: 'moveTarget' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-move-kind')[0]!, { target: { value: 'pull' } });

    fireEvent.click(screen.getByTestId('artifact-add-reaction'));
    fireEvent.change(screen.getAllByTestId('artifact-reaction-name')[2]!, { target: { value: 'Поднять' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-hook')[2]!, { target: { value: 'enemyDied' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-radius')[1]!, { target: { value: '30' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-effect')[2]!, { target: { value: 'summon' } });
    fireEvent.change(screen.getAllByTestId('artifact-reaction-summon-creature')[0]!, { target: { value: 'lib-wolf' } });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item.mechanics.reactions).toEqual([
      {
        id: 'reaction-1',
        name: 'Разрыв',
        hook: { kind: 'enemySpellCast', radiusFeet: 60 },
        effect: { kind: 'interruptSpell', dc: 15 },
      },
      {
        id: 'reaction-2',
        name: 'Рывок',
        hook: { kind: 'enemyLeavesReach' },
        effect: { kind: 'moveTarget', move: 'pull' },
      },
      {
        id: 'reaction-3',
        name: 'Поднять',
        hook: { kind: 'enemyDied', radiusFeet: 30 },
        effect: { kind: 'summon', libraryItemId: 'lib-wolf' },
      },
    ]);
  });

  it('создаёт кастомный доспех: тип, базовый AC, потолок Ловкости и помеха Скрытности', () => {
    const onClose = vi.fn();
    render(<ItemConstructorModal initial={null} onClose={onClose} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Панцирь мастера' } });
    fireEvent.change(screen.getByTestId('artifact-slot'), { target: { value: 'armor' } });
    fireEvent.change(screen.getByTestId('artifact-armor-category'), { target: { value: 'medium' } });
    fireEvent.change(screen.getByTestId('artifact-armor-base-ac'), { target: { value: '15' } });
    fireEvent.change(screen.getByTestId('artifact-armor-dex-max'), { target: { value: '1' } });
    fireEvent.click(screen.getByLabelText('Помеха Скрытности'));
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item).toMatchObject({
      key: 'CUSTOM:Панцирь мастера',
      slot: 'armor',
      armor: { category: 'medium', baseAc: 15, dexMax: 1, stealthDisadvantage: true },
      mechanics: {},
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('создаёт кастомный щит с бонусом AC', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Щит мастера' } });
    fireEvent.change(screen.getByTestId('artifact-slot'), { target: { value: 'shield' } });
    fireEvent.change(screen.getByTestId('artifact-shield-base-ac'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('item-save'));
    expect(importedItem().armor).toEqual({ category: 'shield', baseAc: 3 });
  });

  it('показывает ошибки валидации и не отправляет пустой предмет', () => {
    const onClose = vi.fn();
    render(<ItemConstructorModal initial={null} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('item-save'));
    expect(screen.getByTestId('item-error')).toBeTruthy();
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Пустышка' } });
    fireEvent.click(screen.getByTestId('item-save'));
    expect(screen.getByTestId('item-error')).toBeTruthy();
    fireEvent.click(screen.getByTestId('artifact-add-modifier'));
    fireEvent.change(screen.getByTestId('artifact-value'), { target: { value: 'xyz' } });
    fireEvent.click(screen.getByTestId('item-save'));
    expect(screen.getByTestId('item-error')).toBeTruthy();
    expect(emitted.some((event) => event.event === 'customItem:import')).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('редактирует существующий предмет, сохраняя ключ', () => {
    const existing: ItemDef = {
      key: 'CUSTOM:Старый',
      name: 'Старый',
      source: 'CUSTOM',
      rarity: 'uncommon',
      slot: 'head',
      description: 'Описание',
      mechanics: {
        effects: [{ modifiers: [{ target: 'ac', mode: 'add', value: 1 }] }],
      },
    };
    render(<ItemConstructorModal initial={existing} onClose={vi.fn()} />);
    expect(screen.getAllByTestId('artifact-modifier')).toHaveLength(1);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Новый' } });
    fireEvent.click(screen.getByTestId('item-save'));
    const item = importedItem();
    expect(item.key).toBe('CUSTOM:Старый');
    expect(item.name).toBe('Новый');
    expect(item.description).toBe('Описание');
  });
});

describe('ItemConstructorModal: зелья (тип potion)', () => {
  const choosePotion = () => fireEvent.change(screen.getByTestId('item-kind'), { target: { value: 'potion' } });

  it('создаёт зелье: вкладка potion, компоненты и customItem:import', () => {
    const onClose = vi.fn();
    render(<ItemConstructorModal initial={null} onClose={onClose} />);
    choosePotion();
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Огненный спринт' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'defense' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'tempHp' } });
    fireEvent.click(screen.getByTestId('item-save'));

    const item = importedItem();
    expect(item.key).toBe('CUSTOM:Огненный спринт');
    expect(item.consumable).toBe('potion');
    expect(item.use?.effects).toHaveLength(2);
    expect(item.use?.effects?.[0]?.modifiers?.[0]).toMatchObject({ mode: 'resistance', target: 'damage' });
    expect(item.use?.effects?.[1]?.tempHp).toBe(10);
    expect(onClose).toHaveBeenCalled();
  });

  it('валидация зелья: имя и хотя бы один эффект', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    choosePotion();
    fireEvent.click(screen.getByTestId('item-save'));
    expect(screen.getByTestId('item-error')).toBeTruthy();
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Без эффектов' } });
    fireEvent.click(screen.getByTestId('item-save'));
    expect(screen.getByTestId('item-error')).toBeTruthy();
    expect(emitted.some((event) => event.event === 'customItem:import')).toBe(false);
  });

  it('редактирование зелья сохраняет ключ и описание', () => {
    const existing: ItemDef = {
      key: 'CUSTOM:Старое зелье',
      name: 'Старое зелье',
      source: 'CUSTOM',
      rarity: 'rare',
      consumable: 'potion',
      description: 'Описание',
      mechanics: {},
      use: { cost: 'bonus', effects: [{ durationRounds: 600, tempHp: 5 }] },
    };
    render(<ItemConstructorModal initial={existing} onClose={vi.fn()} />);
    expect((screen.getByTestId('item-kind') as HTMLSelectElement).value).toBe('potion');
    expect(screen.getAllByTestId('potion-component')).toHaveLength(1);
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Новое зелье' } });
    fireEvent.click(screen.getByTestId('item-save'));
    const item = importedItem();
    expect(item.key).toBe('CUSTOM:Старое зелье');
    expect(item.name).toBe('Новое зелье');
    expect(item.description).toBe('Описание');
  });

  it('зелье: иммунитет и уязвимость к урону', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    choosePotion();
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Эликсир' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'defense' } });
    fireEvent.change(screen.getByLabelText('Тип защиты'), { target: { value: 'immunity' } });
    fireEvent.change(screen.getByLabelText('Тип урона'), { target: { value: 'cold' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'defense' } });
    fireEvent.change(screen.getAllByLabelText('Тип защиты')[1]!, { target: { value: 'vulnerability' } });
    fireEvent.change(screen.getAllByLabelText('Тип урона')[1]!, { target: { value: '' } });
    fireEvent.click(screen.getByTestId('item-save'));
    const item = importedItem();
    expect(item.use?.effects?.[0]?.modifiers).toEqual([
      { target: 'damage', mode: 'immunity', filter: { damageType: 'cold' } },
    ]);
    expect(item.use?.effects?.[1]?.modifiers).toEqual([{ target: 'damage', mode: 'vulnerability' }]);
  });

  it('зелье: единая длительность выравнивает эффекты и эффекты заклинаний', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    choosePotion();
    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Долгое' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'tempHp' } });
    fireEvent.change(screen.getByTestId('potion-add-component'), { target: { value: 'spell' } });
    fireEvent.change(screen.getByTestId('potion-duration'), { target: { value: '15' } });
    fireEvent.click(screen.getByTestId('item-save'));
    const item = importedItem();
    expect(item.use?.durationRounds).toBe(150);
    expect(item.use?.effects?.[0]?.durationRounds).toBe(150);
    expect(item.use?.spellEffects?.[0]?.durationRounds).toBe(150);
  });

  it('зелье: длительность берётся из use.durationRounds', () => {
    const existing: ItemDef = {
      key: 'CUSTOM:Смесь',
      name: 'Смесь',
      source: 'CUSTOM',
      rarity: 'rare',
      consumable: 'potion',
      description: '',
      mechanics: {},
      use: {
        cost: 'action',
        durationRounds: 200,
        effects: [{ durationRounds: 200, tempHp: 5 }],
        spellEffects: [{ spellKey: 'XPHB:Haste', durationRounds: 200 }],
      },
    };
    render(<ItemConstructorModal initial={existing} onClose={vi.fn()} />);
    expect((screen.getByTestId('potion-duration') as HTMLInputElement).value).toBe('20');
    fireEvent.click(screen.getByTestId('item-save'));
    const item = importedItem();
    expect(item.use?.durationRounds).toBe(200);
    expect(item.use?.effects?.[0]?.durationRounds).toBe(200);
    expect(item.use?.spellEffects?.[0]?.durationRounds).toBe(200);
  });
});

describe('ItemConstructorModal: разделы', () => {
  it('навигация переключает секцию, ошибка валидации открывает нужный раздел', () => {
    render(<ItemConstructorModal initial={null} onClose={vi.fn()} />);
    const isActive = (el: HTMLElement) => el.closest('.ic-section')?.classList.contains('active') === true;
    expect(isActive(screen.getByTestId('artifact-slot'))).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Свойства' }));
    expect(isActive(screen.getByTestId('artifact-weapon'))).toBe(true);
    expect(isActive(screen.getByTestId('artifact-slot'))).toBe(false);

    fireEvent.change(screen.getByTestId('item-name'), { target: { value: 'Клинок' } });
    fireEvent.click(screen.getByTestId('item-save'));
    expect(screen.getByTestId('item-error')).toBeTruthy();
    expect(isActive(screen.getByTestId('artifact-add-modifier'))).toBe(true);
  });
});
